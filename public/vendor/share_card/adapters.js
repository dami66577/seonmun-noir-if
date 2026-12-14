/**
 * 다른 보물창고 모듈 결과 → 카드 데이터. 모듈을 import하지 않고 데이터 모양만 맞춥니다(의존성 0).
 *
 * - `vault_web_oc_roster` theaterSummary() → 관계도·신문 호외·생존 기록지
 * - 순위 배열(오디션·투표 등) → 데뷔조 순위표
 */

/** oc_roster OC_COLORS와 같은 순서(색 번호 → hex). */
const OC_COLORS = ['#e85d75', '#f29e4c', '#f1c453', '#8bc34a', '#2bb3a3', '#3a9ad9', '#5b6ee1', '#9b5de5', '#d65db1', '#8d6e63', '#607d8b', '#3d3d3d'];
const THEATER_TYPE = { couple: 'couple', crush: 'crush', friend: 'favor', rival: 'rival', betrayal: 'betrayal' };
const STATUS_TAG = { missing: '실종', escaped: '탈출', movedOut: '이사', single: '', coupled: '', rescued: '', stayed: '', active: '' };

/**
 * @typedef {{
 *   scenarioName: string, days: number, unit: string, outcome: { title: string, text: string } | null,
 *   cast: { id: string, name: string, color: number | string, status: string }[],
 *   edges: { from: string, to: string, type: string, strength: number }[],
 *   highlights: { day: number, speakerName: string, text: string, context: string }[],
 *   villain?: { name: string } | null, mostLoved?: { name: string } | null,
 * }} TheaterSummaryLike
 */

const colorOf = (c) => (typeof c === 'number' ? OC_COLORS[c] ?? OC_COLORS[0] : c || OC_COLORS[0]);

/**
 * 극장 결과 → 관계도 카드.
 * @param {TheaterSummaryLike} summary
 * @param {{ portraits?: Record<string, string>, maxEdges?: number, title?: string }} [opts]
 */
export function theaterToRelationCard(summary, { portraits = {}, maxEdges = 24, title } = {}) {
  const edges = summary.edges.filter((e) => THEATER_TYPE[e.type]).slice(0, maxEdges);
  // 절반 이상이 같은 상태(호러 생존자 전원 '탈출' 등)면 표시하지 않고, 소수만 겪은 일(실종·단독 탈출·이사)만 붙입니다.
  const statusCount = summary.cast.reduce((m, c) => m.set(c.status, (m.get(c.status) ?? 0) + 1), new Map());
  const tagOf = (st) => ((statusCount.get(st) ?? 0) * 2 >= summary.cast.length ? '' : STATUS_TAG[st] ?? '');
  const labelled = new Set();
  return {
    title: title ?? `${summary.scenarioName} ${summary.days}${summary.unit} 관계도`,
    subtitle: summary.outcome?.text ?? '',
    nodes: summary.cast.slice(0, 16).map((c) => ({ id: c.id, name: c.name, color: colorOf(c.color), status: tagOf(c.status), portrait: portraits[c.id] ?? null })),
    edges: edges.map((e) => {
      const pair = [e.from, e.to].sort().join('|') + e.type;
      const label = (e.type === 'couple' || e.type === 'betrayal') && !labelled.has(pair) ? (e.type === 'couple' ? '커플' : '배신') : '';
      labelled.add(pair);
      return { from: e.from, to: e.to, type: THEATER_TYPE[e.type], label };
    }),
    footer: '#자캐극장',
  };
}

/**
 * 극장 결과 → 신문 1면 호외.
 * @param {TheaterSummaryLike} summary @param {{ paper?: string, portraits?: Record<string, string> }} [opts]
 */
export function theaterToNewspaperCard(summary, { paper = '자캐일보', portraits = {} } = {}) {
  const top = summary.highlights[0];
  const star = summary.cast.find((c) => c.name === top?.speakerName);
  const headline = top?.context || summary.outcome?.text || `${summary.scenarioName} 종료`;
  return {
    paper,
    edition: '號外',
    date: `${summary.scenarioName} ${summary.days}${summary.unit}`,
    issue: summary.outcome?.title ?? '',
    headline: headline.length > 44 ? `${headline.slice(0, 43)}…` : headline,
    subhead: summary.outcome?.text ?? '',
    body: summary.highlights.slice(1).map((h) => `[${h.day}${summary.unit}] ${h.context} ${h.speakerName}: "${h.text}"`).join(' ')
      + (summary.villain ? ` 이번 회차 최대 문제아는 ${summary.villain.name}.` : '')
      + (summary.mostLoved ? ` 가장 사랑받은 인물은 ${summary.mostLoved.name}.` : ''),
    quote: top?.text ?? '',
    quoteBy: top?.speakerName ?? '',
    photo: star ? portraits[star.id] ?? null : null,
    photoName: star?.name ?? '',
    photoCaption: star ? `화제의 중심, ${star.name}` : '',
    sidebar: [],
    footer: '#자캐극장',
  };
}

/**
 * 극장 결과(무인도·호러 등) → 아포칼립스 생존 기록지.
 * @param {TheaterSummaryLike} summary @param {{ location?: string }} [opts]
 */
export function theaterToSurvivalCard(summary, { location } = {}) {
  const map = { missing: 'missing', rescued: 'rescued', escaped: 'rescued', movedOut: 'missing' };
  return {
    title: `${summary.scenarioName} 기록지`,
    location: location ?? summary.scenarioName,
    days: summary.days,
    cause: summary.outcome?.title ?? '',
    survivors: summary.cast.map((c) => ({ name: c.name, status: map[c.status] ?? 'alive', note: '' })),
    log: summary.highlights.slice(0, 5).map((h) => ({ day: h.day, text: h.context.length > 50 ? `${h.context.slice(0, 49)}…` : h.context })).filter((l) => l.text),
    stamp: 'CLASSIFIED',
    footer: '#자캐극장',
  };
}

/**
 * 이름·득표 순위 배열 → 데뷔조 순위표. 순위가 없으면 배열 순서대로 매깁니다.
 * @param {{ name: string, votes?: number | string, rank?: number, change?: number, portrait?: string, color?: string }[]} list
 * @param {{ showName?: string, round?: string, debutCount?: number, groupName?: string }} [opts]
 */
export function rankingToAuditionCard(list, { showName = 'PRODUCE OC', round = '최종 순위 발표식', debutCount = 7, groupName = '' } = {}) {
  return {
    showName, round, debutCount, groupName,
    lineup: list.slice(0, 12).map((r, i) => ({
      rank: r.rank ?? i + 1, name: r.name,
      votes: typeof r.votes === 'number' ? r.votes.toLocaleString('en-US') : (r.votes ?? ''),
      change: r.change ?? 0, portrait: r.portrait ?? null, color: r.color ?? '',
    })),
    footer: '#자캐오디션',
  };
}
