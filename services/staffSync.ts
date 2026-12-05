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
  asText,
  cleanStaffRole,
  hasPhoto,
  isBoardDepartment,
  isOfficeOnlyMember,
  memberDeptIds,
  mergeDeptIds,
  mergeRoles,
  normalizePersonKey,
  parseStaffSheetRows,
  primaryDeptFromRoles,
  roleRank,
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

function localizeMergedRole(roleUk: string): string {
  return splitAndLocalizeRoles(roleUk);
}

function splitAndLocalizeRoles(roleUk: string): string {
  return cleanStaffRole(roleUk)
    .split(',')
    .map((bit) => bit.trim())
    .filter(Boolean)
    .map((bit) => localizeRole(bit))
    .join(', ');
}

export type StaffSyncMode = 'full' | 'upsert' | 'delete_only';

export type StaffSyncOptions = {
  /** full = add+update+delete; upsert = add+update only; delete_only = remove missing only */
  mode?: StaffSyncMode;
  updateExisting?: boolean;
  addNew?: boolean;
  deleteMissing?: boolean;
  mergeDuplicates?: boolean;
};

const resolveSyncOptions = (options?: StaffSyncOptions) => {
  const mode = options?.mode || 'full';
  if (mode === 'upsert') {
    return {
      updateExisting: options?.updateExisting ?? true,
      addNew: options?.addNew ?? true,
      deleteMissing: false,
      mergeDuplicates: options?.mergeDuplicates ?? true,
    };
  }
  if (mode === 'delete_only') {
    return {
      updateExisting: false,
      addNew: false,
      deleteMissing: true,
      mergeDuplicates: options?.mergeDuplicates ?? true,
    };
  }
  // full
  return {
    updateExisting: options?.updateExisting ?? true,
    addNew: options?.addNew ?? true,
    deleteMissing: options?.deleteMissing ?? true,
    mergeDuplicates: options?.mergeDuplicates ?? true,
  };
};

/**
 * Sync office departments from Google Sheet JSON.
 * - Merges roles (keep Відеограф + add Заступник PR)
 * - Merges departments when person appears in several units
 * - Strips «керівник структурного підрозділу»
 * - Hierarchy order: head → deputy → staff → volunteer
 * - Optionally deletes office cards missing from the sheet (+ duplicates)
 */
