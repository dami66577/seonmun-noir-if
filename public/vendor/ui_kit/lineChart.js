/**
 * SVG 꺾은선·영역 차트(시세, 매출, 인구, 식량 비축량). 여러 계열, 보기 좋은 눈금, 마우스 위치에서 가장 가까운 점 툴팁.
 * 계산은 모두 `lineChartModel`에 있어 Node에서 검사합니다.
 */
import { assertElement, attrs, createEmitter, esc, round } from './kitUtil.js'

export const CHART_COLORS = Object.freeze(['#315d50', '#bd4838', '#8a6a2f', '#4c6a8c', '#7a5a8e', '#5f7f3a'])

/** 사람이 읽기 좋은 눈금(1·2·5 × 10^n). @param {number} min @param {number} max @param {number} [count] */
export function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) throw new RangeError('ticks need finite bounds')
  if (max < min) [min, max] = [max, min]
  if (max === min) { max = min + 1; min -= min === 0 ? 0 : 1 }
  const raw = (max - min) / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? 10 * mag
  const lo = Math.floor(min / step) * step
  const hi = Math.ceil(max / step) * step
  const ticks = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(round(v, 6))
  return { min: lo, max: hi, step, ticks }
}

/** 큰 수를 짧게(1.2만, 3,400). @param {number} v */
export function shortNumber(v) {
  const a = Math.abs(v)
  if (a >= 1e8) return `${round(v / 1e8, 1)}억`
  if (a >= 1e4) return `${round(v / 1e4, 1)}만`
  return Number.isInteger(v) ? v.toLocaleString('ko-KR') : String(round(v, 1))
}

/**
 * @param {{series: {id: string, label: string, color?: string, values: (number | null)[], area?: boolean, hidden?: boolean}[],
 *   xLabels?: string[], width?: number, height?: number, pad?: {l: number, r: number, t: number, b: number},
 *   yMin?: number, yMax?: number, ticks?: number, unit?: string}} options
 */
export function lineChartModel({ series, xLabels = [], width = 480, height = 220, pad = { l: 44, r: 14, t: 14, b: 28 }, yMin, yMax, ticks = 4, unit = '' }) {
  if (!Array.isArray(series) || !series.length) throw new TypeError('series must be a non-empty array')
  const n = Math.max(...series.map((s) => s.values.length))
  const shown = series.filter((s) => !s.hidden)
  const vals = shown.flatMap((s) => s.values.filter((v) => Number.isFinite(v)))
  const lo = yMin ?? (vals.length ? Math.min(0, ...vals) : 0)
  const hi = yMax ?? (vals.length ? Math.max(...vals) : 1)
  const scale = niceTicks(lo, hi, ticks)
  const iw = width - pad.l - pad.r, ih = height - pad.t - pad.b
  const px = (i) => round(pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw))
  const py = (v) => round(pad.t + ih - ((v - scale.min) / (scale.max - scale.min)) * ih)
  const lines = series.map((s, k) => {
    const color = s.color ?? CHART_COLORS[k % CHART_COLORS.length]
    const points = s.values.map((v, i) => (Number.isFinite(v) ? { i, value: v, x: px(i), y: py(v) } : null))
    let d = ''
    let pen = false
    for (const p of points) {
      if (!p) { pen = false; continue }
      d += `${pen ? 'L' : 'M'}${p.x} ${p.y}`
      pen = true
    }
    const real = points.filter(Boolean)
    const areaD = s.area && real.length > 1 ? `${d}L${real.at(-1).x} ${py(scale.min)}L${real[0].x} ${py(scale.min)}Z` : ''
    return { id: s.id, label: s.label, color, hidden: Boolean(s.hidden), d, areaD, points, last: real.at(-1) ?? null }
  })
  const yTicks = scale.ticks.map((v) => ({ value: v, y: py(v), label: shortNumber(v) + unit }))
  const every = Math.max(1, Math.ceil(n / 8))
  const xTicks = Array.from({ length: n }, (_, i) => i).filter((i) => i % every === 0 || i === n - 1).map((i) => ({ i, x: px(i), label: xLabels[i] ?? String(i + 1) }))
  return { width, height, pad, n, scale, lines, yTicks, xTicks, unit, xLabels }
}

/** 화면 x(차트 좌표) → 가장 가까운 칸 번호. @param {ReturnType<typeof lineChartModel>} m @param {number} x */
export function nearestIndex(m, x) {
  if (m.n <= 1) return 0
  const iw = m.width - m.pad.l - m.pad.r
  return Math.max(0, Math.min(m.n - 1, Math.round(((x - m.pad.l) / iw) * (m.n - 1))))
}

/** 칸 번호의 툴팁 내용. @param {ReturnType<typeof lineChartModel>} m @param {number} i */
export function tooltipAt(m, i) {
  return {
    index: i, label: m.xLabels[i] ?? `${i + 1}`,
    rows: m.lines.filter((l) => !l.hidden && l.points[i]).map((l) => ({ id: l.id, label: l.label, color: l.color, value: l.points[i].value, text: shortNumber(round(l.points[i].value, 1)) + m.unit, x: l.points[i].x, y: l.points[i].y })),
  }
}

