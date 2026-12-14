/**
 * 템플릿 필드 스키마 검증·정규화와, 데모 편집기용 "목록 ↔ 한 줄에 한 항목(| 구분)" 변환.
 */
import { CARD_TEMPLATE_BY_ID } from './templates.js';

/** @param {string} id */
export function getTemplate(id) {
  const t = CARD_TEMPLATE_BY_ID[id];
  if (!t) throw new RangeError(`없는 카드 템플릿: ${id}`);
  return t;
}

/**
 * @param {import('./templates.js').ItemField} f @param {any} v @param {string} path @param {string[]} errors
 */
function checkScalar(f, v, path, errors) {
  if (v === undefined || v === null || v === '') {
    if (f.required) errors.push(`${path}: 필수 항목입니다.`);
    return;
  }
  if (f.type === 'number') {
    const n = Number(v);
    if (!Number.isFinite(n)) errors.push(`${path}: 숫자가 아닙니다.`);
    else if ((f.min !== undefined && n < f.min) || (f.max !== undefined && n > f.max)) errors.push(`${path}: ${f.min ?? '-∞'}~${f.max ?? '∞'} 범위를 벗어났습니다.`);
  } else if (f.type === 'select') {
    if (!f.options?.includes(String(v))) errors.push(`${path}: ${f.options?.join('/')} 중 하나여야 합니다.`);
  } else if (f.type === 'image') {
    if (typeof v !== 'string' || !/^(data:image\/|https?:|blob:|\.{0,2}\/)/.test(v)) errors.push(`${path}: 이미지 주소(DataURL·URL)가 아닙니다.`);
  } else if (typeof v !== 'string' && typeof v !== 'number') errors.push(`${path}: 글자가 아닙니다.`);
  else if (f.max !== undefined && String(v).length > f.max) errors.push(`${path}: ${f.max}자를 넘었습니다(${String(v).length}자).`);
}

/**
 * 스키마 검사. 오류가 있어도 렌더는 되지만(넘치는 글자는 자름) 공유 전에 알려 주는 용도입니다.
 * @param {string} templateId @param {Record<string, any>} data
 * @returns {{ ok: boolean, errors: string[] }}
 */
export function validateCardData(templateId, data) {
  const t = getTemplate(templateId);
  /** @type {string[]} */
  const errors = [];
  for (const f of t.fields) {
    const v = data?.[f.key];
    if (f.type === 'list') {
      if (v === undefined || v === null) { if (f.required || f.min) errors.push(`${f.label}: 필수 목록입니다.`); continue; }
      if (!Array.isArray(v)) { errors.push(`${f.label}: 목록이 아닙니다.`); continue; }
      if (f.min && v.length < f.min) errors.push(`${f.label}: ${f.min}개 이상 필요합니다(${v.length}개).`);
      if (v.length > f.max) errors.push(`${f.label}: 최대 ${f.max}개입니다(${v.length}개).`);
      v.forEach((item, i) => { for (const sf of f.item) checkScalar(sf, item?.[sf.key], `${f.label} ${i + 1}번 ${sf.label}`, errors); });
    } else checkScalar(f, v, f.label, errors);
  }
  if (templateId === 'relationChart' && Array.isArray(data?.nodes) && Array.isArray(data?.edges)) {
    const ids = new Set(data.nodes.map((n) => n.id));
    data.edges.forEach((e, i) => { if (!ids.has(e.from) || !ids.has(e.to)) errors.push(`화살표 ${i + 1}번: 없는 인물 id(${e.from}→${e.to})`); });
  }
  return { ok: errors.length === 0, errors };
}

/** @param {import('./templates.js').ItemField} f @param {any} v */
function coerce(f, v) {
  if (v === undefined || v === null || v === '') return f.default ?? (f.type === 'number' ? 0 : f.type === 'image' ? null : '');
  if (f.type === 'number') {
    const n = Number(String(v).replace(/,/g, ''));
    if (!Number.isFinite(n)) return f.default ?? 0;
    return Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n));
  }
  if (f.type === 'image') return typeof v === 'string' ? v : null;
  if (f.type === 'select') return f.options?.includes(String(v)) ? String(v) : (f.default ?? f.options?.[0]);
  return String(v).slice(0, f.max ?? 10_000);
}

/**
 * 기본값을 채우고, 숫자는 범위로 자르고, 글자·목록은 최대 길이로 자릅니다(렌더 직전에 자동 호출).
 * @param {string} templateId @param {Record<string, any>} data
 * @returns {Record<string, any>}
 */
export function normalizeCardData(templateId, data = {}) {
  const t = getTemplate(templateId);
  /** @type {Record<string, any>} */
  const out = { ...data };
  for (const f of t.fields) {
    if (f.type === 'list') {
      const list = Array.isArray(data[f.key]) ? data[f.key] : (f.default ?? []);
      out[f.key] = list.slice(0, f.max).map((item) => {
        /** @type {Record<string, any>} */
        const o = { ...item };
        for (const sf of f.item) o[sf.key] = coerce(sf, item?.[sf.key]);
        return o;
      });
    } else out[f.key] = coerce(f, data[f.key]);
  }
  return out;
}

/**
 * 목록 → 편집기 텍스트(한 줄에 한 항목, 칸은 " | ").
 * @param {import('./templates.js').CardField & { type: 'list' }} field @param {any[]} list
 */
export function listToText(field, list = []) {
  const keys = field.item.filter((f) => f.type !== 'image').map((f) => f.key);
  return list.map((it) => {
    const cells = keys.map((k) => (it?.[k] === undefined || it?.[k] === null ? '' : Array.isArray(it[k]) ? it[k].join(',') : String(it[k])));
    while (cells.length && cells.at(-1) === '') cells.pop();
    return cells.join(' | ');
  }).join('\n');
}

/**
 * 편집기 텍스트 → 목록. 이전 목록의 이미지(초상화) 칸은 같은 순번 항목에서 이어받습니다.
 * @param {import('./templates.js').CardField & { type: 'list' }} field @param {string} text @param {any[]} [prev]
 */
export function textToList(field, text, prev = []) {
  const fields = field.item.filter((f) => f.type !== 'image');
  const images = field.item.filter((f) => f.type === 'image');
  return String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const cells = line.split('|').map((c) => c.trim());
    /** @type {Record<string, any>} */
    const o = {};
    fields.forEach((f, k) => {
      const c = cells[k];
      if (c === undefined || c === '') return;
      o[f.key] = f.type === 'number' ? Number(c.replace(/,/g, '')) : c;
    });
    for (const f of images) if (prev[i]?.[f.key]) o[f.key] = prev[i][f.key];
    return o;
  });
}
