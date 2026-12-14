/**
 * 카드 그리기 목록(display list) 빌더. 템플릿은 Canvas를 직접 만지지 않고 이 빌더로 도형·글자 목록만 만듭니다.
 * 그래서 Node에서도 레이아웃(경계·줄바꿈·겹침)을 테스트할 수 있고, 브라우저 renderer.js가 같은 목록을 Canvas에 그립니다.
 */
import { ellipsize, fitFontSize, wrapText } from './textLayout.js';

/** 공유 카드 크기: 트위터/X 타임라인 16:9 가로형, 인스타·X 정방형. */
export const CARD_SIZES = Object.freeze({
  landscape: Object.freeze({ id: 'landscape', label: '가로 1200×675 (X 타임라인)', w: 1200, h: 675 }),
  square: Object.freeze({ id: 'square', label: '정방형 1080×1080', w: 1080, h: 1080 }),
});

/**
 * @typedef {import('./textLayout.js').FontRole} FontRole
 * @typedef {{ fill?: string, stroke?: string, lineWidth?: number, radius?: number, dash?: number[], alpha?: number }} ShapeStyle
 * @typedef {{ size: number, weight?: number | string, color?: string, align?: 'left'|'center'|'right', font?: FontRole, alpha?: number, angle?: number, letterSpacing?: number }} TextStyle
 * @typedef {(
 *   { op: 'rect', x: number, y: number, w: number, h: number } & ShapeStyle |
 *   { op: 'circle', cx: number, cy: number, r: number } & ShapeStyle |
 *   { op: 'line', x1: number, y1: number, x2: number, y2: number, color: string, width: number, dash?: number[], alpha?: number } |
 *   { op: 'path', points: [number, number][], close?: boolean } & ShapeStyle |
 *   { op: 'arrow', x1: number, y1: number, x2: number, y2: number, cx: number, cy: number, color: string, width: number, head: number, dash?: number[] } |
 *   { op: 'gradient', x: number, y: number, w: number, h: number, stops: [number, string][], dir: 'vertical'|'horizontal'|'radial', radius?: number } |
 *   { op: 'avatar', cx: number, cy: number, r: number, src: string | null, name: string, color: string, ring?: string, ringWidth?: number } |
 *   { op: 'text', x: number, y: number, text: string, w: number, maxWidth: number } & TextStyle
 * )} DrawOp
 */

/**
 * @param {{ w: number, h: number }} size
 * @param {import('./textLayout.js').Measure} measure
 */
