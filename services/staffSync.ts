import {
  addDoc,
  collection,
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

/** Env first; hardcoded fallback keeps Cloudflare build working if var not set. (force CF rebuild) */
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

/**
 * Sync office departments from Google Sheet JSON.
 * - Never touches Правління / board cards
 * - Never creates a second card if the person already exists (any dept)
 * - Never auto-deletes (safe upsert only)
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
  const deleted = 0; // intentional: no auto-delete

  for (const [key, person] of incomingByKey) {
    const matches = allByKey.get(key) || [];

    if (matches.length > 0) {
      // Prefer an existing office-only card; never create another
      const officeCard =
        matches.find((m) => isOfficeOnlyMember(m, departments)) ||
        matches.find((m) => !memberTouchesBoard(m, departments)) ||
        null;

      if (!officeCard) {
        // Only board/leadership card(s) exist — skip (do not touch, do not duplicate)
        continue;
      }

      const prevDepts = memberDeptIds(officeCard);
      const nextDepts = [person.departmentId];
      const roleChanged = (officeCard.role || '') !== person.role;
      const deptChanged =
        officeCard.department !== person.departmentId ||
        prevDepts.join(',') !== nextDepts.join(',');
      // Fix EN: names via translit, roles via translation (not «Holova KMMR»)
      const fixedNameEn = localizePersonName(officeCard.name, officeCard.nameEn);
      const roleForEn = roleChanged ? person.role : officeCard.role || person.role;
      const fixedRoleEn = localizeRole(roleForEn, undefined); // always derive from UA role
      const nameEnBroken = fixedNameEn !== (officeCard.nameEn || '').trim();
      const roleEnBroken = fixedRoleEn !== (officeCard.roleEn || '').trim();

      if (roleChanged || deptChanged || nameEnBroken || roleEnBroken) {
        const patch: Record<string, unknown> = {};
        if (roleChanged) patch.role = person.role;
        if (deptChanged) {
          patch.department = person.departmentId;
          patch.departments = nextDepts;
        }
        if (nameEnBroken) patch.nameEn = fixedNameEn;
        if (roleEnBroken) patch.roleEn = fixedRoleEn;
        await updateDoc(doc(db, 'team', officeCard.id), patch);
        updated += 1;
      }
      continue;
    }

    // Brand-new person → create empty-photo card in office dept
    const deptMembers = team.filter((m) => m.department === person.departmentId);
    await addDoc(collection(db, 'team'), {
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
    added += 1;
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
