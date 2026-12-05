import { hasCyrillic, preferLatinName, transliterateUkToLat } from './transliterate';

/** Exact role / title translations (lowercase keys). */
const ROLE_EXACT: Record<string, string> = {
  'голова кммр': 'Head of KMMR',
  'голова київської міської молодіжної ради': 'Head of KMMR',
  'секретар кммр': 'Secretary of KMMR',
  'секретар київської міської молодіжної ради': 'Secretary of KMMR',
  'заступник секретаря кммр': 'Deputy Secretary of KMMR',
  'заступник секретаря': 'Deputy Secretary',
  'член ради': 'Council Member',
  'члени ради': 'Council Members',
  'член правління': 'Board Member',
  'бухгалтер': 'Accountant',
  'юрист кммр': 'KMMR Legal Counsel',
  'юрист': 'Legal Counsel',
  'ревізор кммр': 'KMMR Auditor',
  'ревізор': 'Auditor',
  'офіс-менеджер': 'Office Manager',
  'офіс менеджер': 'Office Manager',
  'секретар протоколів': 'Protocol Secretary',
  'координатор вхідної кореспонденції': 'Incoming Correspondence Coordinator',
  'асистент секретаріату': 'Secretariat Assistant',
  'керівник секретаріату': 'Head of Secretariat',
  'менеджер написання нормативних документів': 'Regulatory Documents Manager',
  'smm менеджер': 'SMM Manager',
  'контент менеджер': 'Content Manager',
  'контент-менеджер': 'Content Manager',
  'копірайтер': 'Copywriter',
  'редактор текстів': 'Text Editor',
  'головний дизайнер': 'Lead Designer',
  'фотограф': 'Photographer',
  'фоторедактор': 'Photo Editor',
  'відеограф': 'Videographer',
  'аналітик контенту соціальних мереж': 'Social Media Content Analyst',
  'керівник pr відділу': 'Head of PR',
  'заступник керівника pr': 'Deputy Head of PR',
  'заступинк керівника pr-відділу': 'Deputy Head of PR',
  'заступник керівника pr-відділу': 'Deputy Head of PR',
  'контент-продюсер pr': 'PR Content Producer',
  'прес-секретар': 'Press Secretary',
  'координатор роботи зі стейкхолдерами': 'Stakeholder Relations Coordinator',
  'фахівець із публічних комунікацій': 'Public Communications Specialist',
  'менеджер розвитку аудиторії': 'Audience Development Manager',
  'координатор мотивації та визнання': 'Motivation & Recognition Coordinator',
  'аналітик внутрішнього клімату': 'Internal Climate Analyst',
  'фахівець зі сторітелінгу та сценаріїв': 'Storytelling & Script Specialist',
  "інтерв'юер": 'Interviewer',
  'інтерв’юер': 'Interviewer',
  'оператор': 'Camera Operator',
  'керівник фандрайзингової команди': 'Head of Fundraising',
  'заступник керівника': 'Deputy Head',
  'грант-менеджер': 'Grant Manager',
  'координатор донорів': 'Donor Coordinator',
  'аналітик грантів': 'Grant Analyst',
  'менеджер партнерств': 'Partnerships Manager',
  'асистент фандрайзингу': 'Fundraising Assistant',
  'голова pr': 'Head of PR',
  'голова smm': 'Head of SMM',
  'head of hr': 'Head of HR',
  hr: 'HR',
  'міжнародна комісарка': 'International Commissioner',
  'міжнародний комісар': 'International Commissioner',
  'міжнародна комісарка кммр': 'International Commissioner',
};

const DEPT_EXACT: Record<string, string> = {
  секретаріат: 'Secretariat',
  'smm команда': 'SMM Team',
  'smm відділ': 'SMM Department',
  'pr відділ': 'PR Department',
  'піар відділ': 'PR Department',
  'hr відділ': 'HR Department',
  'it відділ': 'IT Department',
  'айти відділ': 'IT Department',
  'проєктний відділ': 'Project Department',
  'проектний відділ': 'Project Department',
  'міжнародний відділ': 'International Department',
  'фандрайзингова команда': 'Fundraising Team',
  'фандрайзинг': 'Fundraising',
  правління: 'Board',
  'керівний штаб': 'Leadership',
};

