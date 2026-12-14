/**
 * 텍스트 측정·줄바꿈. 브라우저에서는 Canvas measureText, Node 테스트에서는 글자 폭 근사 측정기를 씁니다.
 *
 * 줄바꿈 규칙: 어절(띄어쓰기) 단위로 먼저 끊고(CSS word-break: keep-all과 같음), 한 어절이 한 줄보다 길면 글자 단위로 자릅니다.
 * 닫는 문장부호(.,!?)」』…)는 줄 첫머리에 오지 않게 앞 줄로 붙입니다. maxLines를 넘으면 마지막 줄 끝을 "…"로 줄입니다.
 */

/**
 * @typedef {'sans'|'serif'|'mono'|'display'} FontRole
 * @typedef {(text: string, size: number, opts?: { weight?: number | string, font?: FontRole }) => number} Measure
 */

/** 기본 글꼴 스택. 데모·렌더러에서 바꿔 끼울 수 있습니다. */
export const DEFAULT_FONTS = Object.freeze({
  sans: '"Pretendard", "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", "WenQuanYi Zen Hei", sans-serif',
  serif: '"Noto Serif KR", "Nanum Myeongjo", "AppleMyungjo", "Batang", "WenQuanYi Zen Hei", serif',
  mono: '"D2Coding", "Nanum Gothic Coding", "Consolas", "WenQuanYi Zen Hei Mono", monospace',
  display: '"Black Han Sans", "Jua", "Pretendard", "Noto Sans KR", "WenQuanYi Zen Hei", sans-serif',
});

/** 한 글자 폭(글자 크기 대비) 근사. 실제 글꼴보다 살짝 넓게 잡아 브라우저에서 넘치지 않게 합니다. @param {string} ch */
export function approxCharWidth(ch) {
  const cp = ch.codePointAt(0) ?? 0;
  if (ch === ' ') return 0.3;
  if ((cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0x3130 && cp <= 0x318f) || (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3000 && cp <= 0x30ff) || (cp >= 0xff00 && cp <= 0xffef)) return 1.0;
  if (cp >= 0x1f000) return 1.2;
  if (/[A-Z]/.test(ch)) return 0.68;
  if (/[mw]/.test(ch)) return 0.82;
  if (/[a-z0-9]/.test(ch)) return 0.58;
  if (/[.,:;'!|ilI]/.test(ch)) return 0.32;
  if (cp >= 0x2000 && cp <= 0x2bff) return 1.0;
  return 0.6;
}

/** Node용 근사 측정기(굵은 글씨 +6%, 고정폭은 한글 1.0·나머지 0.6). @returns {Measure} */
export function createApproxMeasure() {
  return (text, size, { weight = 400, font = 'sans' } = {}) => {
    let w = 0;
    for (const ch of String(text)) w += font === 'mono' ? (approxCharWidth(ch) >= 1 ? 1 : 0.6) : approxCharWidth(ch);
    return w * size * (Number(weight) >= 600 || weight === 'bold' ? 1.06 : 1);
  };
}

/**
 * 브라우저 Canvas 측정기.
 * @param {{ font: string, measureText(t: string): { width: number } }} ctx
 * @param {Partial<Record<FontRole, string>>} [fonts]
 * @returns {Measure}
 */
export function createCanvasMeasure(ctx, fonts = {}) {
  const stacks = { ...DEFAULT_FONTS, ...fonts };
  return (text, size, { weight = 400, font = 'sans' } = {}) => {
    ctx.font = `${weight} ${size}px ${stacks[font] ?? stacks.sans}`;
    return ctx.measureText(String(text)).width;
  };
}

const NO_LINE_START = /^[.,!?)\]}」』…~:;%”’、。，！？]/u;

/**
 * @param {string} text
 * @param {number} maxWidth
 * @param {{ measure: Measure, size: number, weight?: number | string, font?: FontRole, maxLines?: number, ellipsis?: string }} opts
 * @returns {{ lines: string[], truncated: boolean, widths: number[] }}
 */
export function wrapText(text, maxWidth, { measure, size, weight, font, maxLines = Infinity, ellipsis = '…' }) {
  const m = (t) => measure(t, size, { weight, font });
  /** @type {string[]} */
  const lines = [];
  for (const para of String(text ?? '').split(/\r?\n/)) {
    const words = para.split(/ +/).filter((w, i, arr) => w !== '' || arr.length === 1);
    let cur = '';
    for (const word of words) {
      const cand = cur ? `${cur} ${word}` : word;
      if (m(cand) <= maxWidth) { cur = cand; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      if (m(word) <= maxWidth) { cur = word; continue; }
      // 한 어절이 한 줄보다 길면 글자 단위로 자릅니다.
      let piece = '';
      for (const ch of word) {
        if (m(piece + ch) > maxWidth && piece) {
          if (NO_LINE_START.test(ch)) { piece += ch; continue; } // 문장부호는 앞 줄에 붙입니다(살짝 넘쳐도 됨 → 아래서 다듬음)
          lines.push(piece); piece = ch;
        } else piece += ch;
      }
      cur = piece;
    }
    lines.push(cur);
  }
  // 줄 첫머리 문장부호를 앞 줄로
  for (let i = 1; i < lines.length; i += 1) {
    while (NO_LINE_START.test(lines[i]) && lines[i - 1]) {
      const ch = [...lines[i]][0];
      lines[i - 1] += ch;
      lines[i] = lines[i].slice(ch.length).trimStart();
    }
  }
  let truncated = false;
  let out = lines;
  if (lines.length > maxLines) {
    truncated = true;
    out = lines.slice(0, Math.max(1, maxLines));
    out[out.length - 1] = ellipsize(`${out[out.length - 1]}`, maxWidth, { measure, size, weight, font, ellipsis, force: true });
  }
  out = out.map((l) => (m(l) > maxWidth ? ellipsize(l, maxWidth, { measure, size, weight, font, ellipsis }) : l));
  return { lines: out, truncated, widths: out.map(m) };
}

/**
 * 한 줄에 안 들어가면 끝을 "…"로 줄입니다.
 * @param {string} text @param {number} maxWidth
 * @param {{ measure: Measure, size: number, weight?: number | string, font?: FontRole, ellipsis?: string, force?: boolean }} opts
 */
export function ellipsize(text, maxWidth, { measure, size, weight, font, ellipsis = '…', force = false }) {
  const m = (t) => measure(t, size, { weight, font });
  if (!force && m(text) <= maxWidth) return text;
  if (m(ellipsis) > maxWidth) return '';
  const chars = [...text];
  while (chars.length && m(chars.join('').trimEnd() + ellipsis) > maxWidth) chars.pop();
  return chars.join('').trimEnd() + ellipsis;
}

/**
 * 주어진 폭·줄 수 안에 들어가는 가장 큰 글자 크기(1px 단위로 줄임).
 * @param {string} text @param {number} maxWidth
 * @param {{ measure: Measure, size: number, minSize?: number, maxLines?: number, weight?: number | string, font?: FontRole }} opts
 */
export function fitFontSize(text, maxWidth, { measure, size, minSize = Math.round(size * 0.5), maxLines = 1, weight, font }) {
  for (let s = size; s > minSize; s -= 1) {
    const r = wrapText(text, maxWidth, { measure, size: s, weight, font, maxLines: Infinity });
    if (r.lines.length <= maxLines) return s;
  }
  return minSize;
}
