import { Department, TeamMember } from '../types';

export type StaffSheetRow = {
  colA?: string;
  colB?: string;
};

export type ParsedStaffPerson = {
  name: string;
  role: string;
  departmentId: string;
};

export type StaffSyncReport = {
  updated: number;
  added: number;
  deleted: number;
  skippedVacancies: number;
  unmatchedHeaders: string[];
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
  { test: /\bhr\b|ейчар|людськ.*ресурс/i, hints: ['hr', 'ейчар', 'людськ'] },
  { test: /\bit\b|айти|інформац.*технол/i, hints: ['it', 'айти', 'інформ'] },
  { test: /\bsmm\b|есемем|соцмереж/i, hints: ['smm', 'есемем', 'соцмереж'] },
  { test: /піар|\bpr\b|піар|зв.?язк.*громад/i, hints: ['піар', 'pr', 'зв\'язк'] },
  { test: /проєктн|проектн|project/i, hints: ['проєкт', 'проект', 'project'] },
  { test: /секретаріат|secretariat/i, hints: ['секретаріат', 'secretariat'] },
  { test: /фандрайз|fundraising|фандрейз/i, hints: ['фандрайз', 'fundraising', 'фандрейз'] },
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
  return STRUCTURAL_UNIT_RE.test(colA.trim());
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
    .replace(/[^a-zа-яіїєґё0-9\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchDepartmentId(
  header: string,
  departments: Department[]
): string | null {
  const officeDepts = departments.filter((d) => !isBoardDepartment(d));
  const normalized = normalizeDeptLabel(header);
  if (!normalized) return null;

  // Alias pass
  for (const alias of OFFICE_DEPT_ALIASES) {
    if (!alias.test.test(header) && !alias.test.test(normalized)) continue;
    const found = officeDepts.find((d) => {
      const blob = `${d.name} ${d.nameEn || ''} ${d.id}`.toLowerCase();
      return alias.hints.some((h) => blob.includes(h.toLowerCase()));
    });
    if (found) return found.id;
  }

  // Direct fuzzy: header contains dept name or vice versa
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
): { people: ParsedStaffPerson[]; skippedVacancies: number; unmatchedHeaders: string[] } {
  const people: ParsedStaffPerson[] = [];
  const unmatchedHeaders: string[] = [];
  let skippedVacancies = 0;
  let currentDeptId: string | null = null;
  // Everything BEFORE the first «(структурний підрозділ)» = керівний штаб (ручний, ігнор)
  let inLeadershipZone = true;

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
      if (!inLeadershipZone && currentDeptId) skippedVacancies += 1;
      continue;
    }

    // Person row(s)
    if (colB) {
      // Керівний штаб + ролі на кшталт «Секретар КММР» — ніколи не синкаємо
      if (inLeadershipZone || !currentDeptId || isLeadershipRole(colA)) continue;

      const names = splitStaffNames(colB);
      for (const name of names) {
        people.push({
          name,
          role: colA || 'Учасник',
          departmentId: currentDeptId,
        });
      }
    }
  }

  return { people, skippedVacancies, unmatchedHeaders: [...new Set(unmatchedHeaders)] };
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
  const officeIds = new Set(departments.filter((d) => !isBoardDepartment(d)).map((d) => d.id));
  return ids.every((id) => officeIds.has(id));
}

export function hasPhoto(image?: string): boolean {
  const v = (image || '').trim();
  if (!v) return false;
  if (/placehold\.co/i.test(v)) return false;
  return true;
}