export async function syncOfficeStaffFromSheet(
  options?: StaffSyncOptions
): Promise<StaffSyncReport> {
  const opts = resolveSyncOptions(options);
  const rows = await fetchStaffSheetRows();
  const { team, departments } = await loadTeamAndDepartments();

  const { people, skippedVacancies, unmatchedHeaders, sheetPersonKeys } =
    parseStaffSheetRows(rows, departments);

  const sheetKeySet = new Set(sheetPersonKeys);

  if (people.length === 0 && sheetKeySet.size === 0) {
    throw new Error(
      'З таблиці прийшло 0 людей у відділах офісу — синхронізацію скасовано, нічого не змінено.'
    );
  }

  // Hard safety: if dept headers didn't match, never mass-delete
  let deleteSkippedReason: string | undefined;
  if (opts.deleteMissing && unmatchedHeaders.length > 0) {
    opts = { ...opts, deleteMissing: false };
    deleteSkippedReason =
      `Видалення пропущено: не зіставлено відділи зі штатки (${unmatchedHeaders.join('; ')}). ` +
      `Перевір назви департаментів на сайті (IT / фандрайзинг) і запусти sync знову.`;
  }

  const incomingByKey = new Map<string, (typeof people)[0]>();
  for (const p of people) {
    incomingByKey.set(normalizePersonKey(p.name), p);
  }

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

  // order counters per department for hierarchy placement
  const orderBuckets = new Map<string, { 0: number; 1: number; 2: number; 3: number }>();
  const nextOrder = (deptId: string, rank: number) => {
    const b = orderBuckets.get(deptId) || { 0: 0, 1: 100, 2: 200, 3: 300 };
    const slot = rank as 0 | 1 | 2 | 3;
    const value = b[slot];
    b[slot] = value + 1;
    orderBuckets.set(deptId, b);
    return value;
  };

  for (const [key, person] of incomingByKey) {
    const matches = allByKey.get(key) || [];
    const sheetDepts = mergeDeptIds(person.departmentIds, person.departmentId);

    if (matches.length > 0) {
      const officeCard = pickPreferredCard(matches, departments);
      if (!officeCard) continue;

      touchedIds.add(officeCard.id);

      if (opts.updateExisting) {
        // Additive only (штатно-посадовий «і там і там» + те, що вже на сайті)
        const dupRoles = matches.map((m) => m.role);
        const nextRole = mergeRoles(person.role, officeCard.role, ...dupRoles);
        const nextDepts = mergeDeptIds(
          sheetDepts,
          memberDeptIds(officeCard),
          ...matches.map((m) => memberDeptIds(m))
        );
        const primary = primaryDeptFromRoles(
          nextRole,
          sheetDepts.length > 0 ? sheetDepts : nextDepts,
          officeCard.department || person.departmentId
        );
        const rank = Math.min(...nextRole.split(',').map((r) => roleRank(r.trim())), 2);
        const nextOrderVal = nextOrder(primary, rank);

        const cardName = asText(officeCard.name);
        const fixedNameEn = localizePersonName(cardName, asText(officeCard.nameEn));
        const fixedRoleEn = localizeMergedRole(nextRole);
        const nameChanged =
          !hasPhoto(officeCard) && cardName !== asText(person.name);

        const patch: Record<string, unknown> = {
          role: nextRole,
          roleEn: fixedRoleEn,
          department: primary,
          departments: nextDepts,
          order: nextOrderVal,
        };
        if (nameChanged) {
          patch.name = person.name;
          patch.nameEn = localizePersonName(person.name);
        } else if (fixedNameEn !== asText(officeCard.nameEn).trim()) {
          patch.nameEn = fixedNameEn;
        }

        const roleChanged = (officeCard.role || '') !== nextRole;
        const deptChanged =
          officeCard.department !== primary ||
          memberDeptIds(officeCard).join(',') !== nextDepts.join(',');
        const orderChanged = (officeCard.order ?? -1) !== nextOrderVal;

        if (roleChanged || deptChanged || orderChanged || nameChanged || patch.nameEn) {
          await updateDoc(doc(db, 'team', officeCard.id), patch);
          updated += 1;
        }
      }

      if (opts.mergeDuplicates) {
        for (const dup of matches) {
          if (dup.id === officeCard.id) continue;
          if (memberTouchesBoard(dup, departments)) continue;
          if (!isOfficeOnlyMember(dup, departments)) continue;
          await deleteDoc(doc(db, 'team', dup.id));
          touchedIds.add(dup.id);
          deleted += 1;
        }
      }
      continue;
    }

    if (!opts.addNew) continue;

    const primary = person.departmentId;
    const depts = sheetDepts.length ? sheetDepts : [primary];
    const role = cleanStaffRole(person.role) || 'Учасник';
    const rank = roleRank(role);
    const created = await addDoc(collection(db, 'team'), {
      name: person.name,
      nameEn: localizePersonName(person.name),
      role,
      roleEn: localizeMergedRole(role),
      department: primary,
      departments: depts,
      bio: '',
      bioEn: '',
      email: '',
      instagram: '',
      image: '',
      details: [],
      detailsEn: [],
      order: nextOrder(primary, rank),
    });
    touchedIds.add(created.id);
    added += 1;
  }

  if (opts.deleteMissing) {
    for (const m of team) {
      if (touchedIds.has(m.id)) continue;
      if (!isOfficeOnlyMember(m, departments)) continue;
      if (memberTouchesBoard(m, departments)) continue;

      const mKey = normalizePersonKey(m.name);
      // Never delete anyone who appears anywhere in the office block of the sheet
      // (including under unmatched dept headers like IT / fundraising).
      if (mKey && (incomingByKey.has(mKey) || sheetKeySet.has(mKey))) continue;

      await deleteDoc(doc(db, 'team', m.id));
      deleted += 1;
    }
  }

  return {
    updated,
    added,
    deleted,
    skippedVacancies,
    unmatchedHeaders,
    deleteSkippedReason,
  };
}

export { getStaffSyncUrl, hasPhoto };
