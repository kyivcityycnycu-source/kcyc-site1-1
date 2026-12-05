import { Department, TeamMember } from '../types';

export type StaffSheetRow = {
  colA?: string;
  colB?: string;
};

export type ParsedStaffPerson = {
  name: string;
  role: string;
  departmentId: string;
  /** All office depts this person appears under in the sheet. */
  departmentIds?: string[];
};

export type StaffSyncReport = {
  updated: number;
  added: number;
  deleted: number;
  skippedVacancies: number;
  unmatchedHeaders: string[];
  /** Set when delete was skipped because some sheet dept headers didn't match. */
  deleteSkippedReason?: string;
};

const BOARD_SECTION_RE =
  /правлін|голова\s*кммр|секретар\s*кммр|рада\s*кммр|керівн(ий|ого)?\s*штаб|board\b|leadership|executive/i;

/**
 * Only top governance roles (manual cards).
 * Do NOT match department heads («Керівник Секретаріату», «SMM менеджер (керівник…)»).
 */
const LEADERSHIP_ROLE_RE =
  /^(голова\s+(кммр|київської)|секретар\s+(кммр|київської)|заступник\s+секретаря(\s+кммр)?|член(и)?\s+(ради|правління)|рада\s+кммр)(?![а-яіїєґ])/i;

const STRUCTURAL_UNIT_RE = /структурн(ий|ого)?\s*підрозділ/i;

/** Office department aliases for matching sheet headers → site departments. */
const OFFICE_DEPT_ALIASES: { test: RegExp; hints: string[] }[] = [
  { test: /міжнародн|international/i, hints: ['міжнарод', 'international'] },
  {
    test: /\bhr\b|hr-|ейчар|людськ.*ресурс|hr\s*відд/i,
    hints: ['hr', 'ейчар', 'людськ', 'human'],
  },
  {
    // «IT-відділ», «ІТ відділ», «Айті»
    test: /(^|[^a-zа-яіїєґ])it([^a-zа-яіїєґ]|$)|іт[^a-zа-яіїєґ]|айт[иі]|інформац.*технол|digital|диджитал/i,
    hints: ['it', 'іт', 'айти', 'айті', 'інформ', 'digital', 'диджитал', 'tech', 'техн'],
  },
  { test: /\bsmm\b|есемем|соцмереж/i, hints: ['smm', 'есемем', 'соцмереж'] },
  { test: /піар|\bpr\b|pr\s*відд|зв.?язк.*громад/i, hints: ['піар', 'pr', "зв'язк"] },
  {
    test: /проєктн|проектн|project/i,
    hints: ['проєкт', 'проект', 'project'],
  },
  { test: /секретаріат|secretariat/i, hints: ['секретаріат', 'secretariat'] },
  {
    // «Фандрайзингова команда» / Fundraising
    test: /фандр|fundraising|fundrais/i,
    hints: ['фандр', 'fundraising', 'fundrais', 'ресурс'],
  },
];

/**
 * Soft-stem so «Кирил» ≈ «Кирило», «Анастасія» ≈ «Анастасия».
 * Surname stays stable; only trims a trailing vowel on long enough tokens.
 */
function stemNameWord(word: string): string {
  let w = word.toLowerCase();
  if (w.length >= 5) {
    w = w.replace(/[аееиіоуяюєї]$/u, '');
  }
  return w;
}

