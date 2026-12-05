import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { Department, TeamMember } from '../types';
import {
  StaffSheetRow,
  StaffSyncReport,
  hasPhoto,
  isBoardDepartment,
  isOfficeOnlyMember,
  memberDeptIds,
  normalizePersonKey,
  parseStaffSheetRows,
} from '../lib/staffSync';
import { localizePersonName, localizeRole } from '../lib/localizeContent';

/** Env first; hardcoded fallback keeps Cloudflare build working if var not set. */
const DEFAULT_STAFF_SYNC_URL =
  'https://script.google.com/macros/s/AKfycbzl1Hh9Cx7dFril9UHOJtLZFN2NW1aUfcrkQ5CCtvW92Ka3JYAh7w1nJiQF_K-119jQtw/exec';

const getStaffSyncUrl = (): string => {
  const url =
    (import.meta.env.VITE_STAFF_SYNC_URL as string | undefined) ||
    (import.meta.env.STAFF_SYNC_URL as string | undefined) ||
    DEFAULT_STAFF_SYNC_URL;
  return url.trim();
};

export async function fetchStaffSheetRows(): Promise<StaffSheetRow[]> {
  const url = getStaffSyncUrl();
  if (!url) {
    throw new Error(
      'Не задано VITE_STAFF_SYNC_URL (URL Google Apps Script) у змінних середовища.'
    );
  }

  const res = await fetch(url, { method: 'GET', cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`Не вдалося отримати дані з таблиці (HTTP ${res.status}).`);
  }

  const data = await res.json();
  if (data && typeof data === 'object' && !Array.isArray(data) && 'error' in data) {
    throw new Error(`Apps Script: ${String((data as { error: string }).error)}`);
  }
  if (!Array.isArray(data)) {
    throw new Error('Невірний формат відповіді: очікується масив [{ colA, colB }].');
  }
  return data as StaffSheetRow[];
}

async function loadTeamAndDepartments(): Promise<{
  team: TeamMember[];
  departments: Department[];
}> {
  const [teamSnap, deptSnap] = await Promise.all([
    getDocs(collection(db, 'team')),
    getDocs(collection(db, 'departments')),
  ]);

  const team = teamSnap.docs.map(
    (d) => ({ id: d.id, ...d.data() } as TeamMember)
  );
  const departments = deptSnap.docs.map(
    (d) => ({ id: d.id, ...d.data() } as Department)
  );
  return { team, departments };
}

function memberTouchesBoard(m: TeamMember, departments: Department[]): boolean {
  const boardIds = new Set(departments.filter(isBoardDepartment).map((d) => d.id));
  return memberDeptIds(m).some((id) => boardIds.has(id));
}

/** Prefer card with photo, then any office card. */
function pickPreferredCard(
  matches: TeamMember[],
  departments: Department[]
): TeamMember | null {
  const office = matches.filter(
    (m) => isOfficeOnlyMember(m, departments) || !memberTouchesBoard(m, departments)
  );
  if (office.length === 0) return null;
  return office.find((m) => hasPhoto(m)) || office[0];
}

/**
 * Sync office departments from Google Sheet JSON.
 * - Never touches Правління / board cards
 * - Merges same person across spelling variants (Кирил/Кирило)
 * - Moves existing card to sheet dept/role (no duplicate)
 * - Deletes office cards not present in the sheet (+ duplicate cards)
 */