/** @param {ReturnType<typeof lineChartModel>} m @param {{hover?: number | null, title?: string}} [opts] */
export function renderLineChartSvg(m, { hover = null, title = '추이' } = {}) {
  const grid = m.yTicks.map((t) => `<line class="su-chart-grid" x1="${m.pad.l}" x2="${m.width - m.pad.r}" y1="${t.y}" y2="${t.y}"/><text class="su-chart-ylabel" x="${m.pad.l - 6}" y="${t.y}">${esc(t.label)}</text>`).join('')
  const xl = m.xTicks.map((t) => `<text class="su-chart-xlabel" x="${t.x}" y="${m.height - m.pad.b + 16}">${esc(t.label)}</text>`).join('')
  const lines = m.lines.filter((l) => !l.hidden).map((l) => `${l.areaD ? `<path class="su-chart-area" d="${l.areaD}" fill="${esc(l.color)}"/>` : ''}<path class="su-chart-line" d="${l.d}" stroke="${esc(l.color)}"/>${l.last ? `<circle class="su-chart-end" cx="${l.last.x}" cy="${l.last.y}" r="3.2" fill="${esc(l.color)}"/>` : ''}`).join('')
  let hov = ''
  if (hover != null && hover >= 0 && hover < m.n) {
    const tip = tooltipAt(m, hover)
    const x = m.lines[0].points[hover]?.x ?? m.xTicks[0]?.x ?? m.pad.l
    hov = `<line class="su-chart-cursor" x1="${x}" x2="${x}" y1="${m.pad.t}" y2="${m.height - m.pad.b}"/>${tip.rows.map((r) => `<circle class="su-chart-dot" cx="${r.x}" cy="${r.y}" r="4.5" stroke="${esc(r.color)}"/>`).join('')}`
  }
  return `<svg class="su-chart-svg" viewBox="0 0 ${m.width} ${m.height}" role="img" aria-label="${esc(title)}">${grid}${xl}${lines}${hov}<rect class="su-chart-hit" x="${m.pad.l}" y="${m.pad.t}" width="${m.width - m.pad.l - m.pad.r}" height="${m.height - m.pad.t - m.pad.b}"/></svg>`
}

/** 범례 HTML. @param {ReturnType<typeof lineChartModel>} m */
export const renderLegendHtml = (m) => `<ul class="su-legend">${m.lines.map((l) => `<li><button type="button"${attrs({ 'data-series': l.id, 'aria-pressed': String(!l.hidden), class: l.hidden ? 'is-off' : null })}><i style="background:${esc(l.color)}"></i>${esc(l.label)}</button></li>`).join('')}</ul>`

/**
 * @param {HTMLElement} el
 * @param {Parameters<typeof lineChartModel>[0] & {title?: string}} options
 */
export function mountLineChart(el, options) {
  assertElement(el, 'mountLineChart')
  const bus = createEmitter()
  let opts = { ...options }
  let model
  let hover = null
  const render = () => {
    model = lineChartModel(opts)
    el.classList.add('su-chart')
    let tipHtml = ''
    if (hover != null) {
      const tip = tooltipAt(model, hover)
      const left = (tip.rows[0]?.x ?? model.pad.l) / model.width * 100
      tipHtml = `<div class="su-chart-tip su-paper" style="left:${left}%"><b>${esc(tip.label)}</b>${tip.rows.map((r) => `<span><i style="background:${esc(r.color)}"></i>${esc(r.label)} <b>${esc(r.text)}</b></span>`).join('')}</div>`
    }
    el.innerHTML = `<div class="su-chart-frame">${renderLineChartSvg(model, { hover, title: opts.title })}${tipHtml}</div>${renderLegendHtml(model)}`
  }
  el.addEventListener('pointermove', (e) => {
    const svg = el.querySelector('svg')
    if (!svg || !e.target.closest?.('svg')) return
    const r = svg.getBoundingClientRect()
    const i = nearestIndex(model, ((e.clientX - r.left) / r.width) * model.width)
    if (i !== hover) { hover = i; render(); bus.emit('hover', tooltipAt(model, i)) }
  })
  el.addEventListener('pointerleave', () => { if (hover != null) { hover = null; render() } })
  el.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-series]')
    if (!b) return
    opts.series = opts.series.map((s) => (s.id === b.dataset.series ? { ...s, hidden: !s.hidden } : s))
    render()
  })
  render()
  return {
    update(next) { opts = { ...opts, ...next }; if (hover != null && hover >= Math.max(...opts.series.map((s) => s.values.length))) hover = null; render() },
    /** 계열마다 값 하나씩 뒤에 붙이기(최대 길이를 넘으면 앞을 버림). */
    push(values, label, max = 60) {
      opts.series = opts.series.map((s) => ({ ...s, values: [...s.values, values[s.id] ?? null].slice(-max) }))
      opts.xLabels = [...(opts.xLabels ?? []), label ?? ''].slice(-max)
      render()
    },
    get model() { return model },
    on: bus.on,
    destroy() { el.innerHTML = ''; el.classList.remove('su-chart') },
  }
}
