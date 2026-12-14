/**
 * 공유 카드 템플릿 8종. 각 템플릿 = 필드 스키마(편집 UI·검증용) + 예시 데이터 + 레이아웃 함수(빌더에 그리기 목록 작성).
 * 레이아웃은 가로(1200×675)·정방형(1080×1080) 둘 다 지원합니다. 예시 문구·이름은 전부 이 모듈용 오리지널입니다.
 */
import { wrapText } from './textLayout.js';

/**
 * @typedef {'text'|'longtext'|'number'|'image'|'select'|'list'} FieldType
 * @typedef {{ key: string, type: Exclude<FieldType, 'list'>, label: string, required?: boolean, max?: number, min?: number, options?: string[], default?: any }} ItemField
 * @typedef {ItemField | { key: string, type: 'list', label: string, required?: boolean, max: number, min?: number, item: ItemField[], default?: any[] }} CardField
 * @typedef {{
 *   id: string, name: string, description: string, fields: CardField[], adapt?: (data: Record<string, any>) => Record<string, any>,
 *   sample: () => Record<string, any>,
 *   layout: (data: Record<string, any>, b: import('./builder.js').CardBuilder) => void,
 * }} CardTemplate
 */

const FOOTER_FIELD = /** @type {CardField} */ ({ key: 'footer', type: 'text', label: '해시태그/출처 한 줄', max: 40, default: '#자캐극장' });

/** 관계도 화살표 색(호감·짝사랑·커플·라이벌·배신·가족). */
export const RELATION_COLORS = Object.freeze({
  favor: '#2fbf71', crush: '#ff5c8a', couple: '#e5383b', rival: '#f08c00', betrayal: '#7b2cbf', family: '#4361ee', neutral: '#9aa0a6',
});
export const RELATION_TYPE_LABELS = Object.freeze({
  favor: '호감', crush: '짝사랑', couple: '커플', rival: '라이벌', betrayal: '배신', family: '가족', neutral: '데면데면',
});

const STATUS_STYLE = Object.freeze({
  alive: { label: '생존', color: '#7bd389' },
  dead: { label: '사망', color: '#e5383b' },
  missing: { label: '실종', color: '#f2c14e' },
  infected: { label: '감염', color: '#b5179e' },
  rescued: { label: '생환', color: '#4cc9f0' },
});

/** @param {import('./builder.js').CardBuilder} b @param {string} text @param {string} color @param {number} [inset] */
function footer(b, text, color, inset = 0) {
  if (!text) return;
  const m = b.W * 0.045 + inset;
  b.text(text, b.W - m, b.H - m * 0.55 - 20, { size: 18, color, align: 'right', maxWidth: b.W * 0.5, weight: 600 });
}

/**
 * 긴 본문을 여러 단으로 흘립니다(신문 칼럼).
 * @param {import('./builder.js').CardBuilder} b @param {string} text @param {number} x @param {number} y @param {number} w @param {number} h @param {number} cols
 * @param {import('./builder.js').TextStyle & { lineHeight?: number }} st
 */
function columns(b, text, x, y, w, h, cols, st) {
  const gap = 24;
  const colW = (w - gap * (cols - 1)) / cols;
  const lh = st.size * (st.lineHeight ?? 1.5);
  const perCol = Math.max(1, Math.floor(h / lh));
  const { lines } = wrapText(text, colW, { measure: b.measure, size: st.size, weight: st.weight, font: st.font, maxLines: perCol * cols });
  for (let c = 0; c < cols; c += 1) {
    const part = lines.slice(c * perCol, (c + 1) * perCol);
    part.forEach((ln, i) => {
      if (ln) b.text(ln, x + c * (colW + gap), y + i * lh, { ...st, maxWidth: colW });
    });
    if (c > 0 && part.length) b.line(x + c * (colW + gap) - gap / 2, y, x + c * (colW + gap) - gap / 2, y + Math.min(h, part.length * lh), '#00000055', 1);
  }
}

/** 마름모 장식. @param {import('./builder.js').CardBuilder} b */
function diamond(b, cx, cy, r, fill) {
  b.path([[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]], { fill });
}

/** ▲▼ 순위 변동. @param {import('./builder.js').CardBuilder} b */
function changeMark(b, x, y, change) {
  if (!change) { b.text('-', x, y, { size: 18, color: '#cfc3e8', maxWidth: 40 }); return; }
  const up = change > 0;
  const s = 8;
  b.path(up ? [[x, y + 15], [x + s * 2, y + 15], [x + s, y + 3]] : [[x, y + 5], [x + s * 2, y + 5], [x + s, y + 17]], { fill: up ? '#ff4d6d' : '#4cc9f0' });
  b.text(String(Math.abs(change)), x + s * 2 + 4, y, { size: 18, color: up ? '#ff8fa3' : '#90e0ef', maxWidth: 40, weight: 700 });
}