export function normalizePersonKey(name: string): string {
  const words = name
    .toLowerCase()
    .replace(/[''`ʼ]/g, '')
    .replace(/[^a-zа-яіїєґё\s-]/gi, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(stemNameWord)
    .sort((a, b) => a.localeCompare(b, 'uk'));
  return words.join(' ');
}

/** «Прізвище Ім'я По батькові» → «Прізвище Ім'я» */
export function formatStaffName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]} ${parts[1]}`;
  return parts[0] || '';
}

/** Coerce unknown Firestore / sheet values to a safe string. */
export function asText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(asText).filter(Boolean).join(', ');
  return '';
}

/** Drop sheet noise like «(керівник структурного підрозділу)». */
export function cleanStaffRole(role: unknown): string {
  return asText(role)
    .replace(/\(\s*керівни[кц]я?\s+структурного\s+підрозділу\s*\)/gi, '')
    .replace(/\(\s*керівник\s+структурного\s+підрозділу\s*\)/gi, '')
    .replace(/\([^)]*структурн[^)]*підрозділ[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+,/g, ',')
    .trim();
}

/**
 * Hierarchy inside a department (left → right):
 * 0 head → 1 deputy → 2 staff → 3 volunteer
 */
export function roleRank(role: unknown): number {
  const r = cleanStaffRole(role).toLowerCase();
  if (!r) return 2;
  if (/волонтер|volunteer/.test(r)) return 3;
  if (/заступник|deputy/.test(r)) return 1;
  if (
    /керівник|керівниця|head of|^голова\b|smm\s*менеджер|^pr\s*менеджер|head\b/.test(r)
  ) {
    return 0;
  }
  return 2;
}

export function splitRoles(role: unknown): string[] {
  return cleanStaffRole(role)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Merge titles without duplicates; sort by hierarchy. */
export function mergeRoles(...parts: unknown[]): string {
  const items: string[] = [];
  for (const part of parts) {
    for (const bit of splitRoles(part)) {
      const key = bit.toLowerCase();
      if (!items.some((x) => x.toLowerCase() === key)) items.push(bit);
    }
  }
  return items.sort((a, b) => roleRank(a) - roleRank(b) || a.localeCompare(b, 'uk')).join(', ');
}

export function mergeDeptIds(...lists: (string | string[] | undefined)[]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    const arr = Array.isArray(list) ? list : list ? [list] : [];
    for (const id of arr) {
      if (id && !out.includes(id)) out.push(id);
    }
  }
  return out;
}

/** Best primary department: the one tied to the highest-ranked role chunk if possible. */
export function primaryDeptFromRoles(
  role: string,
  deptIds: string[],
  fallback: string
): string {
  if (deptIds.length === 0) return fallback;
  if (deptIds.length === 1) return deptIds[0];
  // Prefer first dept id when head/deputy present — caller usually puts sheet dept first
  return deptIds[0] || fallback;
}

export function getPersonInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export function isBoardDepartment(dept: Department): boolean {
  const label = `${dept.name || ''} ${dept.nameEn || ''}`;
  return BOARD_SECTION_RE.test(label);
}

export function isBoardSectionHeader(colA: string): boolean {
  const t = colA.trim();
  if (!t) return false;
  if (BOARD_SECTION_RE.test(t)) return true;
  if (/^(голова|секретар)\s+кммр$/i.test(t)) return true;
  if (/^рада\s+кммр$/i.test(t)) return true;
  if (/штатно-?посадов/i.test(t)) return true;
  return false;
}

export function isLeadershipRole(colA: string): boolean {
  const t = colA.trim();
  // Department heads inside office units must sync
  if (/керівник\s+структурного\s+підрозділу|керівниц[яа]\s+.*команди|менеджер\s*\(керівник/i.test(t)) {
    return false;
  }
  if (/керівник\s+(секретаріату|pr|smm|hr|it|фандрайз|проєкт|міжнарод)/i.test(t)) {
    return false;
  }
  return LEADERSHIP_ROLE_RE.test(t);
}

/** Only rows like «HR відділ (структурний підрозділ)» open an office department. */
export function isStructuralDepartmentHeader(colA: string): boolean {
  const t = colA.trim();
  // Role lines like «Керівник IT-відділу (керівник структурного підрозділу)» are NOT dept headers
  if (/\(\s*керівни[кц]я?\s+структурного\s+підрозділу\s*\)/i.test(t)) return false;
  if (/^(керівни[кц]|заступник|менеджер|асистент|комісар|координатор|фахівець)/i.test(t)) {
    return false;
  }
  // Real unit titles: «IT-відділ (структурний підрозділ)», «SMM команда (структурний підрозділ)»
  return STRUCTURAL_UNIT_RE.test(t);
}

/** Split «А, Б, В» into separate people. */
export function splitStaffNames(colB: string): string[] {
  return colB
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map(formatStaffName)
    .filter((n) => n.split(/\s+/).length >= 2); // skip «Юлія» / single tokens
}

function normalizeDeptLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/структурн(ий|ого)?\s*підрозділ/gi, ' ')
    .replace(/команда|відділ|dept\.?|department|team/gi, ' ')
    // Fold lookalike letters so «Айті» ≈ «айти», «ІТ» ≈ «it»
    .replace(/і/g, 'и')
    .replace(/ї/g, 'и')
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-яіїєґё0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function deptSearchBlob(d: Department): string {
  return `${d.name || ''} ${d.nameEn || ''} ${d.id || ''}`.toLowerCase();
}

export function matchDepartmentId(
  header: string,
  departments: Department[]
): string | null {
  const officeDepts = departments.filter((d) => !isBoardDepartment(d));
  const normalized = normalizeDeptLabel(header);
  if (!normalized) return null;

  // 1) Exact normalized equality (Фандрайзингова команда ↔ Фандрайзингова)
  for (const d of officeDepts) {
    for (const n of [d.name, d.nameEn, d.id]) {
      if (!n) continue;
      if (normalizeDeptLabel(String(n)) === normalized) return d.id;
    }
  }

  // 2) Alias category → dept hints (IT / HR / fundraising / …)
  for (const alias of OFFICE_DEPT_ALIASES) {
    if (!alias.test.test(header) && !alias.test.test(normalized)) continue;

    const found = officeDepts.find((d) => {
      const blob = deptSearchBlob(d);
      const blobNorm = normalizeDeptLabel(blob);
      return alias.hints.some((h) => {
        const hh = h.toLowerCase();
        return blob.includes(hh) || blobNorm.includes(hh);
      });
    });
    if (found) return found.id;

    // Alias matched the sheet header but hints missed site naming —
    // pick best fuzzy among all office depts by shared token / includes
    let bestAlias: { id: string; score: number } | null = null;
    for (const d of officeDepts) {
      const nn = normalizeDeptLabel(deptSearchBlob(d));
      if (!nn) continue;
      let score = 0;
      if (normalized.includes(nn) || nn.includes(normalized)) {
        score = Math.min(normalized.length, nn.length) + 10;
      } else {
        const tokens = normalized.split(' ').filter((t) => t.length >= 3);
        score = tokens.reduce((acc, t) => acc + (nn.includes(t) ? t.length : 0), 0);
      }
      if (score > 0 && (!bestAlias || score > bestAlias.score)) {
        bestAlias = { id: d.id, score };
      }
    }
    if (bestAlias && bestAlias.score >= 3) return bestAlias.id;
  }

  // 3) Direct fuzzy: header ↔ dept name
  let best: { id: string; score: number } | null = null;
  for (const d of officeDepts) {
    const names = [d.name, d.nameEn, d.id].filter(Boolean) as string[];
    for (const n of names) {
      const nn = normalizeDeptLabel(n);
      if (!nn) continue;
      if (normalized.includes(nn) || nn.includes(normalized)) {
        const score = Math.min(normalized.length, nn.length);
        if (!best || score > best.score) best = { id: d.id, score };
      }
    }
  }
  return best?.id ?? null;
}

export function parseStaffSheetRows(
  rows: StaffSheetRow[],
  departments: Department[]
): {
  people: ParsedStaffPerson[];
  skippedVacancies: number;
  unmatchedHeaders: string[];
  /** Every office-section name key from the sheet (even under unmatched headers). */
  sheetPersonKeys: string[];
} {
  const people: ParsedStaffPerson[] = [];
  const unmatchedHeaders: string[] = [];
  const sheetPersonKeys = new Set<string>();
  let skippedVacancies = 0;
  let currentDeptId: string | null = null;
  // Everything BEFORE the first «(структурний підрозділ)» = керівний штаб (ручний, ігнор)
  let inLeadershipZone = true;
  let inOfficeBlock = false; // true after first structural unit header

  for (const row of rows) {
    const colA = String(row.colA ?? '').trim();
    const colB = String(row.colB ?? '').trim();
    if (!colA && !colB) continue;

    // Column header / title rows
    if (/прізвище/i.test(colB) || /штатно-?посадов/i.test(colA)) {
      continue;
    }

    // Structural department header → leave leadership zone
    if (colA && !colB && isStructuralDepartmentHeader(colA)) {
      inOfficeBlock = true;
      const matched = matchDepartmentId(colA, departments);
      if (matched) {
        currentDeptId = matched;
        inLeadershipZone = false;
      } else {
        unmatchedHeaders.push(colA);
        currentDeptId = null;
        inLeadershipZone = false; // still left HQ block, but unknown dept
      }
      continue;
    }

    // Explicit board/leadership section titles
    if (colA && !colB && (isBoardSectionHeader(colA) || isLeadershipRole(colA))) {
      inLeadershipZone = true;
      currentDeptId = null;
      continue;
    }

    // Vacant role under current office dept
    if (colA && !colB) {
      if (!inLeadershipZone && (currentDeptId || inOfficeBlock)) skippedVacancies += 1;
      continue;
    }

    // Person row(s)
    if (colB) {
      // Керівний штаб + ролі на кшталт «Секретар КММР» — ніколи не синкаємо
      if (inLeadershipZone || isLeadershipRole(colA)) continue;
      if (!inOfficeBlock) continue;

      const names = splitStaffNames(colB);
      const role = cleanStaffRole(colA || 'Учасник') || 'Учасник';
      for (const name of names) {
        const key = normalizePersonKey(name);
        if (key) sheetPersonKeys.add(key);

        // Only upsert when dept header matched a site department
        if (!currentDeptId) continue;

        people.push({
          name,
          role,
          departmentId: currentDeptId,
          departmentIds: [currentDeptId],
        });
      }
    }
  }

  // Merge same person across rows/depts (e.g. PR deputy + SMM videographer)
  const merged = new Map<string, ParsedStaffPerson>();
  for (const p of people) {
    const key = normalizePersonKey(p.name);
    if (!key) continue;
    const prev = merged.get(key);
    if (!prev) {
      merged.set(key, {
        ...p,
        departmentIds: p.departmentIds || [p.departmentId],
      });
      continue;
    }
    const departmentIds = mergeDeptIds(prev.departmentIds, prev.departmentId, p.departmentIds, p.departmentId);
    // Prefer higher-ranked role's dept as primary
    const primary =
      roleRank(p.role) < roleRank(prev.role) ? p.departmentId : prev.departmentId;
    merged.set(key, {
      name: prev.name,
      role: mergeRoles(prev.role, p.role),
      departmentId: primary,
      departmentIds,
    });
  }

  return {
    people: [...merged.values()],
    skippedVacancies,
    unmatchedHeaders: [...new Set(unmatchedHeaders)],
    sheetPersonKeys: [...sheetPersonKeys],
  };
}

export function memberDeptIds(m: TeamMember): string[] {
  if (Array.isArray(m.departments) && m.departments.length > 0) return m.departments;
  return m.department ? [m.department] : [];
}

/** True if member belongs only to syncable office depts (safe to update/delete via sync). */
export function isOfficeOnlyMember(
  m: TeamMember,
  departments: Department[]
): boolean {
  const ids = memberDeptIds(m);
  if (ids.length === 0) return false;
  const boardIds = new Set(departments.filter(isBoardDepartment).map((d) => d.id));
  if (ids.some((id) => boardIds.has(id))) return false;
  const knownIds = new Set(departments.map((d) => d.id));
  const officeIds = new Set(departments.filter((d) => !isBoardDepartment(d)).map((d) => d.id));
  // Orphan cards (dept deleted from site) count as office-only → sync can remove them
  return ids.every((id) => officeIds.has(id) || !knownIds.has(id));
}

/** Accepts image URL string or a team member-like object with `image`. */
export function hasPhoto(imageOrMember?: string | { image?: string } | null): boolean {
  const raw =
    typeof imageOrMember === 'string'
      ? imageOrMember
      : imageOrMember && typeof imageOrMember === 'object'
        ? imageOrMember.image
        : '';
  const v = String(raw ?? '').trim();
  if (!v) return false;
  if (/placehold\.co/i.test(v)) return false;
  return true;
}
