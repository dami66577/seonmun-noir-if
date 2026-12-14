/**
 * 브라우저 Canvas 렌더러: 그리기 목록 → Canvas 2D → PNG(다운로드·클립보드). 서버가 필요 없습니다.
 */
import { buildCard, suggestedFileName } from './card.js';
import { DEFAULT_FONTS, createCanvasMeasure } from './textLayout.js';

/**
 * 목록에 든 이미지(초상화) 주소를 미리 불러옵니다. 실패한 이미지는 이름 첫 글자 동그라미로 그립니다.
 * @param {import('./builder.js').DrawOp[]} ops
 * @param {{ createImage?: () => HTMLImageElement }} [opts]
 * @returns {Promise<Map<string, CanvasImageSource>>}
 */
export async function loadCardImages(ops, { createImage = () => new Image() } = {}) {
  /** @type {Map<string, CanvasImageSource>} */
  const map = new Map();
  const srcs = [...new Set(ops.filter((o) => o.op === 'avatar' && o.src).map((o) => /** @type {string} */ (/** @type {any} */ (o).src)))];
  await Promise.all(srcs.map((src) => new Promise((resolve) => {
    const img = createImage();
    if (!/^data:/.test(src)) img.crossOrigin = 'anonymous';
    img.onload = () => { map.set(src, img); resolve(null); };
    img.onerror = () => resolve(null);
    img.src = src;
  })));
  return map;
}

/** @param {CanvasRenderingContext2D} ctx @param {import('./builder.js').ShapeStyle} st */
function fillStroke(ctx, st) {
  if (st.fill) { ctx.fillStyle = st.fill; ctx.fill(); }
  if (st.stroke) { ctx.strokeStyle = st.stroke; ctx.lineWidth = st.lineWidth ?? 1; ctx.setLineDash(st.dash ?? []); ctx.stroke(); ctx.setLineDash([]); }
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {import('./builder.js').DrawOp[]} ops
 * @param {{ images?: Map<string, CanvasImageSource>, fonts?: Partial<typeof DEFAULT_FONTS> }} [opts]
 */
export function drawCardOps(ctx, ops, { images = new Map(), fonts = {} } = {}) {
  const stacks = { ...DEFAULT_FONTS, ...fonts };
  for (const o of ops) {
    ctx.save();
    if ('alpha' in o && o.alpha !== undefined) ctx.globalAlpha = o.alpha;
    switch (o.op) {
      case 'rect':
        ctx.beginPath();
        if (o.radius) ctx.roundRect(o.x, o.y, o.w, o.h, o.radius); else ctx.rect(o.x, o.y, o.w, o.h);
        fillStroke(ctx, o);
        break;
      case 'circle':
        ctx.beginPath(); ctx.arc(o.cx, o.cy, o.r, 0, Math.PI * 2); fillStroke(ctx, o);
        break;
      case 'line':
        ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2);
        ctx.strokeStyle = o.color; ctx.lineWidth = o.width; ctx.setLineDash(o.dash ?? []); ctx.stroke();
        break;
      case 'path':
        ctx.beginPath();
        o.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        if (o.close !== false) ctx.closePath();
        fillStroke(ctx, o);
        break;
      case 'gradient': {
        const g = o.dir === 'radial'
          ? ctx.createRadialGradient(o.x + o.w / 2, o.y + o.h / 2, 0, o.x + o.w / 2, o.y + o.h / 2, Math.hypot(o.w, o.h) / 2)
          : o.dir === 'horizontal' ? ctx.createLinearGradient(o.x, 0, o.x + o.w, 0) : ctx.createLinearGradient(0, o.y, 0, o.y + o.h);
        for (const [at, c] of o.stops) g.addColorStop(at, c);
        ctx.fillStyle = g; ctx.fillRect(o.x, o.y, o.w, o.h);
        break;
      }
      case 'arrow': {
        ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.width; ctx.lineCap = 'round';
        // 화살촉 방향 = 곡선 끝 접선(제어점→끝점)
        const ang = Math.atan2(o.y2 - o.cy, o.x2 - o.cx);
        const bx = o.x2 - Math.cos(ang) * o.head * 0.8;
        const by = o.y2 - Math.sin(ang) * o.head * 0.8;
        ctx.setLineDash(o.dash ?? []);
        ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.quadraticCurveTo(o.cx, o.cy, bx, by); ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(o.x2, o.y2);
        ctx.lineTo(o.x2 - Math.cos(ang - 0.42) * o.head, o.y2 - Math.sin(ang - 0.42) * o.head);
        ctx.lineTo(o.x2 - Math.cos(ang + 0.42) * o.head, o.y2 - Math.sin(ang + 0.42) * o.head);
        ctx.closePath(); ctx.fill();
        break;
      }
      case 'avatar': {
        ctx.beginPath(); ctx.arc(o.cx, o.cy, o.r, 0, Math.PI * 2);
        ctx.fillStyle = o.color; ctx.fill();
        const img = o.src ? images.get(o.src) : undefined;
        if (img) {
          ctx.save(); ctx.clip();
          const iw = /** @type {any} */ (img).naturalWidth || /** @type {any} */ (img).width || 1;
          const ih = /** @type {any} */ (img).naturalHeight || /** @type {any} */ (img).height || 1;
          const s = Math.max((o.r * 2) / iw, (o.r * 2) / ih);
          ctx.drawImage(img, o.cx - (iw * s) / 2, o.cy - (ih * s) / 2, iw * s, ih * s);
          ctx.restore();
        } else {
          ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.font = `800 ${Math.round(o.r * 0.9)}px ${stacks.sans}`;
          ctx.fillText([...o.name][0] ?? '?', o.cx, o.cy + o.r * 0.04);
        }
        if (o.ring) { ctx.beginPath(); ctx.arc(o.cx, o.cy, o.r, 0, Math.PI * 2); ctx.strokeStyle = o.ring; ctx.lineWidth = o.ringWidth ?? 3; ctx.stroke(); }
        break;
      }
      case 'text': {
        ctx.font = `${o.weight ?? 400} ${o.size}px ${stacks[o.font ?? 'sans'] ?? stacks.sans}`;
        ctx.fillStyle = o.color ?? '#000';
        ctx.textAlign = o.align ?? 'left';
        ctx.textBaseline = 'top';
        if (o.letterSpacing && 'letterSpacing' in ctx) /** @type {any} */ (ctx).letterSpacing = `${o.letterSpacing}px`;
        if (o.angle) {
          const cx = o.x;
          const cy = o.y + o.size * 0.6;
          ctx.translate(cx, cy); ctx.rotate(o.angle); ctx.translate(-cx, -cy);
        }
        ctx.fillText(o.text, o.x, o.y + o.size * 0.08);
        break;
      }
      default: break;
    }
    ctx.restore();
  }
}