/** Longer phrases first — applied when no exact match. */
const PHRASE_REPLACEMENTS: [RegExp, string][] = [
  [/київської\s+міської\s+молодіжної\s+ради/gi, 'KMMR'],
  [/керівник\s+структурного\s+підрозділу/gi, 'Unit Head'],
  [/керівниця\s+структурного\s+підрозділу/gi, 'Unit Head'],
  [/керівник\s+секретаріату/gi, 'Head of Secretariat'],
  [/керівник\s+pr\s*відділу/gi, 'Head of PR'],
  [/керівник\s+фандрайзингової\s+команди/gi, 'Head of Fundraising'],
  [/асистент\s+секретаріату/gi, 'Secretariat Assistant'],
  [/заступник\s+секретаря/gi, 'Deputy Secretary'],
  [/заступник\s+керівника/gi, 'Deputy Head'],
  [/голова\s+кммр/gi, 'Head of KMMR'],
  [/секретар\s+кммр/gi, 'Secretary of KMMR'],
  [/структурн(ий|ого)?\s*підрозділ/gi, ''],
  [/команди?/gi, 'Team'],
  [/відділ(у|ом)?/gi, 'Department'],
  [/голова/gi, 'Head'],
  [/секретар/gi, 'Secretary'],
  [/керівник/gi, 'Head'],
  [/керівниця/gi, 'Head'],
  [/заступник/gi, 'Deputy'],
  [/менеджер/gi, 'Manager'],
  [/координатор/gi, 'Coordinator'],
  [/асистент/gi, 'Assistant'],
  [/фахівець/gi, 'Specialist'],
  [/аналітик/gi, 'Analyst'],
  [/секретаріат(у)?/gi, 'Secretariat'],
  [/фандрайзинг(ової|у)?/gi, 'Fundraising'],
  [/міжнародн(ий|ого|ої)?/gi, 'International'],
  [/про[єе]ктн(ий|ого)?/gi, 'Project'],
];

function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function applyPhraseMap(text: string): string {
  let out = text;
  for (const [re, en] of PHRASE_REPLACEMENTS) {
    out = out.replace(re, en);
  }
  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/[()]/g, '')
    .trim();
}

function textOf(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join(', ');
  return '';
}

