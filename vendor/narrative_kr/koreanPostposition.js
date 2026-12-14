const PARTICLES = new Map([
  ["은/는", ["은", "는"]],
  ["이/가", ["이", "가"]],
  ["을/를", ["을", "를"]],
  ["과/와", ["과", "와"]],
  ["으로/로", ["으로", "로"]],
  ["이야/야", ["이야", "야"]],
  ["이랑/랑", ["이랑", "랑"]],
]);

const DIGIT_ENDINGS = [
  "consonant", "rieul", "vowel", "consonant", "vowel",
  "vowel", "consonant", "rieul", "rieul", "vowel",
];

// Powers of 10 grouped in four digits, from 만 to 무량대수.
const LARGE_UNITS = [
  "", "만", "억", "조", "경", "해", "자", "양", "구", "간", "정", "재", "극",
  "항하사", "아승기", "나유타", "불가사의", "무량대수",
];

const NUMERAL = /^[+-]?(?:(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?|\.(\d+))(?:e([+-]?\d+))?$/i;
const LEADING_WRAPPER = /^[\s\p{Ps}\p{Pi}'"]+/u;
const TRAILING_DECORATION = /^[\s\p{P}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u200D]$/u;
const PLACEHOLDER = /\{([^{}|]+)(?:\|([^{}|]+))?\}/gu;

function classifyHangul(character) {
  const code = character.codePointAt(0);
  if (code >= 0xAC00 && code <= 0xD7A3) {
    const coda = (code - 0xAC00) % 28;
    if (coda === 0) return "vowel";
    return coda === 8 ? "rieul" : "consonant";
  }
  if (character === "ᄅ" || character === "ᆯ") return "rieul";
  if (/[\u1100-\u115E\u11A8-\u11FF\uA960-\uA97C\uD7CB-\uD7FB]/u.test(character)) return "consonant";
  if (/[\u1161-\u11A7\uD7B0-\uD7C6]/u.test(character)) return "vowel";
  return "unknown";
}

function classifyNumeral(spelling) {
  const match = NUMERAL.exec(spelling);
  if (!match) return DIGIT_ENDINGS[spelling.at(-1)];

  const [, integer = "", decimal, decimalOnly, exponent] = match;
  const fraction = decimal ?? decimalOnly ?? "";
  if (fraction && exponent === undefined) return DIGIT_ENDINGS[fraction.at(-1)];

  const integerDigits = integer.replaceAll(",", "");
  if (exponent === undefined && /^0\d/u.test(integerDigits)) {
    return DIGIT_ENDINGS[integerDigits.at(-1)];
  }

  const digits = integerDigits + fraction;
  const lastSignificantDigit = /([1-9])(0*)$/u.exec(digits);
  if (!lastSignificantDigit) return DIGIT_ENDINGS[0];

  const trailingZeros = lastSignificantDigit[2].length + Number(exponent ?? 0) - fraction.length;
  if (trailingZeros < 0) return DIGIT_ENDINGS[digits.at(-1)];
  if (trailingZeros === 0) return DIGIT_ENDINGS[lastSignificantDigit[1]];
  if (trailingZeros < 4) return "consonant";

  const unit = LARGE_UNITS[Math.floor(trailingZeros / 4)];
  return unit ? classifyHangul(unit.at(-1)) : "unknown";
}

function classifyLatin(letters) {
  if (letters.length === 1 || /^[A-Z]+$/u.test(letters)) {
    const last = letters.at(-1).toUpperCase();
    if (last === "L" || last === "R") return "rieul";
    return last === "M" || last === "N" ? "consonant" : "vowel";
  }
  if (/le?$/iu.test(letters)) return "rieul";
  if (/(?:[mn]e?|ng)$/iu.test(letters)) return "consonant";
  return "vowel";
}

/** Classifies the spoken ending used to select a Korean particle. */
export function classifyKrEnding(value) {
  if (value == null) return "unknown";
  const characters = Array.from(String(value).normalize("NFKC").replace(LEADING_WRAPPER, ""));
  while (characters.length && TRAILING_DECORATION.test(characters.at(-1))) characters.pop();
  if (characters.length === 0) return "unknown";

  const last = characters.at(-1);
  const hangulEnding = classifyHangul(last);
  if (hangulEnding !== "unknown") return hangulEnding;
  const spelling = characters.join("");
  if (/\d/u.test(last)) return classifyNumeral(spelling);

  const letters = spelling.normalize("NFD").replace(/\p{M}/gu, "").match(/(?:^|[^a-z])([a-z]+)$/iu)?.[1];
  return letters ? classifyLatin(letters) : "unknown";
}

/** Selects from a supported pair written as 받침형/모음형. */
export function selectKrParticle(value, pair) {
  const particles = PARTICLES.get(pair);
  if (!particles) throw new RangeError(`Unsupported Korean particle pair: ${pair}`);

  const ending = classifyKrEnding(value);
  const useConsonantForm = ending === "consonant" || (ending === "rieul" && pair !== "으로/로");
  return particles[useConsonantForm ? 0 : 1];
}

/** Expands plain text placeholders with an optional particle and per-key pronunciation. */
export function formatKr(template, vars = {}, { pronunciations = {} } = {}) {
  return String(template).replace(PLACEHOLDER, (placeholder, rawKey, rawPair) => {
    const key = rawKey.trim();
    const pair = rawPair?.trim();
    if (!key || !Object.hasOwn(vars, key) || (pair !== undefined && !PARTICLES.has(pair))) {
      return placeholder;
    }
    const value = vars[key];
    if (value == null) return placeholder;
    const text = String(value);
    if (pair === undefined || text.trim() === "") return text;

    const pronunciation = Object.hasOwn(pronunciations, key) ? pronunciations[key] : text;
    return text + selectKrParticle(pronunciation ?? text, pair);
  });
}