/**
 * 카드를 Canvas에 그립니다(글꼴 로딩을 기다린 뒤 실제 글꼴로 측정·줄바꿈).
 * @param {string} templateId @param {Record<string, any>} data
 * @param {{ size?: 'landscape'|'square', canvas?: HTMLCanvasElement, fonts?: Partial<typeof DEFAULT_FONTS> }} [opts]
 * @returns {Promise<{ canvas: HTMLCanvasElement, card: ReturnType<typeof buildCard> }>}
 */
export async function renderCard(templateId, data, { size = 'landscape', canvas, fonts = {} } = {}) {
  const cv = canvas ?? document.createElement('canvas');
  const ctx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  if (typeof document !== 'undefined' && document.fonts?.ready) await document.fonts.ready;
  const card = buildCard(templateId, data, { size, measure: createCanvasMeasure(ctx, fonts) });  // 별칭 키(dynastyTree 등)도 됨
  cv.width = card.size.w;
  cv.height = card.size.h;
  const images = await loadCardImages(card.ops);
  ctx.clearRect(0, 0, cv.width, cv.height);
  drawCardOps(ctx, card.ops, { images, fonts });
  return { canvas: cv, card };
}

/** @param {HTMLCanvasElement} canvas @returns {Promise<Blob>} */
export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 변환 실패(외부 이미지 CORS?)'))), 'image/png'));
}

/** PNG 다운로드. @param {HTMLCanvasElement} canvas @param {string} [fileName] */
export async function downloadCardPng(canvas, fileName = 'share_card.png') {
  const blob = await canvasToPngBlob(canvas);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return blob;
}

/**
 * 클립보드에 PNG 이미지 복사(트위터/X 작성창에 바로 붙여넣기). 지원하지 않는 브라우저면 { ok: false, reason }.
 * @param {HTMLCanvasElement} canvas
 */
export async function copyCardPngToClipboard(canvas) {
  const CI = /** @type {any} */ (globalThis).ClipboardItem;
  if (!navigator.clipboard?.write || !CI) return { ok: false, reason: '이 브라우저는 이미지 복사를 지원하지 않습니다. 다운로드를 써 주세요.' };
  try {
    // Safari는 Promise<Blob>을 받아야 사용자 제스처가 유지됩니다.
    await navigator.clipboard.write([new CI({ 'image/png': canvasToPngBlob(canvas) })]);
    return { ok: true, reason: '' };
  } catch (e) {
    return { ok: false, reason: `복사 실패: ${/** @type {Error} */ (e).message}` };
  }
}

export { suggestedFileName };
