/**
 * Ukrainian → Latin (approximate official passport table, KMU 2010).
 * Used for EN fields when a proper English name is not provided.
 */
const SINGLE: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  "'": '',
  '’': '',
  '`': '',
  ʼ: '',
};

function mapSpecial(ch: string, atStart: boolean): string | null {
  const lower = ch.toLowerCase();
  if (lower === 'є') return atStart ? 'ye' : 'ie';
  if (lower === 'ї') return atStart ? 'yi' : 'i';
  if (lower === 'ю') return atStart ? 'yu' : 'iu';
  if (lower === 'я') return atStart ? 'ya' : 'ia';
  return null;
}

function convertWord(word: string): string {
  let out = '';
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    const atStart = i === 0;
    const special = mapSpecial(ch, atStart);
    if (special !== null) {
      const mapped = special;
      out += ch === ch.toUpperCase() ? mapped.charAt(0).toUpperCase() + mapped.slice(1) : mapped;
      continue;
    }
    const lower = ch.toLowerCase();
    if (lower in SINGLE) {
      const mapped = SINGLE[lower];
      if (!mapped) continue;
      out += ch === ch.toUpperCase() ? mapped.charAt(0).toUpperCase() + mapped.slice(1) : mapped;
      continue;
    }
    out += ch;
  }
  return out;
}

/** «Рябчук Антон» → «Riabchuk Anton» */
export function transliterateUkToLat(text: string): string {
  if (!text) return '';
  // If already mostly Latin, keep as-is
  const letters = text.replace(/[^a-zA-Zа-яА-ЯіїєґІЇЄҐ]/g, '');
  if (letters && !/[а-яА-ЯіїєґІЇЄҐ]/.test(letters)) return text;

  return text
    .split(/(\s+)/)
    .map((part) => (/^\s+$/.test(part) ? part : convertWord(part)))
    .join('');
}

export function hasCyrillic(text: string): boolean {
  return /[а-яА-ЯіїєґІЇЄҐ]/.test(text);
}
