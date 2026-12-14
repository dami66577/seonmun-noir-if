/** 위젯 공용 도우미: HTML 이스케이프, 범위 자르기, 부호 붙은 수. DOM 없이 동작합니다. */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** @param {unknown} s */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c])
/** @param {number} v @param {number} lo @param {number} hi */
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
/** @param {number} v @param {number} [digits] */
export const round = (v, digits = 2) => { const k = 10 ** digits; return Math.round(v * k) / k }
/** 부호 붙은 정수 문자열(+8, −5, ±0). 빼기는 타이포그래피 마이너스(U+2212). @param {number} v */
export const signed = (v) => { const n = Math.round(v); return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0' }
/** 게임 분(0~1439+) → "07:30". @param {number} minute */
export const clockText = (minute) => {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
/** 속성 문자열 만들기. 값이 null/undefined/false면 뺍니다. @param {Record<string, unknown>} attrs */
export const attrs = (attrs) => Object.entries(attrs)
  .filter(([, v]) => v !== null && v !== undefined && v !== false)
  .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${esc(v)}"`)).join('')

/**
 * 아주 작은 이벤트 허브(위젯 → 게임 콜백).
 * @returns {{on: (type: string, fn: Function) => () => void, emit: (type: string, payload?: unknown) => void}}
 */
export function createEmitter() {
  const map = new Map()
  return {
    on(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); return () => map.get(type)?.delete(fn) },
    emit(type, payload) { for (const fn of map.get(type) ?? []) fn(payload) },
  }
}

/** 브라우저 요소인지(Node 테스트에선 mount 함수를 부르지 않음). @param {any} el */
export function assertElement(el, who) {
  if (!el || typeof el.addEventListener !== 'function') throw new TypeError(`${who}: DOM 요소가 필요합니다`)
}