/** Titles/roles: real EN translation when possible (not letter-by-letter). */
export function localizeRole(roleUk: string, roleEn?: string): string {
  const uk = textOf(roleUk)
    .replace(/\(\s*керівни[кц]я?\s+структурного\s+підрозділу\s*\)/gi, '')
    .replace(/\([^)]*структурн[^)]*підрозділ[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const en = textOf(roleEn).trim();
  // Ignore EN that still contains the structural-unit noise or Cyrillic
  if (en && !hasCyrillic(en) && !/structural|структурн/i.test(en)) return en;
  if (!uk) return en;

  const key = normalizeKey(uk);
  if (ROLE_EXACT[key]) return ROLE_EXACT[key];

  // Drop parenthetical notes («керівник структурного підрозділу») then retry
  const withoutParens = uk.replace(/\(.*?\)/g, ' ').replace(/\s+/g, ' ').trim();
  const stripped = normalizeKey(withoutParens);
  if (ROLE_EXACT[stripped]) return ROLE_EXACT[stripped];

  const phrased = applyPhraseMap(withoutParens || uk);
  if (phrased && !hasCyrillic(phrased)) return phrased;

  // Last resort: transliterate leftover Cyrillic bits
  return hasCyrillic(phrased) ? transliterateUkToLat(phrased || uk) : phrased || uk;
}

/** Department labels on EN. */
export function localizeDeptName(nameUk: string, nameEn?: string): string {
  const uk = (nameUk || '').trim();
  const en = (nameEn || '').trim();
  if (en && !hasCyrillic(en)) return en;
  if (!uk) return en;

  const key = normalizeKey(uk.replace(/\(.*?\)/g, ' '));
  if (DEPT_EXACT[key]) return DEPT_EXACT[key];

  for (const [k, v] of Object.entries(DEPT_EXACT)) {
    if (key.includes(k)) return v;
  }

  const phrased = applyPhraseMap(uk);
  if (phrased && !hasCyrillic(phrased)) return phrased;
  return hasCyrillic(phrased || uk) ? transliterateUkToLat(phrased || uk) : phrased || uk;
}

/** Person name: transliteration (never machine-translate surnames). */
export function localizePersonName(nameUk: string, nameEn?: string): string {
  return preferLatinName(nameUk, nameEn);
}

/** Labels in «Про людину» bullets. */
const DETAIL_LABELS: Record<string, string> = {
  освіта: 'Education',
  досвід: 'Experience',
  вік: 'Age',
  місто: 'City',
  університет: 'University',
  школа: 'School',
  посада: 'Position',
  хобі: 'Hobbies',
  інтереси: 'Interests',
  мова: 'Language',
  мови: 'Languages',
  факультет: 'Faculty',
  спеціальність: 'Major',
  робота: 'Work',
  проєкти: 'Projects',
  проекти: 'Projects',
};

/** Common value snippets inside detail bullets. */
const DETAIL_VALUE_PHRASES: [RegExp, string][] = [
  [/рік\s+в\s+громадській\s+діяльності/gi, '1 year in civic activity'],
  [/років\s+в\s+громадській\s+діяльності/gi, 'years in civic activity'],
  [/наразі\s+є\s+членкинею/gi, 'currently a member of'],
  [/наразі\s+є\s+членом/gi, 'currently a member of'],
  [/декількох\s+масштабних\s+організацій\s+у\s+києві/gi, 'several major organizations in Kyiv'],
  [/громадській\s+діяльності/gi, 'civic activity'],
  [/школа/gi, 'School'],
  [/університет/gi, 'University'],
  [/київськ(ий|ого|ому)?/gi, 'Kyiv'],
  [/ім[.\s]*т\.?\s*шевченка/gi, 'Taras Shevchenko'],
];

/**
 * Free-text (bio): use EN if Latin; ignore Cyrillic «EN» copies.
 */
export function localizeFreeText(textUk: string, textEn?: string): string {
  const en = (textEn || '').trim();
  if (en && !hasCyrillic(en)) return en;
  const uk = (textUk || '').trim();
  if (!uk) return '';
  if (hasCyrillic(uk)) return '';
  return uk;
}

function translateDetailLabel(label: string): string {
  const key = normalizeKey(label);
  if (DETAIL_LABELS[key]) return DETAIL_LABELS[key];
  if (!hasCyrillic(label)) return label;
  return transliterateUkToLat(label);
}

function translateDetailValue(value: string): string {
  if (!value) return '';
  if (!hasCyrillic(value)) return value;

  let out = value;
  for (const [re, en] of DETAIL_VALUE_PHRASES) {
    out = out.replace(re, en);
  }
  // Leftover Cyrillic → transliterate (names, school titles, etc.)
  if (hasCyrillic(out)) {
    out = out
      .split(/(\s+)/)
      .map((part) => {
        if (/^\s+$/.test(part) || !hasCyrillic(part)) return part;
        return transliterateUkToLat(part);
      })
      .join('');
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** One «Освіта: …» / «Досвід: …» line → English. */
export function localizeDetailLine(line: string): string {
  const raw = (line || '').trim();
  if (!raw) return '';
  if (!hasCyrillic(raw)) return raw;

  const m = raw.match(/^([^:：—\-]+)[:：—\-]\s*(.*)$/s);
  if (m) {
    const label = translateDetailLabel(m[1].trim());
    const value = translateDetailValue(m[2].trim());
    return value ? `${label}: ${value}` : `${label}:`;
  }
  return translateDetailValue(raw);
}

export function localizeFreeTextList(
  listUk?: string[],
  listEn?: string[]
): string[] {
  const enList = (listEn || []).map((x) => (x || '').trim()).filter(Boolean);
  const ukList = (listUk || []).map((x) => (x || '').trim()).filter(Boolean);

  // Prefer real Latin EN lines; Cyrillic «EN» copies are treated as broken
  const enLatin = enList.filter((x) => !hasCyrillic(x));
  if (enLatin.length > 0) return enLatin;

  const source = enList.length > 0 ? enList : ukList;
  return source.map(localizeDetailLine).filter(Boolean);
}