export async function syncOfficeStaffFromSheet(): Promise<StaffSyncReport> {
  const rows = await fetchStaffSheetRows();
  const { team, departments } = await loadTeamAndDepartments();

  const { people, skippedVacancies, unmatchedHeaders } = parseStaffSheetRows(
    rows,
    departments
  );

  if (people.length === 0) {
    throw new Error(
      'З таблиці прийшло 0 людей у відділах офісу — синхронізацію скасовано, нічого не змінено.'
    );
  }

  // Deduplicate sheet rows by person key (last wins)
  const incomingByKey = new Map<string, (typeof people)[0]>();
  for (const p of people) {
    incomingByKey.set(normalizePersonKey(p.name), p);
  }

  // Index ALL site members — prevents duplicates across board + office
  const allByKey = new Map<string, TeamMember[]>();
  for (const m of team) {
    const key = normalizePersonKey(m.name);
    if (!key) continue;
    const list = allByKey.get(key) || [];
    list.push(m);
    allByKey.set(key, list);
  }

  let updated = 0;
  let added = 0;
  let deleted = 0;
  const touchedIds = new Set<string>();

  for (const [key, person] of incomingByKey) {
    const matches = allByKey.get(key) || [];

    if (matches.length > 0) {
      const officeCard = pickPreferredCard(matches, departments);

      if (!officeCard) {
        // Only board/leadership card(s) exist — skip (do not touch, do not duplicate)
        continue;
      }

      touchedIds.add(officeCard.id);

      const prevDepts = memberDeptIds(officeCard);
      const nextDepts = [person.departmentId];
      const roleChanged = (officeCard.role || '') !== person.role;
      const deptChanged =
        officeCard.department !== person.departmentId ||
        prevDepts.join(',') !== nextDepts.join(',');
      const fixedNameEn = localizePersonName(officeCard.name, officeCard.nameEn);
      const roleForEn = roleChanged ? person.role : officeCard.role || person.role;
      const fixedRoleEn = localizeRole(roleForEn, undefined);
      const nameEnBroken = fixedNameEn !== (officeCard.nameEn || '').trim();
      const roleEnBroken = fixedRoleEn !== (officeCard.roleEn || '').trim();
      // Prefer sheet spelling when updating empty-photo duplicate names
      const nameChanged =
        !hasPhoto(officeCard) &&
        officeCard.name.trim() !== person.name.trim();

      if (
        roleChanged ||
        deptChanged ||
        nameEnBroken ||
        roleEnBroken ||
        nameChanged
      ) {
        const patch: Record<string, unknown> = {};
        if (roleChanged) patch.role = person.role;
        if (deptChanged) {
          patch.department = person.departmentId;
          patch.departments = nextDepts;
        }
        if (nameChanged) {
          patch.name = person.name;
          patch.nameEn = localizePersonName(person.name);
        } else if (nameEnBroken) {
          patch.nameEn = fixedNameEn;
        }
        if (roleEnBroken) patch.roleEn = fixedRoleEn;
        await updateDoc(doc(db, 'team', officeCard.id), patch);
        updated += 1;
      }

      // Remove duplicate office cards for the same person (e.g. old «Відеограф» + new empty PR card)
      for (const dup of matches) {
        if (dup.id === officeCard.id) continue;
        if (memberTouchesBoard(dup, departments)) continue;
        if (!isOfficeOnlyMember(dup, departments) && memberTouchesBoard(dup, departments)) {
          continue;
        }
        // Only delete pure office duplicates
        if (!isOfficeOnlyMember(dup, departments)) continue;
        await deleteDoc(doc(db, 'team', dup.id));
        touchedIds.add(dup.id);
        deleted += 1;
      }
      continue;
    }

    // Brand-new person → create empty-photo card in office dept
    const deptMembers = team.filter((m) => m.department === person.departmentId);
    const created = await addDoc(collection(db, 'team'), {
      name: person.name,
      nameEn: localizePersonName(person.name),
      role: person.role,
      roleEn: localizeRole(person.role),
      department: person.departmentId,
      departments: [person.departmentId],
      bio: '',
      bioEn: '',
      email: '',
      instagram: '',
      image: '',
      details: [],
      detailsEn: [],
      order: deptMembers.length,
    });
    touchedIds.add(created.id);
    added += 1;
  }

  // Delete office-only people who are no longer in the sheet
  for (const m of team) {
    if (touchedIds.has(m.id)) continue;
    if (!isOfficeOnlyMember(m, departments)) continue;
    if (memberTouchesBoard(m, departments)) continue;

    const key = normalizePersonKey(m.name);
    if (key && incomingByKey.has(key)) continue;

    await deleteDoc(doc(db, 'team', m.id));
    deleted += 1;
  }

  return {
    updated,
    added,
    deleted,
    skippedVacancies,
    unmatchedHeaders,
  };
}

export { getStaffSyncUrl, hasPhoto };