export function createBuilder(size, measure) {
  /** @type {DrawOp[]} */
  const ops = [];
  const b = {
    W: size.w,
    H: size.h,
    square: size.h / size.w > 0.9,
    ops,
    measure,
    /** @param {number} x @param {number} y @param {number} w @param {number} h @param {ShapeStyle} [st] */
    rect(x, y, w, h, st = {}) { ops.push({ op: 'rect', x, y, w, h, ...st }); },
    /** @param {number} cx @param {number} cy @param {number} r @param {ShapeStyle} [st] */
    circle(cx, cy, r, st = {}) { ops.push({ op: 'circle', cx, cy, r, ...st }); },
    /** @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 @param {string} color @param {number} [width] @param {{ dash?: number[], alpha?: number }} [st] */
    line(x1, y1, x2, y2, color, width = 1, st = {}) { ops.push({ op: 'line', x1, y1, x2, y2, color, width, ...st }); },
    /** @param {[number, number][]} points @param {ShapeStyle & { close?: boolean }} [st] */
    path(points, st = {}) { ops.push({ op: 'path', points, close: true, ...st }); },
    /** @param {number} x @param {number} y @param {number} w @param {number} h @param {[number, string][]} stops @param {'vertical'|'horizontal'|'radial'} [dir] */
    gradient(x, y, w, h, stops, dir = 'vertical') { ops.push({ op: 'gradient', x, y, w, h, stops, dir }); },
    /** @param {number} cx @param {number} cy @param {number} r @param {{ src?: string | null, name?: string, color?: string, ring?: string, ringWidth?: number }} a */
    avatar(cx, cy, r, a) { ops.push({ op: 'avatar', cx, cy, r, src: a.src ?? null, name: a.name ?? '', color: a.color ?? '#888', ring: a.ring, ringWidth: a.ringWidth }); },
    /**
     * 곡선 화살표(이차 베지어). bend는 진행 방향 왼쪽으로 휘는 정도(px).
     * @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 @param {{ color: string, width?: number, head?: number, bend?: number, dash?: number[] }} st
     */
    arrow(x1, y1, x2, y2, { color, width = 3, head = 12, bend = 0, dash }) {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const nx = -(y2 - y1) / len;
      const ny = (x2 - x1) / len;
      const cx = mx + nx * bend;
      const cy = my + ny * bend;
      ops.push({ op: 'arrow', x1, y1, x2, y2, cx, cy, color, width, head, dash });
      /** 곡선 위 t(0=시작, 1=끝) 지점. @param {number} t */
      const at = (t) => ({ x: (1 - t) ** 2 * x1 + 2 * (1 - t) * t * cx + t * t * x2, y: (1 - t) ** 2 * y1 + 2 * (1 - t) * t * cy + t * t * y2 });
      return { ...at(0.5), at };
    },
    /**
     * 한 줄 글자. maxWidth를 넘으면 shrink(최소 크기까지 줄임) 후에도 넘치면 "…"로 자릅니다. 위쪽(top) 기준 y.
     * @param {string} text @param {number} x @param {number} y @param {TextStyle & { maxWidth?: number, shrink?: boolean, minSize?: number }} st
     * @returns {{ w: number, h: number, size: number }}
     */
    text(text, x, y, st) {
      const { maxWidth = b.W, shrink = false, minSize, ...style } = st;
      let s = style.size;
      const mopts = { weight: style.weight, font: style.font };
      let str = String(text ?? '');
      if (shrink && measure(str, s, mopts) > maxWidth) s = fitFontSize(str, maxWidth, { measure, size: s, minSize, maxLines: 1, ...mopts });
      if (measure(str, s, mopts) > maxWidth) str = ellipsize(str, maxWidth, { measure, size: s, ...mopts });
      const w = measure(str, s, mopts);
      if (str) ops.push({ op: 'text', x, y, text: str, w, maxWidth, ...style, size: s });
      return { w, h: s * 1.2, size: s };
    },
    /**
     * 여러 줄 문단. 줄바꿈 후 아래쪽 y를 돌려줍니다.
     * @param {string} text @param {number} x @param {number} y @param {number} width
     * @param {TextStyle & { lineHeight?: number, maxLines?: number, fit?: { minSize: number, maxLines: number } }} st
     * @returns {{ bottom: number, lines: string[], size: number, truncated: boolean }}
     */
    para(text, x, y, width, st) {
      const { lineHeight = 1.45, maxLines = Infinity, fit, ...style } = st;
      let size = style.size;
      const mopts = { weight: style.weight, font: style.font };
      if (fit) size = fitFontSize(String(text ?? ''), width, { measure, size, minSize: fit.minSize, maxLines: fit.maxLines, ...mopts });
      const { lines, truncated } = wrapText(String(text ?? ''), width, { measure, size, ...mopts, maxLines: fit ? Math.min(maxLines, fit.maxLines) : maxLines });
      const ax = style.align === 'center' ? x + width / 2 : style.align === 'right' ? x + width : x;
      lines.forEach((ln, i) => {
        if (ln) ops.push({ op: 'text', x: ax, y: y + i * size * lineHeight, text: ln, w: measure(ln, size, mopts), maxWidth: width, ...style, size });
      });
      return { bottom: y + lines.length * size * lineHeight, lines, size, truncated };
    },
  };
  return b;
}

/** @typedef {ReturnType<typeof createBuilder>} CardBuilder */

/**
 * 그리기 목록의 글자 경계 상자(정렬 반영, 회전한 글자는 제외).
 * @param {DrawOp} op @returns {{ x: number, y: number, w: number, h: number } | null}
 */
export function textBounds(op) {
  if (op.op !== 'text' || op.angle) return null;
  const x = op.align === 'center' ? op.x - op.w / 2 : op.align === 'right' ? op.x - op.w : op.x;
  return { x, y: op.y, w: op.w, h: op.size * 1.2 };
}