/** @type {CardTemplate} */
const newspaper = {
  id: 'newspaper',
  name: '신문 1면 호외',
  description: '선문 야사·마을 대사건을 신문 1면 호외로. 헤드라인·본문 다단·인용·사진·사이드 기사.',
  fields: [
    { key: 'paper', type: 'text', label: '신문 이름', max: 12, default: '선문일보' },
    { key: 'edition', type: 'text', label: '호외 도장', max: 4, default: '號外' },
    { key: 'date', type: 'text', label: '날짜', max: 30, default: '' },
    { key: 'issue', type: 'text', label: '판 번호', max: 20, default: '' },
    { key: 'headline', type: 'text', label: '헤드라인', required: true, max: 44 },
    { key: 'subhead', type: 'text', label: '부제', max: 70, default: '' },
    { key: 'body', type: 'longtext', label: '본문', max: 600, default: '' },
    { key: 'quote', type: 'text', label: '인용 대사', max: 60, default: '' },
    { key: 'quoteBy', type: 'text', label: '인용 화자', max: 12, default: '' },
    { key: 'photo', type: 'image', label: '사진(초상화)', default: null },
    { key: 'photoName', type: 'text', label: '사진 속 인물', max: 12, default: '' },
    { key: 'photoCaption', type: 'text', label: '사진 설명', max: 40, default: '' },
    { key: 'sidebar', type: 'list', label: '단신', max: 3, item: [{ key: 'title', type: 'text', label: '제목', max: 20, required: true }, { key: 'text', type: 'text', label: '내용', max: 60 }], default: [] },
    FOOTER_FIELD,
  ],
  sample: () => ({
    paper: '선문일보', edition: '號外', date: '천원력 312년 상강(霜降) 사흘째', issue: '제1024호',
    headline: '외문 장독대 술독 열두 개 증발, 범인은 영수 목장 막내?',
    subhead: '"새벽에 꼬리 달린 그림자를 봤다"는 증언 잇따라… 장로회 긴급 소집',
    body: '어젯밤 외문 장독대에서 3년 묵은 영초주 술독 열두 개가 한꺼번에 사라지는 초유의 사태가 벌어졌다. 장독대 당번 한서율 기명제자는 "자정까지는 분명 뚜껑이 닫혀 있었다"고 밝혔다. 현장에는 작은 발자국과 함께 반쯤 핥아 먹은 누룩 덩어리가 남아 있었으며, 영수 목장 쪽으로 이어진 흔적이 발견됐다. 목장 담당 강태오 외문제자는 "우리 애들은 술 안 마신다"며 강하게 반발했다. 장로회는 오늘 오시(午時)에 전 문도를 본전에 모아 진상을 밝히겠다고 발표했다.',
    quote: '우리 애들은 술 안 마신다니까!', quoteBy: '강태오',
    photo: null, photoName: '강태오', photoCaption: '영수 목장 앞에서 결백을 주장하는 강태오 외문제자',
    sidebar: [{ title: '후산 영맥 이상 기운', text: '밤마다 푸른 빛… 장로 "길조"' }, { title: '산문 좌판 대박', text: '떠돌이 상단 하루 매상 은자 300냥' }],
    footer: '#선문야사 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const ink = '#1b1b1b';
    b.rect(0, 0, W, H, { fill: '#f2ead3' });
    b.gradient(0, 0, W, H, [[0, '#00000000'], [1, '#7a5c2e22']], 'radial');
    let y = m * 0.7;
    const mh = square ? 86 : 62;
    b.rect(m, y + 2, 104, mh, { fill: '#b3261e', radius: 6 });
    b.text(d.edition, m + 52, y + 2 + mh * 0.18, { size: mh * 0.55, weight: 900, color: '#fff', align: 'center', font: 'serif', maxWidth: 94, shrink: true });
    b.text(d.paper, W / 2, y, { size: mh, weight: 900, font: 'serif', color: ink, align: 'center', maxWidth: W - 2 * m - 260, shrink: true });
    y += mh * 1.3;
    b.line(m, y, W - m, y, ink, 3);
    b.line(m, y + 6, W - m, y + 6, ink, 1);
    b.text(d.date, m, y + 14, { size: 18, color: '#333', maxWidth: W / 2 - m });
    b.text(d.issue, W - m, y + 14, { size: 18, color: '#333', align: 'right', maxWidth: W / 2 - m });
    y += 44;
    b.line(m, y, W - m, y, ink, 1);
    y += 14;
    const head = b.para(d.headline, m, y, W - 2 * m, { size: square ? 88 : 64, weight: 900, font: 'serif', color: '#111', lineHeight: 1.12, fit: { minSize: 36, maxLines: 2 } });
    y = head.bottom + 2;
    if (d.subhead) y = b.para(d.subhead, m, y, W - 2 * m, { size: square ? 28 : 23, weight: 700, font: 'serif', color: '#3a3a3a', maxLines: 2, lineHeight: 1.3 }).bottom + 6;
    b.line(m, y, W - m, y, ink, 2);
    y += 16;
    const bottom = H - m - 26;
    const photoW = square ? (W - 2 * m) * 0.42 : 300;
    const textX = m;
    const textW = W - 2 * m - photoW - 28;
    const photoX = W - m - photoW;
    // 사진
    const photoH = square ? photoW * 0.95 : Math.min(200, (bottom - y) * 0.68);
    b.rect(photoX, y, photoW, photoH, { fill: '#d9cfb4', stroke: ink, lineWidth: 2 });
    b.avatar(photoX + photoW / 2, y + photoH / 2, Math.min(photoW, photoH) * 0.38, { src: d.photo, name: d.photoName || d.quoteBy || '?', color: '#8d7b5a', ring: '#f2ead3', ringWidth: 4 });
    let py = y + photoH + 8;
    if (d.photoCaption) py = b.para(`▲ ${d.photoCaption}`, photoX, py, photoW, { size: 16, color: '#444', maxLines: 2, lineHeight: 1.35 }).bottom + 6;
    // 단신
    for (const item of d.sidebar ?? []) {
      if (py + 60 > bottom) break;
      b.line(photoX, py, photoX + photoW, py, ink, 1);
      b.text(`■ ${item.title}`, photoX, py + 8, { size: 19, weight: 800, color: ink, maxWidth: photoW, font: 'serif' });
      if (item.text) b.text(item.text, photoX, py + 34, { size: 16, color: '#444', maxWidth: photoW });
      py += 62;
    }
    // 인용
    let quoteH = 0;
    if (d.quote) {
      quoteH = square ? 96 : 76;
      const qy = bottom - quoteH;
      b.rect(textX, qy, 6, quoteH - 8, { fill: '#b3261e' });
      b.para(`“${d.quote}”`, textX + 22, qy + 4, textW - 22, { size: square ? 30 : 26, weight: 800, font: 'serif', color: '#111', maxLines: 1, fit: { minSize: 18, maxLines: 1 } });
      if (d.quoteBy) b.text(`— ${d.quoteBy}`, textX + textW, qy + (square ? 52 : 44), { size: 18, color: '#555', align: 'right', maxWidth: textW });
    }
    columns(b, d.body, textX, y, textW, bottom - y - quoteH - 12, square ? 2 : 2, { size: square ? 21 : 18, color: '#222', font: 'serif', lineHeight: 1.55 });
    footer(b, d.footer, '#6b5b3e');
  },
};

/** @type {CardTemplate} */
const deathmatch = {
  id: 'deathmatch',
  name: '데스매치 우승 증명서 & 킬로그',
  description: '배틀로얄·데스게임 최후의 1인 증명서와 킬로그 요약.',
  fields: [
    { key: 'eventName', type: 'text', label: '대회 이름', max: 24, default: '제1회 자캐 배틀로얄' },
    { key: 'winner', type: 'text', label: '우승자', required: true, max: 12 },
    { key: 'winnerTitle', type: 'text', label: '칭호', max: 16, default: '최후의 1인' },
    { key: 'portrait', type: 'image', label: '우승자 초상화', default: null },
    { key: 'color', type: 'text', label: '우승자 색(#hex)', max: 9, default: '#e85d75' },
    { key: 'stats', type: 'list', label: '기록', max: 4, item: [{ key: 'label', type: 'text', label: '항목', max: 8, required: true }, { key: 'value', type: 'text', label: '값', max: 8, required: true }], default: [] },
    { key: 'killLog', type: 'list', label: '킬로그', max: 8, item: [{ key: 'killer', type: 'text', label: '처치자', max: 12, required: true }, { key: 'victim', type: 'text', label: '탈락자', max: 12, required: true }, { key: 'method', type: 'text', label: '방법', max: 16 }], default: [] },
    { key: 'participants', type: 'number', label: '참가자 수', min: 2, max: 999, default: 0 },
    { key: 'date', type: 'text', label: '날짜', max: 20, default: '' },
    FOOTER_FIELD,
  ],
  sample: () => ({
    eventName: '제3회 무인도 자캐 배틀로얄', winner: '도유진', winnerTitle: '말없이 끝까지', portrait: null, color: '#3a9ad9',
    stats: [{ label: '처치', value: '5킬' }, { label: '생존', value: '7일' }, { label: '배신', value: '0회' }, { label: '최장 은신', value: '19시간' }],
    killLog: [
      { killer: '도유진', victim: '서진혁', method: '함정 역이용' }, { killer: '강태오', victim: '윤하람', method: '정면 돌파' },
      { killer: '도유진', victim: '강태오', method: '최종 결투' }, { killer: '마루', victim: '오다온', method: '코코넛 투척' },
      { killer: '도유진', victim: '마루', method: '매복' }, { killer: '백연', victim: '한서율', method: '독버섯 수프' },
      { killer: '도유진', victim: '백연', method: '절벽 추격' },
    ],
    participants: 8, date: '2026.12.10', footer: '#자캐배틀로얄 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const gold = '#e8c766';
    b.gradient(0, 0, W, H, [[0, '#1d0a0e'], [1, '#3a0f17']]);
    b.rect(18, 18, W - 36, H - 36, { stroke: gold, lineWidth: 3 });
    b.rect(28, 28, W - 56, H - 56, { stroke: `${gold}88`, lineWidth: 1 });
    const leftW = square ? W - 2 * m : W * 0.5;
    let y = m + 12;
    b.text('CERTIFICATE OF VICTORY', m, y, { size: 18, color: gold, weight: 700, letterSpacing: 4, maxWidth: leftW });
    y += 30;
    b.text('우승 증명서', m, y, { size: square ? 60 : 46, weight: 900, color: '#fff', font: 'serif', maxWidth: leftW });
    y += square ? 76 : 60;
    b.text(d.eventName, m, y, { size: 22, color: '#f3d9dc', maxWidth: leftW, shrink: true, minSize: 14 });
    y += 46;
    const r = square ? 100 : 78;
    b.avatar(m + r, y + r, r, { src: d.portrait, name: d.winner, color: d.color, ring: gold, ringWidth: 6 });
    const nx = m + r * 2 + 28;
    b.text(d.winnerTitle, nx, y + r * 0.35, { size: 22, color: gold, weight: 700, maxWidth: leftW - (nx - m) });
    b.text(d.winner, nx, y + r * 0.35 + 30, { size: square ? 76 : 60, weight: 900, color: gold, font: 'serif', maxWidth: leftW - (nx - m), shrink: true, minSize: 30 });
    y += r * 2 + 26;
    const stats = (d.stats ?? []).slice(0, 4);
    const chipW = (leftW - 12 * (Math.max(1, stats.length) - 1)) / Math.max(1, stats.length);
    stats.forEach((s, i) => {
      const x = m + i * (chipW + 12);
      b.rect(x, y, chipW, 70, { fill: '#ffffff12', stroke: `${gold}66`, lineWidth: 1, radius: 10 });
      b.text(s.value, x + chipW / 2, y + 8, { size: 28, weight: 900, color: '#fff', align: 'center', maxWidth: chipW - 12, shrink: true, minSize: 14 });
      b.text(s.label, x + chipW / 2, y + 44, { size: 15, color: '#e9b8bf', align: 'center', maxWidth: chipW - 12 });
    });
    if (stats.length) y += 86;
    const meta = [d.participants ? `참가 ${d.participants}명` : '', d.date].filter(Boolean).join(' · ');
    if (meta && !square) b.text(meta, m, H - m - 22, { size: 17, color: '#d7aab1', maxWidth: leftW });
    // 킬로그
    const lx = square ? m : W * 0.56;
    const lw = square ? W - 2 * m : W - m - lx;
    let ly = square ? y + 8 : m + 12;
    b.text('KILL LOG', lx, ly, { size: 20, weight: 900, color: '#ff6b6b', letterSpacing: 3, maxWidth: lw });
    if (meta && square) b.text(meta, lx + lw, ly + 2, { size: 17, color: '#d7aab1', align: 'right', maxWidth: lw / 2 });
    ly += 36;
    const log = (d.killLog ?? []).slice(0, 8);
    const rowH = Math.min(square ? 52 : 60, (H - m - 40 - ly) / Math.max(1, log.length));
    log.forEach((k, i) => {
      const yy = ly + i * rowH;
      b.rect(lx, yy, lw, rowH - 8, { fill: i % 2 ? '#ffffff08' : '#ffffff12', radius: 6 });
      const ty = yy + (rowH - 8) / 2 - 12;
      b.text(String(i + 1).padStart(2, '0'), lx + 12, ty, { size: 18, color: '#ff6b6b', weight: 800, maxWidth: 30, font: 'mono' });
      const nameW = lw * 0.3;
      b.text(k.killer, lx + 50, ty, { size: 21, weight: 800, color: k.killer === d.winner ? gold : '#fff', maxWidth: nameW, shrink: true, minSize: 14 });
      const ax = lx + 50 + nameW + 6;
      b.path([[ax, ty + 4], [ax + 18, ty + 12], [ax, ty + 20]], { fill: '#ff6b6b' });
      const vt = b.text(k.victim, ax + 28, ty, { size: 21, color: '#b9a3a6', maxWidth: nameW, shrink: true, minSize: 14 });
      b.line(ax + 28, ty + 13, ax + 28 + vt.w, ty + 13, '#ff6b6b', 2);
      if (k.method) b.text(k.method, lx + lw - 12, ty + 3, { size: 16, color: '#e9b8bf', align: 'right', maxWidth: lw - (ax + 28 + nameW - lx) - 16 });
    });
    footer(b, d.footer, '#d7aab1', 10);
  },
};

/** @type {CardTemplate} */
const relationChart = {
  id: 'relationChart',
  name: '자캐 관계도 화살표 차트',
  description: '원형 배치 + 호감/짝사랑/커플/라이벌/배신 색 화살표. 쌍방이면 휘어서 겹치지 않게 그립니다.',
  fields: [
    { key: 'title', type: 'text', label: '제목', required: true, max: 24 },
    { key: 'subtitle', type: 'text', label: '부제', max: 40, default: '' },
    { key: 'nodes', type: 'list', label: '인물(id | 이름 | 색 | 상태)', min: 2, max: 16, item: [{ key: 'id', type: 'text', label: 'id', max: 16, required: true }, { key: 'name', type: 'text', label: '이름', max: 12, required: true }, { key: 'color', type: 'text', label: '색', max: 9 }, { key: 'status', type: 'text', label: '상태', max: 6 }, { key: 'portrait', type: 'image', label: '초상화' }] },
    { key: 'edges', type: 'list', label: '화살표(from | to | 종류 | 라벨)', max: 48, item: [{ key: 'from', type: 'text', label: '보내는 쪽 id', max: 16, required: true }, { key: 'to', type: 'text', label: '받는 쪽 id', max: 16, required: true }, { key: 'type', type: 'select', label: '종류', options: Object.keys(RELATION_COLORS), required: true }, { key: 'label', type: 'text', label: '라벨', max: 10 }], default: [] },
    FOOTER_FIELD,
  ],
  sample: () => ({
    title: '무인도 표류 7일차 관계도', subtitle: '구조선이 오기 전까지 무슨 일이 있었나',
    nodes: [
      { id: 'a', name: '한서율', color: '#e85d75' }, { id: 'b', name: '강태오', color: '#f29e4c' }, { id: 'c', name: '백연', color: '#5b6ee1' },
      { id: 'd', name: '윤하람', color: '#d65db1' }, { id: 'e', name: '도유진', color: '#2bb3a3' }, { id: 'f', name: '오다온', color: '#f1c453' },
      { id: 'g', name: '서진혁', color: '#607d8b', status: '탈출' }, { id: 'h', name: '마루', color: '#8bc34a' },
    ],
    edges: [
      { from: 'a', to: 'd', type: 'couple', label: '커플' }, { from: 'd', to: 'a', type: 'couple' },
      { from: 'b', to: 'e', type: 'favor', label: '구해 줌' }, { from: 'f', to: 'b', type: 'crush', label: '짝사랑' },
      { from: 'g', to: 'c', type: 'betrayal', label: '뗏목 탈출' }, { from: 'c', to: 'g', type: 'rival' },
      { from: 'h', to: 'f', type: 'rival', label: '푸딩 전쟁' }, { from: 'e', to: 'b', type: 'favor' }, { from: 'c', to: 'a', type: 'favor' },
    ],
    footer: '#자캐관계도 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    b.gradient(0, 0, W, H, [[0, '#fff8f1'], [1, '#f3e9ff']]);
    b.text(d.title, m, m * 0.8, { size: square ? 50 : 40, weight: 900, color: '#2b2140', maxWidth: square ? W - 2 * m : W * 0.66, shrink: true, minSize: 24 });
    if (d.subtitle) b.text(d.subtitle, m, m * 0.8 + (square ? 64 : 52), { size: 20, color: '#6c5f80', maxWidth: square ? W - 2 * m : W * 0.66 });
    const top = m * 0.8 + (square ? 110 : 92);
    const legendTypes = [...new Set((d.edges ?? []).map((e) => e.type))].filter((t) => RELATION_COLORS[t]);
    const area = square
      ? { x: m, y: top, w: W - 2 * m, h: H - top - m - 90 }
      : { x: m, y: top - 10, w: W * 0.74 - m, h: H - top - m + 10 };
    const nodes = d.nodes ?? [];
    const n = Math.max(1, nodes.length);
    const cx = area.x + area.w / 2;
    const cy = area.y + area.h / 2;
    const outer = (area.w + area.h) / 4;
    const nodeR = Math.max(20, Math.min(52, (2 * Math.PI * outer) / n * 0.2));
    // 가로로 넓은 영역이면 타원으로 펼쳐 화살표·라벨이 가운데에 몰리지 않게 합니다(이름표 자리만큼 아래 여백).
    const Rx = area.w / 2 - nodeR - 34;
    const Ry = area.h / 2 - nodeR - 26;
    /** @type {Record<string, { x: number, y: number }>} */
    const pos = {};
    nodes.forEach((nd, i) => {
      const ang = -Math.PI / 2 + (i / n) * Math.PI * 2;
      pos[nd.id] = { x: cx + Math.cos(ang) * Rx, y: cy - 8 + Math.sin(ang) * Ry };
    });
    const edges = (d.edges ?? []).filter((e) => pos[e.from] && pos[e.to] && e.from !== e.to);
    const has = new Set(edges.map((e) => `${e.from}>${e.to}`));
    const labels = [];
    for (const e of edges) {
      const p = pos[e.from];
      const q = pos[e.to];
      const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const ux = (q.x - p.x) / len;
      const uy = (q.y - p.y) / len;
      const both = has.has(`${e.to}>${e.from}`);
      const bend = both ? Math.min(46, len * 0.12) : Math.min(18, len * 0.05);
      const color = RELATION_COLORS[e.type] ?? RELATION_COLORS.neutral;
      const mid = b.arrow(p.x + ux * (nodeR + 6), p.y + uy * (nodeR + 6), q.x - ux * (nodeR + 8), q.y - uy * (nodeR + 8), {
        color, width: e.type === 'couple' ? 5 : 3.5, head: 14, bend, dash: e.type === 'betrayal' ? [10, 7] : undefined,
      });
      if (e.label && edges.length <= 24) labels.push({ ...mid.at(both ? 0.4 : 0.5), text: e.label, color });
    }
    for (const l of labels) {
      const w = b.measure(l.text, 15, { weight: 700 }) + 14;
      b.rect(l.x - w / 2, l.y - 12, w, 24, { fill: '#ffffffee', stroke: l.color, lineWidth: 1.5, radius: 12 });
      b.text(l.text, l.x, l.y - 9, { size: 15, weight: 700, color: l.color, align: 'center', maxWidth: w });
    }
    for (const nd of nodes) {
      const p = pos[nd.id];
      const faded = !!nd.status;
      b.avatar(p.x, p.y, nodeR, { src: nd.portrait ?? null, name: nd.name, color: nd.color || '#888', ring: '#fff', ringWidth: 4 });
      if (faded) b.circle(p.x, p.y, nodeR, { fill: '#2b214066' });
      const fs = Math.max(14, Math.min(22, nodeR * 0.45));
      const tw = b.measure(nd.name, fs, { weight: 800 }) + 16;
      const ny = p.y + nodeR + 4;
      b.rect(p.x - tw / 2, ny, tw, fs + 10, { fill: '#2b2140', radius: (fs + 10) / 2 });
      b.text(nd.name, p.x, ny + 4, { size: fs, weight: 800, color: '#fff', align: 'center', maxWidth: tw });
      if (nd.status) {
        const sw = b.measure(nd.status, 14, { weight: 800 }) + 14;
        b.rect(p.x + nodeR * 0.4, p.y - nodeR - 6, sw, 24, { fill: '#e5383b', radius: 12 });
        b.text(nd.status, p.x + nodeR * 0.4 + sw / 2, p.y - nodeR - 3, { size: 14, weight: 800, color: '#fff', align: 'center', maxWidth: sw });
      }
    }
    // 범례
    const lx = square ? m : W * 0.77;
    let ly = square ? H - m - 70 : top + 10;
    if (!square) { b.text('범례', lx, ly, { size: 20, weight: 900, color: '#2b2140', maxWidth: W - lx - m }); ly += 36; }
    legendTypes.forEach((t, i) => {
      const x = square ? lx + (i % 6) * ((W - 2 * m) / 6) : lx;
      const yy = square ? ly + Math.floor(i / 6) * 34 : ly + i * 40;
      b.arrow(x, yy + 12, x + 44, yy + 12, { color: RELATION_COLORS[t], width: 4, head: 10, dash: t === 'betrayal' ? [8, 5] : undefined });
      b.text(RELATION_TYPE_LABELS[t] ?? t, x + 54, yy, { size: 19, weight: 700, color: '#2b2140', maxWidth: square ? (W - 2 * m) / 6 - 60 : W - x - m - 54 });
    });
    footer(b, d.footer, '#8a7aa0');
  },
};

/** @type {CardTemplate} */
const reportCard = {
  id: 'reportCard',
  name: '학원 성적표 & 전교 석차표',
  description: '과목별 점수·등급 막대, 전교 석차 배지, 석차표(본인 강조), 담임 의견과 도장.',
  fields: [
    { key: 'school', type: 'text', label: '학교', max: 16, default: '사립 자캐고등학교' },
    { key: 'term', type: 'text', label: '시험', max: 20, default: '2학기 기말고사' },
    { key: 'student', type: 'text', label: '학생', required: true, max: 12 },
    { key: 'classInfo', type: 'text', label: '학년·반', max: 16, default: '' },
    { key: 'portrait', type: 'image', label: '초상화', default: null },
    { key: 'color', type: 'text', label: '색', max: 9, default: '#3a9ad9' },
    { key: 'subjects', type: 'list', label: '과목(과목 | 점수 | 등급)', min: 1, max: 8, item: [{ key: 'name', type: 'text', label: '과목', max: 6, required: true }, { key: 'score', type: 'number', label: '점수', min: 0, max: 100, required: true }, { key: 'grade', type: 'text', label: '등급', max: 3 }] },
    { key: 'rank', type: 'number', label: '전교 석차', min: 1, max: 9999, default: 0 },
    { key: 'total', type: 'number', label: '전교생 수', min: 1, max: 9999, default: 0 },
    { key: 'ranking', type: 'list', label: '석차표(순위 | 이름 | 점수)', max: 10, item: [{ key: 'rank', type: 'number', label: '순위', min: 1, max: 9999, required: true }, { key: 'name', type: 'text', label: '이름', max: 12, required: true }, { key: 'score', type: 'text', label: '점수', max: 8 }], default: [] },
    { key: 'comment', type: 'text', label: '담임 의견', max: 80, default: '' },
    { key: 'stamp', type: 'text', label: '도장', max: 6, default: '참잘했어요' },
    FOOTER_FIELD,
  ],
  sample: () => ({
    school: '사립 자캐고등학교', term: '2학년 2학기 기말고사', student: '오다온', classInfo: '2학년 3반 17번', portrait: null, color: '#f1c453',
    subjects: [{ name: '국어', score: 92, grade: 'A' }, { name: '수학', score: 38, grade: 'F' }, { name: '영어', score: 71, grade: 'C' }, { name: '과학', score: 55, grade: 'D' }, { name: '체육', score: 100, grade: 'A+' }, { name: '미술', score: 88, grade: 'B+' }],
    rank: 143, total: 240,
    ranking: [{ rank: 1, name: '백연', score: '598' }, { rank: 2, name: '서진혁', score: '596' }, { rank: 3, name: '도유진', score: '581' }, { rank: 4, name: '한서율', score: '577' }, { rank: 143, name: '오다온', score: '444' }, { rank: 239, name: '마루', score: '201' }],
    comment: '체육 시간만 되면 눈빛이 달라지는 학생. 수학 시간에는 자주 길을 잃음(교실에서).', stamp: '참잘했어요',
    footer: '#자캐학원 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const navy = '#1d3557';
    b.rect(0, 0, W, H, { fill: '#fdfcf7' });
    for (let y = 120; y < H; y += 34) b.line(0, y, W, y, '#e6eef7', 1);
    b.rect(0, 0, W, 92, { fill: navy });
    b.text(d.school, m, 16, { size: 34, weight: 900, color: '#fff', maxWidth: W * 0.55, shrink: true, minSize: 20 });
    b.text(d.term, W - m, 26, { size: 24, color: '#cde3f7', align: 'right', maxWidth: W * 0.4, shrink: true, minSize: 14 });
    b.text('성 적 통 지 표', m, 58, { size: 16, color: '#a8c5e2', letterSpacing: 6, maxWidth: 300 });
    const leftW = square ? W - 2 * m : W * 0.62 - m - 28;
    let y = 112;
    b.avatar(m + 40, y + 40, 40, { src: d.portrait, name: d.student, color: d.color, ring: navy, ringWidth: 3 });
    b.text(d.student, m + 100, y + 6, { size: 38, weight: 900, color: navy, maxWidth: leftW - 100 - 160, shrink: true, minSize: 20 });
    b.text(d.classInfo, m + 100, y + 54, { size: 18, color: '#557', maxWidth: leftW - 260 });
    const subs = (d.subjects ?? []).slice(0, 8);
    const avg = subs.length ? subs.reduce((n, s) => n + Number(s.score || 0), 0) / subs.length : 0;
    b.text(`평균 ${avg.toFixed(1)}`, m + leftW, y + 20, { size: 26, weight: 800, color: '#e63946', align: 'right', maxWidth: 160 });
    y += 98;
    const rowH = square ? 46 : Math.min(40, (H - y - 130) / (subs.length + 1));
    b.rect(m, y, leftW, rowH, { fill: '#e8eef6' });
    const c1 = m + 14;
    const c2 = m + leftW * 0.24;
    const c3 = m + leftW - 14;
    b.text('과목', c1, y + rowH / 2 - 11, { size: 18, weight: 800, color: navy, maxWidth: 100 });
    b.text('점수', c2, y + rowH / 2 - 11, { size: 18, weight: 800, color: navy, maxWidth: 100 });
    b.text('등급', c3, y + rowH / 2 - 11, { size: 18, weight: 800, color: navy, align: 'right', maxWidth: 80 });
    subs.forEach((s, i) => {
      const yy = y + rowH * (i + 1);
      const sc = Math.max(0, Math.min(100, Number(s.score) || 0));
      b.line(m, yy + rowH, m + leftW, yy + rowH, '#d5deea', 1);
      b.text(s.name, c1, yy + rowH / 2 - 12, { size: 20, weight: 700, color: '#223', maxWidth: c2 - c1 - 10 });
      const barX = c2 + 48;
      const barW = c3 - 70 - barX;
      b.text(String(sc), c2, yy + rowH / 2 - 12, { size: 20, weight: 800, color: sc < 40 ? '#e63946' : '#223', maxWidth: 46, font: 'mono' });
      b.rect(barX, yy + rowH / 2 - 7, barW, 14, { fill: '#e8eef6', radius: 7 });
      b.rect(barX, yy + rowH / 2 - 7, Math.max(4, barW * sc / 100), 14, { fill: sc >= 90 ? '#2a9d8f' : sc >= 60 ? '#457b9d' : sc >= 40 ? '#f4a261' : '#e63946', radius: 7 });
      b.text(s.grade || '', c3, yy + rowH / 2 - 13, { size: 22, weight: 900, color: /F|D/.test(s.grade || '') ? '#e63946' : navy, align: 'right', maxWidth: 60 });
    });
    const tableBottom = y + rowH * (subs.length + 1);
    // 석차
    const rx = square ? m : W * 0.62;
    const rw = square ? W - 2 * m : W - m - rx;
    let ry = square ? tableBottom + 20 : 112;
    const badgeW = square ? rw * 0.38 : rw;
    b.rect(rx, ry, badgeW, 96, { fill: navy, radius: 12 });
    b.text('전교 석차', rx + 18, ry + 12, { size: 17, color: '#a8c5e2', maxWidth: badgeW - 36 });
    b.text(d.rank ? `${d.rank}등` : '-', rx + 18, ry + 36, { size: 44, weight: 900, color: '#fff', maxWidth: badgeW * 0.6, shrink: true, minSize: 20 });
    if (d.total) b.text(`/ ${d.total}명`, rx + badgeW - 18, ry + 54, { size: 20, color: '#cde3f7', align: 'right', maxWidth: badgeW * 0.4 });
    const listX = square ? rx + badgeW + 20 : rx;
    const listW = square ? rw - badgeW - 20 : rw;
    let lyy = square ? ry : ry + 112;
    const ranking = (d.ranking ?? []).slice(0, 10);
    const maxRows = Math.max(1, Math.floor(((square ? H - m - 200 : H - m - 40) - lyy) / 34));
    b.text('전교 석차표', listX, lyy, { size: 18, weight: 800, color: navy, maxWidth: listW });
    lyy += 30;
    ranking.slice(0, maxRows).forEach((r) => {
      const me = r.name === d.student;
      if (me) b.rect(listX - 6, lyy - 4, listW + 12, 32, { fill: '#ffe066', radius: 6 });
      b.text(`${r.rank}`, listX, lyy, { size: 19, weight: 800, color: r.rank <= 3 ? '#e63946' : '#334', maxWidth: 60, font: 'mono' });
      b.text(r.name, listX + 64, lyy, { size: 19, weight: me ? 900 : 600, color: '#223', maxWidth: listW - 64 - 70 });
      b.text(r.score ?? '', listX + listW, lyy, { size: 18, color: '#556', align: 'right', maxWidth: 70, font: 'mono' });
      lyy += 34;
    });
    // 담임 의견 + 도장
    const cy = square ? H - m - 150 : H - m - 96;
    const cw = square ? W - 2 * m : leftW;
    if (d.comment) {
      b.rect(m, cy, cw, square ? 120 : 84, { fill: '#fff', stroke: '#c9d6e6', lineWidth: 1.5, radius: 8 });
      b.text('담임 의견', m + 14, cy + 10, { size: 15, weight: 800, color: '#7a8aa0', maxWidth: 200 });
      b.para(d.comment, m + 14, cy + 32, cw - 28 - 110, { size: 18, color: '#223', maxLines: square ? 3 : 2, lineHeight: 1.35 });
    }
    if (d.stamp) {
      const sx = m + cw - 60;
      const sy = cy + (square ? 60 : 42);
      b.circle(sx, sy, 48, { stroke: '#d62828', lineWidth: 4, alpha: 0.85 });
      b.circle(sx, sy, 41, { stroke: '#d62828', lineWidth: 1.5, alpha: 0.85 });
      b.text(d.stamp, sx, sy - 12, { size: 20, weight: 900, color: '#d62828', align: 'center', maxWidth: 78, shrink: true, minSize: 10, angle: -0.25, alpha: 0.9 });
    }
    footer(b, d.footer, '#7a8aa0');
  },
};

/** @type {CardTemplate} */
const rofanInvitation = {
  id: 'rofanInvitation',
  name: '로판 사교계 무도회 초대장 / 엔딩 인증서',
  description: '양피지·금박 테두리·밀랍 봉인. mode로 무도회 초대장과 엔딩 인증서를 바꿉니다.',
  fields: [
    { key: 'mode', type: 'select', label: '종류', options: ['invitation', 'ending'], default: 'invitation' },
    { key: 'title', type: 'text', label: '제목', max: 20, default: '' },
    { key: 'recipient', type: 'text', label: '받는 이(주인공)', required: true, max: 20 },
    { key: 'host', type: 'text', label: '보내는 이/인증', max: 24, default: '' },
    { key: 'eventName', type: 'text', label: '행사/엔딩 이름', max: 30, default: '' },
    { key: 'date', type: 'text', label: '일시', max: 30, default: '' },
    { key: 'venue', type: 'text', label: '장소', max: 30, default: '' },
    { key: 'body', type: 'longtext', label: '본문', max: 200, default: '' },
    { key: 'sealText', type: 'text', label: '봉인 글자', max: 2, default: '皇' },
    FOOTER_FIELD,
  ],
  sample: () => ({
    mode: 'invitation', title: '', recipient: '레이디 한서율 드 에셀', host: '제국 황후 엘레오노르', eventName: '겨울 첫눈 기념 황실 가면무도회',
    date: '제국력 1024년 서리달 열닷새, 해 질 녘', venue: '황궁 수정 연회장',
    body: '첫눈이 내리는 밤, 가면 뒤의 진심을 확인하고자 합니다. 그대의 참석이 이번 사교 시즌의 가장 큰 화제가 되리라 믿어 의심치 않습니다.',
    sealText: '皇', footer: '#로판자캐 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const ending = d.mode === 'ending';
    const gold = '#b8892c';
    const ink = '#3b2a1a';
    b.gradient(0, 0, W, H, [[0, '#fbf3df'], [1, '#ead8b0']], 'radial');
    const i1 = 22;
    const i2 = 36;
    b.rect(i1, i1, W - i1 * 2, H - i1 * 2, { stroke: gold, lineWidth: 4 });
    b.rect(i2, i2, W - i2 * 2, H - i2 * 2, { stroke: gold, lineWidth: 1.5 });
    for (const [x, y] of [[i2, i2], [W - i2, i2], [i2, H - i2], [W - i2, H - i2]]) {
      diamond(b, x, y, 14, gold);
      diamond(b, x, y, 6, '#fbf3df');
    }
    const cw = W * (square ? 0.76 : 0.7);
    const cx = W / 2;
    const x0 = cx - cw / 2;
    let y = square ? 190 : 66;
    const title = d.title || (ending ? '엔딩 인증서' : 'Invitation');
    b.text(ending ? 'CERTIFICATE OF ENDING' : '황실 무도회 초대장', cx, y, { size: 18, color: gold, align: 'center', letterSpacing: 4, weight: 700, maxWidth: cw });
    y += 32;
    b.text(title, cx, y, { size: square ? 72 : 56, weight: 800, font: 'serif', color: ink, align: 'center', maxWidth: cw, shrink: true, minSize: 28 });
    y += square ? 96 : 74;
    b.line(cx - 140, y, cx - 20, y, gold, 1.5);
    diamond(b, cx, y, 7, gold);
    b.line(cx + 20, y, cx + 140, y, gold, 1.5);
    y += 24;
    b.text(ending ? '이 증서를 받는 이' : 'To.', cx, y, { size: 18, color: '#7a6040', align: 'center', maxWidth: cw });
    y += 28;
    b.text(d.recipient, cx, y, { size: square ? 46 : 38, weight: 800, font: 'serif', color: '#5a1e1e', align: 'center', maxWidth: cw, shrink: true, minSize: 20 });
    y += square ? 70 : 56;
    if (ending && d.eventName) {
      y = b.para(`「${d.eventName}」`, x0, y, cw, { size: square ? 36 : 30, weight: 800, font: 'serif', color: gold, align: 'center', fit: { minSize: 18, maxLines: 2 }, lineHeight: 1.25 }).bottom + 10;
    }
    if (d.body) y = b.para(d.body, x0, y, cw, { size: square ? 24 : 20, font: 'serif', color: ink, align: 'center', maxLines: square ? 5 : 3, lineHeight: 1.55 }).bottom + 12;
    if (!ending) {
      const rows = [['행사', d.eventName], ['일시', d.date], ['장소', d.venue]].filter(([, v]) => v);
      for (const [k, v] of rows) {
        b.text(k, cx - cw * 0.36, y, { size: 18, weight: 800, color: gold, maxWidth: 60 });
        b.text(v, cx - cw * 0.36 + 70, y, { size: 19, font: 'serif', color: ink, maxWidth: cw * 0.72 - 70 });
        y += 30;
      }
    }
    const sealR = square ? 62 : 50;
    const sx = W - i2 - sealR - 40;
    const sy = H - i2 - sealR - 34;
    if (d.host) b.text(`${ending ? '인증 ' : ''}— ${d.host}`, sx - sealR - 24, sy - 8, { size: 21, font: 'serif', color: ink, align: 'right', maxWidth: W * 0.5, weight: 700 });
    b.path(Array.from({ length: 16 }, (_, k) => {
      const a = (k / 16) * Math.PI * 2;
      const rr = sealR * (k % 2 ? 1.02 : 1.12);
      return /** @type {[number, number]} */ ([sx + Math.cos(a) * rr, sy + Math.sin(a) * rr]);
    }), { fill: '#9d1b1b' });
    b.circle(sx, sy, sealR * 0.78, { stroke: '#e0a3a3', lineWidth: 2, fill: '#b02222' });
    b.text(d.sealText || '印', sx, sy - sealR * 0.45, { size: sealR * 0.8, weight: 900, font: 'serif', color: '#f6d5d5', align: 'center', maxWidth: sealR * 1.4, shrink: true, minSize: 12 });
    footer(b, d.footer, '#9c7a45', 16);
  },
};

/** @type {CardTemplate} */
const auditionDebut = {
  id: 'audition_debut',
  name: '오디션 최종 데뷔조 순위표',
  description: '1위 크라운 카드 + 데뷔조/탈락 커트라인 + 순위 변동(▲▼) + 득표수.',
  fields: [
    { key: 'showName', type: 'text', label: '프로그램', max: 20, default: 'PRODUCE OC' },
    { key: 'round', type: 'text', label: '회차', max: 20, default: '최종 순위 발표식' },
    { key: 'debutCount', type: 'number', label: '데뷔 인원', min: 1, max: 12, default: 7 },
    { key: 'groupName', type: 'text', label: '데뷔 그룹명', max: 16, default: '' },
    { key: 'subtitle', type: 'text', label: '부제(그룹명 없을 때)', max: 30, default: '' },
    { key: 'footnote', type: 'text', label: '하단 한 줄(충격 탈락 등)', max: 50, default: '' },
    { key: 'lineup', type: 'list', label: '순위(순위 | 이름 | 득표 | 변동)', min: 1, max: 12, item: [{ key: 'rank', type: 'number', label: '순위', min: 1, max: 999, required: true }, { key: 'name', type: 'text', label: '이름', max: 12, required: true }, { key: 'votes', type: 'text', label: '득표', max: 12 }, { key: 'change', type: 'number', label: '변동', min: -999, max: 999 }, { key: 'portrait', type: 'image', label: '초상화' }, { key: 'color', type: 'text', label: '색', max: 9 }] },
    FOOTER_FIELD,
  ],
  // vault_web_idol_audition toShareCardData() 모양({ title, subtitle, rows, footnotes })도 받습니다.
  adapt: (d) => (Array.isArray(d.rows) && !Array.isArray(d.lineup)
    ? {
      ...d,
      round: d.round ?? d.title,
      subtitle: d.subtitle ?? '',
      lineup: d.rows.map((r) => ({ ...r, votes: typeof r.votes === 'number' ? r.votes.toLocaleString('en-US') : r.votes })),
      debutCount: d.debutCount ?? d.rows.length,
      footnote: d.footnote ?? (d.footnotes ?? []).join(' · '),
    }
    : d),
  sample: () => ({
    showName: 'PRODUCE OC 24', round: '최종 순위 발표식', debutCount: 5, groupName: 'OC-SEVEN',
    lineup: [
      { rank: 1, name: '윤하람', votes: '1,204,331', change: 2, color: '#d65db1' }, { rank: 2, name: '백연', votes: '1,187,002', change: -1, color: '#5b6ee1' },
      { rank: 3, name: '오다온', votes: '998,450', change: 6, color: '#f1c453' }, { rank: 4, name: '도유진', votes: '921,778', change: 0, color: '#2bb3a3' },
      { rank: 5, name: '강태오', votes: '903,115', change: -2, color: '#f29e4c' }, { rank: 6, name: '한서율', votes: '901,987', change: 1, color: '#e85d75' },
      { rank: 7, name: '마루', votes: '640,220', change: -3, color: '#8bc34a' }, { rank: 8, name: '서진혁', votes: '512,004', change: -3, color: '#607d8b' },
    ],
    footer: '#자캐오디션 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const pink = '#ff4d9d';
    b.gradient(0, 0, W, H, [[0, '#1a0b2e'], [0.6, '#3c096c'], [1, '#5a189a']]);
    b.text(d.showName, m, m * 0.7, { size: 22, weight: 900, color: pink, letterSpacing: 3, maxWidth: W * 0.5 });
    b.text(d.round, m, m * 0.7 + 30, { size: square ? 52 : 42, weight: 900, color: '#fff', maxWidth: W - 2 * m - 200, shrink: true, minSize: 22 });
    const sub = d.groupName ? `데뷔 그룹 ${d.groupName}` : d.subtitle;
    if (sub) b.text(sub, W - m, m * 0.7 + 8, { size: 20, color: '#e0c3fc', align: 'right', weight: 700, maxWidth: W * 0.4 });
    if (d.footnote) b.text(d.footnote, m, H - m * 0.55 - 20, { size: 17, color: '#ff8fa3', weight: 700, maxWidth: W * 0.5 });
    const top = m * 0.7 + (square ? 100 : 88);
    const lineup = [...(d.lineup ?? [])].sort((x, y) => x.rank - y.rank).slice(0, 12);
    const first = lineup[0];
    const rest = lineup.slice(1);
    const debut = Math.max(1, Number(d.debutCount) || 1);
    // 1위
    const fw = square ? W - 2 * m : W * 0.34;
    const fh = square ? 300 : H - top - m - 20;
    b.rect(m, top, fw, fh, { fill: '#ffffff14', stroke: '#ffd166', lineWidth: 3, radius: 18 });
    if (first) {
      const ar = square ? 92 : Math.min(96, fh * 0.24);
      const acx = square ? m + 40 + ar : m + fw / 2;
      const acy = square ? top + fh / 2 + 6 : top + 66 + ar;
      b.path([[acx - 40, acy - ar - 8], [acx - 46, acy - ar - 50], [acx - 20, acy - ar - 28], [acx, acy - ar - 58], [acx + 20, acy - ar - 28], [acx + 46, acy - ar - 50], [acx + 40, acy - ar - 8]], { fill: '#ffd166' });
      b.avatar(acx, acy, ar, { src: first.portrait ?? null, name: first.name, color: first.color || pink, ring: '#ffd166', ringWidth: 6 });
      const tx = square ? acx + ar + 40 : m + fw / 2;
      const ty = square ? top + 54 : acy + ar + 18;
      const align = square ? 'left' : 'center';
      const tw = square ? W - m - tx - 20 : fw - 30;
      b.text('1위', tx, ty, { size: 30, weight: 900, color: '#ffd166', align, maxWidth: tw });
      b.text(first.name, tx, ty + 40, { size: square ? 64 : 52, weight: 900, color: '#fff', align, maxWidth: tw, shrink: true, minSize: 24 });
      if (first.votes) b.text(`${first.votes}표`, tx, ty + (square ? 118 : 104), { size: 22, color: '#e0c3fc', align, maxWidth: tw, font: 'mono' });
    }
    // 2위 이하
    const lx = square ? m : m + fw + 28;
    const ly = square ? top + fh + 24 : top;
    const lw = W - m - lx;
    const lh = H - m - 30 - ly;
    const cols = rest.length > 6 || square ? 2 : 1;
    const perCol = Math.ceil(rest.length / cols) || 1;
    const rowH = Math.min(square ? 100 : 72, lh / perCol);
    const colW = (lw - (cols - 1) * 20) / cols;
    rest.forEach((r, i) => {
      const c = Math.floor(i / perCol);
      const k = i % perCol;
      const x = lx + c * (colW + 20);
      const y = ly + k * rowH;
      const isDebut = r.rank <= debut;
      b.rect(x, y, colW, rowH - 10, { fill: isDebut ? '#ff4d9d33' : '#ffffff0d', stroke: isDebut ? pink : '#ffffff22', lineWidth: 1.5, radius: 10 });
      const mid = y + (rowH - 10) / 2;
      b.text(String(r.rank), x + 16, mid - 15, { size: 26, weight: 900, color: isDebut ? '#ffd6e8' : '#9d8bb5', maxWidth: 48, font: 'mono' });
      const ar = (rowH - 10) * 0.36;
      b.avatar(x + 86, mid, ar, { src: r.portrait ?? null, name: r.name, color: r.color || '#7b2cbf', ring: isDebut ? pink : '#ffffff44', ringWidth: 2 });
      const nameX = x + 86 + ar + 14;
      const nameW = colW - (nameX - x) - 62;
      b.text(r.name, nameX, r.votes ? mid - 22 : mid - 13, { size: 23, weight: 800, color: isDebut ? '#fff' : '#bfb2d3', maxWidth: nameW, shrink: true, minSize: 15 });
      if (r.votes) b.text(`${r.votes}표`, nameX, mid + 6, { size: 15, color: '#d6c8ea', maxWidth: nameW, font: 'mono' });
      changeMark(b, x + colW - 54, mid - 10, Number(r.change) || 0);
      if (r.rank === debut + 1) {
        b.line(x, y - 5, x + colW, y - 5, '#ffd166', 2, { dash: [8, 6] });
        b.text('데뷔 커트라인', x + colW, y - 26, { size: 14, weight: 800, color: '#ffd166', align: 'right', maxWidth: colW });
      }
    });
    footer(b, d.footer, '#cdb4f6');
  },
};

/** 세대·순서 계산(가계도). @param {any[]} members */
export function familyGenerations(members) {
  const byId = Object.fromEntries(members.map((p) => [p.id, p]));
  /** @type {Record<string, number>} */
  const gen = {};
  for (const p of members) if (Number.isInteger(p.generation)) gen[p.id] = p.generation;
  for (let pass = 0; pass < members.length + 2; pass += 1) {
    let changed = false;
    for (const p of members) {
      const parents = (p.parents ?? []).filter((id) => byId[id]);
      let g = gen[p.id];
      if (parents.length && parents.every((id) => gen[id] !== undefined)) g = Math.max(...parents.map((id) => gen[id])) + 1;
      else if (g === undefined && p.spouse && gen[p.spouse] !== undefined) g = gen[p.spouse];
      else if (g === undefined && !parents.length && !p.spouse) g = 0;
      if (g !== undefined && gen[p.id] !== g) { gen[p.id] = g; changed = true; }
    }
    if (!changed) break;
  }
  for (const p of members) if (gen[p.id] === undefined) gen[p.id] = 0;
  return gen;
}

/** @type {CardTemplate} */
const familyTree = {
  id: 'familyTree',
  name: '가문 가계도 요약 카드',
  description: '세대별 자동 배치(배우자 나란히, 자식은 부모 아래) + 가문 문장·가훈·연대기.',
  fields: [
    { key: 'familyName', type: 'text', label: '가문', required: true, max: 12 },
    { key: 'crest', type: 'text', label: '문장 글자', max: 2, default: '' },
    { key: 'motto', type: 'text', label: '가훈', max: 30, default: '' },
    { key: 'members', type: 'list', label: '인물(id | 이름 | 부모 id들(,) | 배우자 id | 메모)', min: 1, max: 24, item: [{ key: 'id', type: 'text', label: 'id', max: 16, required: true }, { key: 'name', type: 'text', label: '이름', max: 10, required: true }, { key: 'parents', type: 'text', label: '부모 id(쉼표)', max: 40 }, { key: 'spouse', type: 'text', label: '배우자 id', max: 16 }, { key: 'note', type: 'text', label: '메모', max: 12 }, { key: 'highlight', type: 'text', label: '강조(아무 글자)', max: 2 }] },
    { key: 'chronicle', type: 'longtext', label: '가문 연대기', max: 240, default: '' },
    FOOTER_FIELD,
  ],
  sample: () => ({
    familyName: '백씨 검가', crest: '白', motto: '검은 꺾여도 뜻은 꺾이지 않는다',
    members: [
      { id: 'g1', name: '백무진', note: '1대 가주' }, { id: 'g1w', name: '연화', spouse: 'g1', note: '의술가 출신' },
      { id: 'p1', name: '백도윤', parents: 'g1,g1w', note: '2대 가주' }, { id: 'p1w', name: '서하린', spouse: 'p1' },
      { id: 'p2', name: '백소진', parents: 'g1,g1w', note: '분가 독립' },
      { id: 'c1', name: '백연', parents: 'p1,p1w', note: '3대 후계', highlight: '★' }, { id: 'c2', name: '백온', parents: 'p1,p1w', note: '병약' },
      { id: 'c3', name: '백류', parents: 'p2', note: '방계' },
    ],
    chronicle: '1대 백무진이 산중 검문을 연 지 120년. 2대에서 분가가 갈라졌고, 3대 후계 자리를 두고 백연과 사촌 백류의 비무가 예고되어 있다.',
    footer: '#가문대물림 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const ink = '#2e2a24';
    const gold = '#a67c2e';
    b.rect(0, 0, W, H, { fill: '#f6f1e6' });
    b.gradient(0, 0, W, H, [[0, '#ffffff00'], [1, '#c9b48a33']], 'radial');
    const members = (d.members ?? []).map((p) => ({ ...p, parents: Array.isArray(p.parents) ? p.parents : String(p.parents ?? '').split(',').map((s) => s.trim()).filter(Boolean) }));
    const gen = familyGenerations(members);
    const maxGen = Math.max(0, ...Object.values(gen));
    const side = square ? { x: m, y: m, w: W - 2 * m, h: 150 } : { x: W * 0.72, y: m, w: W * 0.28 - m, h: H - 2 * m };
    const area = square ? { x: m, y: m + 170, w: W - 2 * m, h: H - m - 170 - m - 150 } : { x: m, y: m + 10, w: W * 0.68 - m, h: H - 2 * m - 30 };
    // 문장·가훈
    const crestR = square ? 56 : 62;
    const ccx = square ? side.x + crestR : side.x + side.w / 2;
    const ccy = side.y + crestR + 4;
    b.circle(ccx, ccy, crestR, { fill: '#3b3024', stroke: gold, lineWidth: 4 });
    b.circle(ccx, ccy, crestR - 9, { stroke: gold, lineWidth: 1.5 });
    b.text(d.crest || [...String(d.familyName)][0] || '家', ccx, ccy - crestR * 0.5, { size: crestR * 0.95, weight: 900, font: 'serif', color: '#f3dca6', align: 'center', maxWidth: crestR * 1.5, shrink: true, minSize: 14 });
    const tx = square ? ccx + crestR + 26 : side.x + side.w / 2;
    const talign = square ? 'left' : 'center';
    const tw = square ? side.w - crestR * 2 - 26 : side.w;
    let ty = square ? side.y + 10 : ccy + crestR + 20;
    b.text(`${d.familyName} 가계도`, tx, ty, { size: square ? 46 : 34, weight: 900, font: 'serif', color: ink, align: talign, maxWidth: tw, shrink: true, minSize: 18 });
    ty += square ? 60 : 48;
    if (d.motto) ty = b.para(`“${d.motto}”`, square ? tx : side.x, ty, tw, { size: 20, font: 'serif', color: gold, align: talign, maxLines: 2, lineHeight: 1.35, weight: 700 }).bottom + 12;
    if (d.chronicle) {
      const cx0 = square ? m : side.x;
      const cy0 = square ? H - m - 140 : ty + 6;
      const cw = square ? W - 2 * m : side.w;
      b.line(cx0, cy0, cx0 + cw, cy0, `${gold}88`, 1);
      b.text('가문 연대기', cx0, cy0 + 10, { size: 16, weight: 800, color: gold, maxWidth: cw });
      b.para(d.chronicle, cx0, cy0 + 36, cw, { size: 17, color: '#4a4237', maxLines: square ? 4 : Math.max(2, Math.floor((H - m - 40 - (cy0 + 36)) / 25)), lineHeight: 1.45 });
    }
    // 세대 배치
    const rowsN = maxGen + 1;
    const rowH = area.h / rowsN;
    const boxH = Math.min(64, rowH * 0.56);
    /** @type {Record<string, { x: number, y: number, w: number }>} */
    const pos = {};
    for (let g = 0; g <= maxGen; g += 1) {
      let row = members.filter((p) => gen[p.id] === g);
      const keyX = (p) => {
        const ps = p.parents.filter((id) => pos[id]);
        if (ps.length) return ps.reduce((n, id) => n + pos[id].x, 0) / ps.length;
        const sp = members.find((q) => q.id === p.spouse || q.spouse === p.id);
        return sp && sp.parents.some((id) => pos[id]) ? keyX(sp) + 0.5 : members.indexOf(p) * 1e-3;
      };
      row = row.slice().sort((x, y) => keyX(x) - keyX(y));
      // 배우자는 짝 바로 오른쪽
      const ordered = [];
      for (const p of row) {
        if (ordered.includes(p)) continue;
        const sp = row.find((q) => q !== p && (q.spouse === p.id || p.spouse === q.id) && !ordered.includes(q));
        const partnerFirst = sp && !p.parents.length && sp.parents.length;
        if (sp) ordered.push(...(partnerFirst ? [sp, p] : [p, sp])); else ordered.push(p);
      }
      const n = ordered.length;
      const gap = 16;
      const bw = Math.min(180, (area.w - gap * (n - 1)) / Math.max(1, n));
      const total = n * bw + (n - 1) * gap;
      const x0 = area.x + (area.w - total) / 2;
      const y = area.y + g * rowH + (rowH - boxH) / 2;
      ordered.forEach((p, i) => { pos[p.id] = { x: x0 + i * (bw + gap) + bw / 2, y, w: bw }; });
    }
    // 선: 배우자, 부모→자식
    const couples = new Map();
    for (const p of members) if (p.spouse && pos[p.spouse] && pos[p.id]) couples.set([p.id, p.spouse].sort().join('|'), [p.id, p.spouse]);
    for (const [pid, sp] of couples.values()) {
      {
        const a = pos[pid];
        const c = pos[sp];
        const [l, r] = a.x < c.x ? [a, c] : [c, a];
        b.line(l.x + l.w / 2, a.y + boxH / 2 - 3, r.x - r.w / 2, a.y + boxH / 2 - 3, '#b5838d', 2);
        b.line(l.x + l.w / 2, a.y + boxH / 2 + 3, r.x - r.w / 2, a.y + boxH / 2 + 3, '#b5838d', 2);
      }
    }
    for (const p of members) {
      const ps = p.parents.filter((id) => pos[id]);
      if (!ps.length) continue;
      const c = pos[p.id];
      const px = ps.reduce((n, id) => n + pos[id].x, 0) / ps.length;
      const py = ps.length > 1 ? pos[ps[0]].y + boxH / 2 : pos[ps[0]].y + boxH;
      const midY = c.y - (rowH - boxH) / 2;
      b.line(px, py, px, midY, '#6b5d4a', 2);
      b.line(px, midY, c.x, midY, '#6b5d4a', 2);
      b.line(c.x, midY, c.x, c.y, '#6b5d4a', 2);
    }
    for (const p of members) {
      const c = pos[p.id];
      const hl = !!p.highlight;
      b.rect(c.x - c.w / 2, c.y, c.w, boxH, { fill: hl ? '#fff3c4' : '#fffdf7', stroke: hl ? gold : '#8a7a62', lineWidth: hl ? 3 : 1.5, radius: 8 });
      const fs = Math.min(22, boxH * 0.36);
      b.text(`${p.highlight ? `${p.highlight} ` : ''}${p.name}`, c.x, c.y + (p.note ? boxH * 0.12 : (boxH - fs * 1.2) / 2), { size: fs, weight: 800, color: ink, align: 'center', maxWidth: c.w - 10, shrink: true, minSize: 11, font: 'serif' });
      if (p.note) b.text(p.note, c.x, c.y + boxH * 0.56, { size: Math.min(15, boxH * 0.26), color: '#7a6a52', align: 'center', maxWidth: c.w - 10 });
    }
    footer(b, d.footer, '#8a7a62');
  },
};

/** @type {CardTemplate} */
const apocalypse = {
  id: 'apocalypse',
  name: '아포칼립스 생존 기록지',
  description: 'D+생존 일수, 생존/사망/실종 집계, 인원별 상태 도장, 일지, 멸망 원인, 기밀 도장.',
  fields: [
    { key: 'title', type: 'text', label: '제목', max: 20, default: '생존 기록지' },
    { key: 'location', type: 'text', label: '거점', max: 24, default: '' },
    { key: 'days', type: 'number', label: '생존 일수', required: true, min: 0, max: 99999 },
    { key: 'cause', type: 'text', label: '멸망 원인', max: 30, default: '' },
    { key: 'survivors', type: 'list', label: '인원(이름 | 상태 | 메모)', min: 1, max: 16, item: [{ key: 'name', type: 'text', label: '이름', max: 10, required: true }, { key: 'status', type: 'select', label: '상태', options: Object.keys(STATUS_STYLE), required: true }, { key: 'note', type: 'text', label: '메모', max: 24 }] },
    { key: 'log', type: 'list', label: '일지(일차 | 내용)', max: 6, item: [{ key: 'day', type: 'number', label: '일차', min: 0, max: 99999, required: true }, { key: 'text', type: 'text', label: '내용', max: 50, required: true }], default: [] },
    { key: 'stamp', type: 'text', label: '도장', max: 10, default: 'CLASSIFIED' },
    FOOTER_FIELD,
  ],
  sample: () => ({
    title: '생존 기록지', location: '구 시립도서관 3층 거점', days: 43, cause: '원인 불명의 회색 안개',
    survivors: [
      { name: '강태오', status: 'alive', note: '방어선 담당' }, { name: '한서율', status: 'alive', note: '의무실·식량 장부' },
      { name: '오다온', status: 'alive', note: '정찰' }, { name: '도유진', status: 'missing', note: 'D+31 북쪽 정찰 후 미귀환' },
      { name: '윤하람', status: 'infected', note: '격리 중, 본인은 괜찮다고 함' }, { name: '서진혁', status: 'dead', note: 'D+12 보급창에서' },
      { name: '백연', status: 'rescued', note: '군 헬기 탑승' }, { name: '마루', status: 'alive', note: '통조림 독점' },
    ],
    log: [{ day: 1, text: '안개 발생. 8명이 도서관으로 피신.' }, { day: 12, text: '보급창 습격. 서진혁 사망.' }, { day: 31, text: '도유진 정찰 중 연락 두절.' }, { day: 43, text: '무전기에서 사람 목소리.' }],
    stamp: 'CLASSIFIED', footer: '#자캐아포칼립스 #자캐극장',
  }),
  layout(d, b) {
    const { W, H, square } = b;
    const m = W * 0.045;
    const yellow = '#f2c14e';
    b.gradient(0, 0, W, H, [[0, '#1f2420'], [1, '#30382d']]);
    // 경고 줄무늬
    b.rect(0, 0, W, 16, { fill: yellow });
    for (let x = -20; x < W; x += 40) b.path([[x, 16], [x + 16, 0], [x + 30, 0], [x + 14, 16]], { fill: '#1f2420' });
    let y = 40;
    b.text(`${d.title} / SURVIVAL LOG`, m, y, { size: 20, weight: 700, color: '#c8cdb8', font: 'mono', maxWidth: W * 0.6 });
    if (d.location) b.text(`거점: ${d.location}`, m, y + 30, { size: 19, color: '#9aa38a', font: 'mono', maxWidth: W * 0.6 });
    b.text(`D+${d.days}`, m, y + 62, { size: square ? 150 : 120, weight: 900, color: yellow, font: 'display', maxWidth: W * 0.5, shrink: true, minSize: 50 });
    const counts = { alive: 0, dead: 0, missing: 0, infected: 0, rescued: 0 };
    for (const s of d.survivors ?? []) if (counts[s.status] !== undefined) counts[s.status] += 1;
    const statY = y + 62 + (square ? 180 : 146);
    const keys = Object.keys(counts).filter((k) => counts[k] > 0);
    const statW = (square ? W - 2 * m : W * 0.42) / Math.max(1, keys.length);
    keys.forEach((k, i) => {
      const x = m + i * statW;
      b.text(String(counts[k]), x, statY, { size: 40, weight: 900, color: STATUS_STYLE[k].color, font: 'mono', maxWidth: statW - 8 });
      b.text(STATUS_STYLE[k].label, x, statY + 48, { size: 17, color: '#c8cdb8', maxWidth: statW - 8 });
    });
    if (d.cause) b.para(`원인: ${d.cause}`, m, statY + 84, square ? W - 2 * m : W * 0.44, { size: 18, color: '#e07a5f', font: 'mono', maxLines: 2 });
    // 일지
    const logX = m;
    let logY = square ? statY + 130 : statY + 140;
    const logW = square ? W * 0.44 : W * 0.44;
    for (const e of (d.log ?? []).slice(0, 6)) {
      if (logY + 26 > H - m - 20) break;
      b.text(`D+${e.day}`, logX, logY, { size: 16, weight: 800, color: yellow, font: 'mono', maxWidth: 80 });
      b.text(e.text, logX + 80, logY, { size: 16, color: '#dfe3d3', maxWidth: logW - 80 });
      logY += 28;
    }
    // 인원 표
    const tx = square ? W * 0.5 : W * 0.5;
    const tw = W - m - tx;
    let ty = square ? statY + 120 : 44;
    const list = (d.survivors ?? []).slice(0, 16);
    const rowH = Math.min(square ? 52 : 56, (H - m - 30 - ty) / Math.max(1, list.length));
    b.text('인원 현황', tx, ty, { size: 18, weight: 800, color: '#c8cdb8', font: 'mono', maxWidth: tw });
    ty += 30;
    list.forEach((s, i) => {
      const yy = ty + i * rowH;
      const st = STATUS_STYLE[s.status] ?? STATUS_STYLE.alive;
      b.line(tx, yy + rowH - 4, tx + tw, yy + rowH - 4, '#ffffff1a', 1);
      b.text(s.name, tx, yy + 4, { size: 21, weight: 800, color: s.status === 'dead' ? '#8a8f80' : '#f1f3ea', maxWidth: tw * 0.32 });
      if (s.status === 'dead') b.line(tx, yy + 16, tx + Math.min(tw * 0.32, b.measure(s.name, 21, { weight: 800 })), yy + 16, '#e5383b', 2);
      b.rect(tx + tw * 0.34, yy + 4, 64, 26, { stroke: st.color, lineWidth: 2, radius: 4 });
      b.text(st.label, tx + tw * 0.34 + 32, yy + 7, { size: 16, weight: 900, color: st.color, align: 'center', maxWidth: 60 });
      if (s.note) b.text(s.note, tx + tw * 0.34 + 76, yy + 8, { size: 15, color: '#aab39a', maxWidth: tw * 0.66 - 76 });
    });
    if (d.stamp) {
      const sx = square ? W - m - 190 : m + 330;
      const sy = square ? 70 : 150;
      b.rect(sx - 4, sy - 4, 190, 58, { stroke: '#e5383b', lineWidth: 4, radius: 6, alpha: 0.75 });
      b.text(d.stamp, sx + 91, sy + 8, { size: 30, weight: 900, color: '#e5383b', align: 'center', maxWidth: 176, shrink: true, minSize: 12, angle: -0.12, alpha: 0.8 });
    }
    footer(b, d.footer, '#9aa38a');
  },
};

/** 템플릿 8종(순서 = 데모 탭 순서). @type {readonly CardTemplate[]} */
export const CARD_TEMPLATES = Object.freeze([newspaper, deathmatch, relationChart, reportCard, rofanInvitation, auditionDebut, familyTree, apocalypse]);
export const CARD_TEMPLATE_BY_ID = Object.freeze(Object.fromEntries(CARD_TEMPLATES.map((t) => [t.id, t])));

/**
 * 다른 모듈이 붙인 템플릿 키 → 이 모듈 템플릿 + 데이터 변환(의존성 없이 모양만).
 * - `dynastyTree`: `vault_web_dynasty_lineage` toShareCardData(dyn) → 가계도 카드(주요 인물·수치·가보·대표 사건)
 * - `rofan_ball`: `vault_web_rofan_court` toShareCard(game) → 무도회 초대장 / 엔딩 인증서
 * @type {Readonly<Record<string, { to: string, adapt: (d: Record<string, any>) => Record<string, any> }>>}
 */
export const TEMPLATE_ALIASES = Object.freeze({
  dynastyTree: {
    to: 'familyTree',
    adapt: (d) => {
      const names = (d.highlights ?? []).slice(0, 8).map((h) => String(h));
      const stats = (d.stats ?? []).map((x) => `${x.label} ${x.value}`).join(' · ');
      return {
        familyName: d.familyName ?? d.title ?? '가문',
        crest: d.crest ?? '',
        motto: d.motto ?? d.subtitle ?? '',
        members: d.members ?? names.map((n, i) => ({ id: `h${i}`, name: n.replace(/\s*\(.*$/, '').slice(0, 10), note: i === 0 ? '주요 인물' : (n.match(/\((.*)\)/)?.[1] ?? '').slice(0, 12), highlight: i === 0 ? '★' : '' })),
        chronicle: [d.headline, d.heirloom ? `가보: ${d.heirloom}` : '', stats].filter(Boolean).join(' '),
        footer: d.footer ?? '#가문대물림',
      };
    },
  },
  rofan_ball: {
    to: 'rofanInvitation',
    adapt: (d) => {
      const ending = d.kind === 'ending_certificate';
      const stats = (d.stats ?? []).slice(0, 3).map((x) => `${x.label} ${x.value}`).join(' · ');
      return {
        mode: ending ? 'ending' : 'invitation',
        title: ending ? '' : '',
        recipient: d.heroine ?? d.recipient ?? '영애',
        host: d.host ?? '',
        eventName: ending ? d.title : (d.eventName ?? '황실 무도회'),
        date: d.date ?? '',
        venue: d.venue ?? '',
        body: [d.subtitle, stats].filter(Boolean).join(' — ').slice(0, 200),
        sealText: d.sealText ?? '皇',
        footer: d.footer ?? '#로판자캐',
      };
    },
  },
});
