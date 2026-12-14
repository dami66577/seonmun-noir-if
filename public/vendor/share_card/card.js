/**
 * 템플릿 + 데이터 → 그리기 목록. Node·브라우저 공용(Canvas 불필요).
 */
import { CARD_SIZES, createBuilder, textBounds } from './builder.js';
import { getTemplate, normalizeCardData, validateCardData } from './schema.js';
import { TEMPLATE_ALIASES } from './templates.js';
import { createApproxMeasure } from './textLayout.js';

/**
 * @param {string} templateId
 * @param {Record<string, any>} data
 * @param {{ size?: 'landscape'|'square' | { w: number, h: number }, measure?: import('./textLayout.js').Measure }} [opts]
 * @returns {{ templateId: string, size: { w: number, h: number }, ops: import('./builder.js').DrawOp[], data: Record<string, any>, errors: string[] }}
 */
export function buildCard(templateId, data, { size = 'landscape', measure = createApproxMeasure() } = {}) {
  const alias = TEMPLATE_ALIASES[templateId];
  if (alias) { data = alias.adapt(data ?? {}); templateId = alias.to; }
  const t = getTemplate(templateId);
  const sz = typeof size === 'string' ? CARD_SIZES[size] : size;
  if (!sz) throw new RangeError(`없는 카드 크기: ${size}`);
  const input = t.adapt ? t.adapt(data ?? {}) : data;
  const { errors } = validateCardData(templateId, input);
  const norm = normalizeCardData(templateId, input);
  const b = createBuilder(sz, measure);
  t.layout(norm, b);
  return { templateId, size: { w: sz.w, h: sz.h }, ops: b.ops, data: norm, errors };
}

/**
 * 데이터에 템플릿 키가 들어 있는 경우(`{ template: 'audition_debut', ... }`, 다른 엔진의 toShareCardData 결과) 바로 그립니다.
 * @param {Record<string, any> & { template: string }} data @param {Parameters<typeof buildCard>[2]} [opts]
 */
export function buildCardFromData(data, opts) {
  if (!data?.template) throw new RangeError('data.template(템플릿 키)이 없습니다.');
  return buildCard(data.template, data, opts);
}

/**
 * 레이아웃 점검: 캔버스 밖으로 나간 글자, maxWidth를 넘은 글자를 찾습니다(테스트·디버그용).
 * @param {ReturnType<typeof buildCard>} card
 * @returns {string[]}
 */
export function auditCardLayout(card) {
  const issues = [];
  const { w: W, h: H } = card.size;
  for (const op of card.ops) {
    if (op.op !== 'text') continue;
    if (op.w > op.maxWidth + 0.5) issues.push(`폭 초과: "${op.text}" ${op.w.toFixed(1)} > ${op.maxWidth.toFixed(1)}`);
    const r = textBounds(op);
    if (r && (r.x < -0.5 || r.y < -0.5 || r.x + r.w > W + 0.5 || r.y + r.h > H + 0.5)) issues.push(`캔버스 밖: "${op.text}" (${r.x.toFixed(0)},${r.y.toFixed(0)},${r.w.toFixed(0)}×${r.h.toFixed(0)})`);
  }
  return issues;
}

/** 다운로드 파일 이름 "자캐카드_관계도_1200x675.png". @param {string} templateId @param {{ w: number, h: number }} size @param {string} [hint] */
export function suggestedFileName(templateId, size, hint = '') {
  const name = getTemplate(templateId).name.split(/[ &/·]/)[0];
  const safe = `${hint || name}`.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  return `자캐카드_${safe}_${size.w}x${size.h}.png`;
}
