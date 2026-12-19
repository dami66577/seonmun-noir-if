/**
 * 선문야사: 흑야 IF — 오리지널 심야 항만 관제 클라이언트
 * - 인터랙티브 SVG 야간 항구 해도 + 플립보드 전광판 + 선문 출정 통행패 + 백당 3단계 파이프라인
 * - WS 지수 백오프 + 랜덤 지터 재연결, document.hidden 시 절전, 활성 탭 1개만 렌더링
 */
import { renderCard, downloadCardPng, copyCardPngToClipboard, suggestedFileName } from '/vendor/share_card/index.js';
import { mountLineChart } from '/vendor/ui_kit/lineChart.js';
import { mountHarborMap } from './harborMap.js';
import { createGmController } from './gm.js';
import {
  renderSyndicateTab,
  renderAuctionCardHtml,
  bindAuctionEvents,
  renderPawnshopHtml,
  bindPawnshopEvents,
  renderPayphoneHtml,
  bindPayphoneEvents,
} from './noirTabs.js';
import { noirSfx, unlockAudio, isMuted, setMuted } from './noirSound.js';
import { renderNoirDeskTab } from './noirDeskTab.js';

const STORAGE_TOKEN_KEY = 'seonmun_noir_token';
const STORAGE_GM_KEY = 'seonmun_noir_gm_key';
const STORAGE_WORK_KEY = 'seonmun_noir_work_mode';
const STORAGE_GUIDE_SEEN_KEY = 'seonmun_noir_guide_seen_v1';
const STORAGE_PATCH_SEEN_KEY = 'seonmun_noir_patch_seen_v4_pixel_vendetta';
const STORAGE_NOTICE_SEEN_KEY = 'seonmun_noir_notice_seen_id';
let lastSeenKillFeedId = null;
let noirCutinTimer = null;

let ws = null;
let reconnectAttempt = 0;
let reconnectTimer = null;
let clockTimer = null;
let reqSeq = 1;
const pendingReqs = new Map();

let catalog = null;
let state = null;
let activeTab = 'harbor';
let selectedDistrictId = 'hanbing';
let chatChannel = 'sys'; // sys (사건·추격 무전) | rp | dm
let radioFilter = 'all'; // all | chase | crime | rumor
let rpSubChannel = 'rp_all'; // rp_all | rp_dist | rp_side | rp_sect
let pendingRender = false;
let logoTapCount = 0;
let logoTapTimer = null;
let autoPromptedInvite = false;
let travelSyncSentFor = 0;
let harborMapCtrl = null;
let stockChartCtrl = null;
let lastRenderedTab = null;
let apSyncSentFor = 0;
let drawerChannel = 'all';
let drawerRpSub = 'rp_all';
let lastSeenChatCount = 0;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const tabViewport = $('#tabViewport');
const authDialog = $('#authDialog');
const gmAuthDialog = $('#gmAuthDialog');
const gmDialog = $('#gmDialog');
const ticketDialog = $('#ticketDialog');
const shareCardDialog = $('#shareCardDialog');
const duelDialog = $('#duelDialog');
const guideDialog = $('#guideDialog');
const bagDialog = $('#bagDialog');
const patchNoteDialog = $('#patchNoteDialog');
const noticeBoardDialog = $('#noticeBoardDialog');

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtHHMM(ts = Date.now()) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function toast(text, isError = false) {
  const stack = $('#toastStack');
  const el = document.createElement('div');
  el.className = `toast${isError ? ' is-error' : ''}`;
  el.textContent = text;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function getSect(id) {
  return catalog?.sects?.find((s) => s.id === id) || null;
}

function getDistrict(id) {
  return catalog?.districts?.find((d) => d.id === id) || catalog?.districts?.[0] || null;
}

function callRpc(type, payload = {}) {
  return new Promise((resolve) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      resolve({ ok: false, error: '항만 무전 연결 중입니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    const reqId = `r_${reqSeq++}`;
    const timer = setTimeout(() => {
      pendingReqs.delete(reqId);
      resolve({ ok: false, error: '응답 시간이 초과되었습니다.' });
    }, 10_000);
    pendingReqs.set(reqId, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
    ws.send(JSON.stringify({ type, reqId, ...payload }));
  });
}

const gmController = createGmController({
  callRpc,
  toast,
  gmDialog,
  gmBody: $('#gmBody'),
  gmTicketTabBadge: $('#gmTicketTabBadge'),
});

const GUIDE_PAGES = [
  {
    short: '1. 세계관·시즌',
    title: '⚓ 1단계 — 1930년대 동아시아 항구, 백당전선(白糖戰線)',
    bullets: [
      '<strong>《선문야사》 12선문 평행세계 느와르 IF</strong>입니다. 백도 5대 상회 vs 흑도 3대 방파 vs 중립 4대 불가침 길드(백약곡·현천기문·천공각·화후각)가 항구와 <strong>"주어 없는 흰 가루(설탕?)"</strong> 시장을 두고 격돌합니다.',
      '<strong>2주(14일) 시즌 리셋제</strong>로 운영되며, 시즌이 바뀌어도 <strong>계정 · 시즌1 동문 인장 · 누적 훈장 · 명예의 전당</strong>은 영구 보존됩니다.',
      '<strong>행동력(AP)</strong>은 <strong>5분마다 1씩 자동 회복</strong>(상단 전광판·통행패에 실시간 카운트다운 표시)되며, 화후각 카스텔라(1일 2회)로 AP +3을 즉시 보충할 수 있습니다. 시즌 1일차에는 <code>명부·전당</code>에서 이번 시즌 소속 선문을 바꿀 수 있습니다.',
    ],
    tip: '💡 처음 입장하셨다면 항만 해도 상단의 [📋 오늘의 부두 지령 3종]부터 순서대로 깨면 620냥+AP 보너스를 바로 챙길 수 있어요!',
    gotoTab: 'harbor',
    gotoLabel: '항만 해도 보기',
  },
  {
    short: '2. 주식·밀수·유치장',
    title: '📈 2단계 — 백당 주식판 & 불시검문 1시간 유치장',
    bullets: [
      '<code>백당 주식판</code>에서 45초마다 출렁이는 시세 차트를 보고 <strong>쌀 때 매입 → 비쌀 때 매도</strong>하세요. 내 평균매입가와 실시간 손익(%)이 자동 계산됩니다.',
      '<strong>중립 4길드 공방</strong>: 백약곡에서 <code>원당 → 흰 가루(설탕?)</code> 정제, 화후 양과자점에서 <code>흰 가루 + 홍차 → 특제 밀크티 상자</code>로 세탁하면 단속률이 뚝 떨어지고 초고가로 팔립니다!',
      '<strong>🚨 불시검문 주의!</strong> 단속 구역에서 흰 가루(설탕?)를 팔다 걸리면 <em>"카스텔라용 설탕입니다!"</em> 우기다 <strong>실제 시간 1시간 세관 유치장</strong>에 수감됩니다. (보석금 석방 / 동문 구출 / 천공각 위조 통행증으로 회피 가능)',
    ],
    tip: '💡 현천정보국에서 다음 틱 시세 찌라시를 미리 사거나, 1시간 유치장에 갇히면 [📸 머그샷 카드]로 X에 자랑할 수 있습니다!',
    gotoTab: 'market',
    gotoLabel: '백당 주식판으로 이동',
  },
  {
    short: '3. 비무·백약의원·복수',
    title: '⚔️ 3단계 — 1:1 3합 비무 강탈 & 백약의원 입원·피의 빚',
    bullets: [
      '<code>항만 해도</code>에서 2.5D 지도를 클릭해 부두를 이동(15초)하고, <strong>같은 부두에 있는 유저에게 1:1 3합 비무 강탈</strong>을 걸 수 있습니다! (중립 성지 화후각 거리는 불가침)',
      '본편처럼 <strong>작전(상성 +22%) + 3합 초식(선문 비기 포함)</strong>으로 승부합니다. <strong>이기면 상대의 흰 가루·밀크티·은화를 물리적으로 강탈!</strong>',
      '<strong>지면 피떡이 되어 25~40분간 백약의원 입원!</strong> (거래·이동 불가) <strong>백약곡 소속 의원</strong>이 무료 왕진 치료로 즉시 퇴원시켜 줄 수 있으며(의원은 수임료 180냥 획득!), <strong>🩸 피의 빚(2시간 복수 표식)</strong>으로 퇴원 후 <strong>+18% 분노 복수전</strong>을 걸 수 있습니다.',
    ],
    tip: '💡 [조직·암투] 탭에서 "내 방어 비무 3합 덱"을 미리 짜두면 남이 털러 왔을 때 역관광시킬 수 있습니다!',
    gotoTab: 'syndicate',
    gotoLabel: '비무·방어덱 설정하기',
  },
  {
    short: '4. 항쟁·숙청·암투',
    title: '🕵️ 4단계 — 심야 항쟁 · 3분 숙청 재판 · 마피아 암투',
    bullets: [
      '<strong>🔥 심야 항쟁 (15분 전면전)</strong>: 항쟁이 선포된 부두에서는 <strong>비무 AP가 반값(1 AP)</strong>이 되며, 적을 피떡으로 만들 때마다 적 구역 점령도가 <strong>-18% 직격</strong>! 승리 진영 참전자 전원 배당 +350냥!',
      '<strong>⚖️ 심야 숙청 재판 (3분 청문회)</strong>: 같은 진영 내 <strong>이중 스파이(밀정)</strong> 의심자를 3분 실시간 찬반 투표에 회부! 가결 시 은화 25% 몰수 + 백약의원 30분행. 진짜 스파이면 전원 포상, 억울한 동문이면 마녀사냥 내분!',
      '<strong>관우상 의형제 & 배신</strong>: 같은 구역 보너스 +15%·보석금 30% 할인, 단 언제든 <strong>등 뒤에 칼을 꽂고 은화 20% 탈취</strong> 가능! 그 외 <strong>현상수배 · 블라인드 경매 · 익명 공중전화 · 전당포</strong>가 준비돼 있습니다.',
    ],
    tip: '💡 상단 [흑야 속보] 킬피드에서 실시간 비무 후송·항쟁·숙청 재판 상황을 한눈에 볼 수 있습니다!',
    gotoTab: 'syndicate',
    gotoLabel: '조직·암투 본부 열기',
  },
  {
    short: '5. RP 극장·주사위',
    title: '🎭 5단계 — 4종 RP 극장 · /주사위 · 호외 X 공유',
    bullets: [
      '<code>부두 무전</code> 탭 및 우하단 <strong>💬 실시간 채팅</strong> 서랍에서 <strong>광장 / 진영 / 🎭 RP / 📢 알림</strong>으로 깔끔하게 나뉘어 대화할 수 있습니다.',
      '<strong>RP 극장 4단 채널</strong>: <strong>부두전체 RP · 현재 부두(같은 위치) · 진영 RP · 단체(선문) RP</strong>로 세세하게 나눠 몰입할 수 있습니다.',
      '채팅창에 <code>*코트 깃을 세우며 웃는다*</code>처럼 별표로 감싸면 <strong>느와르 지문 이탤릭</strong>으로 표시되고, <code>/주사위</code> (또는 <code>🎲</code> 버튼, <code>/주사위 20 사유</code>)로 <strong>서버 권위 난수 판정</strong>을 굴릴 수 있습니다!',
    ],
    tip: '💡 상단의 [❓ 가이드] 버튼으로 언제든 다시 볼 수 있고, [💼] 버튼은 회사/몰컴용 물류 장부 위장 모드입니다!',
    gotoTab: 'chat',
    gotoLabel: '부두 무전·RP 극장 가기',
  },
];

let guideStepIdx = 0;

function renderGuideDialog() {
  const body = $('#guideBody');
  if (!body) return;
  const page = GUIDE_PAGES[guideStepIdx] || GUIDE_PAGES[0];
  const isFirst = guideStepIdx === 0;
  const isLast = guideStepIdx === GUIDE_PAGES.length - 1;
  body.innerHTML = `
    <div class="guide-steps">
      ${GUIDE_PAGES.map((p, idx) => `
        <button type="button" class="guide-step-pill${idx === guideStepIdx ? ' is-active' : ''}" data-guide-step="${idx}">${p.short}</button>
      `).join('')}
    </div>
    <div class="guide-card">
      <h2>${page.title}</h2>
      <ul class="guide-list">
        ${page.bullets.map((b) => `<li>${b}</li>`).join('')}
      </ul>
      <p class="muted-line" style="margin:4px 0 0;padding:8px 10px;border-radius:6px;background:color-mix(in srgb, var(--amber) 10%, var(--surface))">${page.tip}</p>
    </div>
    <div class="guide-nav">
      <button type="button" id="guidePrevBtn" class="btn-ghost-sm" ${isFirst ? 'disabled' : ''}>← 이전</button>
      <div class="trade-controls">
        <button type="button" id="guideJumpBtn" class="btn-ghost-sm">${page.gotoLabel} ↗</button>
        ${isLast
          ? '<button type="button" id="guideFinishBtn" class="btn-amber-sm">⚓ 이해 완료! 제0부두로 출발</button>'
          : '<button type="button" id="guideNextBtn" class="btn-amber-sm">다음 단계 →</button>'}
      </div>
    </div>
  `;
  body.querySelectorAll('[data-guide-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      guideStepIdx = Number(btn.dataset.guideStep) || 0;
      renderGuideDialog();
    });
  });
  body.querySelector('#guidePrevBtn')?.addEventListener('click', () => {
    if (guideStepIdx > 0) { guideStepIdx -= 1; renderGuideDialog(); }
  });
  body.querySelector('#guideNextBtn')?.addEventListener('click', () => {
    if (guideStepIdx < GUIDE_PAGES.length - 1) { guideStepIdx += 1; renderGuideDialog(); }
  });
  body.querySelector('#guideJumpBtn')?.addEventListener('click', () => {
    localStorage.setItem(STORAGE_GUIDE_SEEN_KEY, '1');
    guideDialog.close();
    switchTab(page.gotoTab);
  });
  body.querySelector('#guideFinishBtn')?.addEventListener('click', () => {
    localStorage.setItem(STORAGE_GUIDE_SEEN_KEY, '1');
    guideDialog.close();
    toast('⚓ 환영합니다! 오늘의 부두 지령 3종부터 시작해 보세요!');
  });
}

function openGuideModal(step = 0) {
  guideStepIdx = step;
  renderGuideDialog();
  if (!guideDialog.open) guideDialog.showModal();
}

const USABLE_GEAR_IDS = new Set(['hwahu_castella', 'baekyak_tonic', 'wiretap_report']);

function getMyTotalBagCount(me) {
  if (!me) return 0;
  const invSum = Object.values(me.inventory || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  const gearSum = Object.values(me.gear || {}).reduce((a, b) => a + (Number(b) || 0), 0);
  return invSum + gearSum;
}

function renderBagDialog() {
  const body = $('#bagDialogBody');
  if (!body || !state?.me || !catalog) return;
  const me = state.me;
  const prices = state.market?.prices || {};
  const ownedGoods = (catalog.commodities || [])
    .map((c) => {
      const qty = Number(me.inventory?.[c.id] || 0);
      const curPrice = Number(prices[c.id] || c.basePrice || 0);
      const avg = Number(me.avgCosts?.[c.id] || 0);
      const pnlPct = avg > 0 ? Math.round(((curPrice - avg) / avg) * 100) : null;
      return { ...c, qty, curPrice, avg, totalVal: qty * curPrice, pnlPct };
    })
    .filter((x) => x.qty > 0);
  const totalGoodsVal = ownedGoods.reduce((sum, g) => sum + g.totalVal, 0);

  const ownedGear = (catalog.gear || [])
    .map((g) => ({ ...g, qty: Number(me.gear?.[g.id] || 0), usable: USABLE_GEAR_IDS.has(g.id) }))
    .filter((g) => g.qty > 0);

  body.innerHTML = `
    <div class="pipe-row" style="padding:10px 14px">
      <span>보유 은화: <strong>${me.silver.toLocaleString()}냥</strong></span>
      <span>화물 추정 평가액: <strong style="color:var(--amber)">${totalGoodsVal.toLocaleString()}냥</strong></span>
      <span>행동력: <strong>${me.ap}/${me.maxAp}</strong></span>
    </div>

    <div class="gm-card">
      <div class="section-head" style="margin-bottom:8px">
        <h3>📦 보유 밀수 화물 (${ownedGoods.reduce((a, b) => a + b.qty, 0)}개)</h3>
        <button type="button" id="bagGoMarketBtn" class="btn-amber-sm">백당 주식판 매도 ↗</button>
      </div>
      ${ownedGoods.length ? `
        <div class="commodity-list">
          ${ownedGoods.map((g) => `
            <div class="commodity-row">
              <div class="commodity-with-icon">
                <img class="pixel-icon-sm" src="/assets/pixel/icons/${encodeURIComponent(g.id)}.png" alt="${esc(g.name)}" loading="lazy">
                <div class="commodity-info">
                  <strong>${esc(g.name)} × ${g.qty}개</strong>
                  <span class="sub">현재가 ${g.curPrice.toLocaleString()}냥 · 평가액 ${g.totalVal.toLocaleString()}냥${g.avg > 0 ? ` · 평단가 ${g.avg.toLocaleString()}냥 (${g.pnlPct >= 0 ? `+${g.pnlPct}%` : `${g.pnlPct}%`})` : ''}</span>
                </div>
              </div>
              <strong class="price-tag">${g.totalVal.toLocaleString()}냥</strong>
            </div>
          `).join('')}
        </div>
      ` : '<p class="muted-line" style="margin:0">보유 중인 밀수 화물이 없습니다. [백당 주식판]에서 시세를 보고 매입해 보세요!</p>'}
    </div>

    <div class="gm-card">
      <div class="section-head" style="margin-bottom:8px">
        <h3>🧰 특수 장비 · 소모품 (${ownedGear.reduce((a, b) => a + b.qty, 0)}개)</h3>
        <button type="button" id="bagGoOrdersBtn" class="btn-ghost-sm">공방·암시장 ↗</button>
      </div>
      ${ownedGear.length ? `
        <div class="commodity-list">
          ${ownedGear.map((g) => `
            <div class="commodity-row">
              <div class="commodity-info">
                <strong>${esc(g.name)} × ${g.qty}개</strong>
                <span class="sub">${esc(g.desc)}</span>
              </div>
              ${g.usable
                ? `<button type="button" class="btn-amber-sm" data-bag-use="${g.id}">사용</button>`
                : '<small class="muted-line">자동 발동</small>'}
            </div>
          `).join('')}
        </div>
      ` : '<p class="muted-line" style="margin:0">보유 중인 특수 장비가 없습니다. [백당 주식판] 하단 중립 4길드 공방에서 제작할 수 있습니다.</p>'}
    </div>
  `;

  body.querySelector('#bagGoMarketBtn')?.addEventListener('click', () => {
    bagDialog.close();
    switchTab('market');
  });
  body.querySelector('#bagGoOrdersBtn')?.addEventListener('click', () => {
    bagDialog.close();
    switchTab('orders');
  });
  body.querySelectorAll('[data-bag-use]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('item.use', { itemId: btn.dataset.bagUse });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
}

function openBagModal() {
  if (!state?.me) return openAuthModal('login');
  renderBagDialog();
  if (!bagDialog.open) bagDialog.showModal();
}

function maybeShowFirstGuide() {
  if (!state?.me) return;
  if (localStorage.getItem(STORAGE_GUIDE_SEEN_KEY) !== '1') {
    localStorage.setItem(STORAGE_GUIDE_SEEN_KEY, '1');
    openGuideModal(0);
    return;
  }
  maybeShowPatchNotes();
}

function openPatchNoteModal() {
  if (!patchNoteDialog) return;
  try { localStorage.setItem(STORAGE_PATCH_SEEN_KEY, '1'); } catch {}
  if (!patchNoteDialog.open) patchNoteDialog.showModal();
}

function maybeShowPatchNotes() {
  if (!patchNoteDialog || !state?.me) return;
  if (document.querySelector('dialog[open]')) return;
  try {
    if (localStorage.getItem(STORAGE_PATCH_SEEN_KEY) === '1') return;
    localStorage.setItem(STORAGE_PATCH_SEEN_KEY, '1');
  } catch { return; }
  patchNoteDialog.showModal();
}

function getLatestAnnouncementKey() {
  const popupKey = state?.config?.latestPopupAnnouncementId || '';
  if (popupKey) return popupKey;
  const first = (state?.announcements || [])[0];
  return first ? `${first.id}:${first.updatedAt || first.createdAt || 0}` : '';
}

function updateNoticeUnreadBadge() {
  const dot = $('#noticeUnreadDot');
  if (!dot) return;
  const key = getLatestAnnouncementKey();
  if (!key) {
    dot.classList.add('hidden');
    return;
  }
  let seen = '';
  try { seen = localStorage.getItem(STORAGE_NOTICE_SEEN_KEY) || ''; } catch {}
  dot.classList.toggle('hidden', seen === key);
}

function renderNoticeBoard() {
  const body = $('#noticeBoardBody');
  const writeBtn = $('#noticeWriteGmBtn');
  if (!body) return;
  if (writeBtn) writeBtn.classList.toggle('hidden', !state?.isGm);
  const list = state?.announcements || [];
  if (!list.length) {
    body.innerHTML = `
      <div class="gm-card">
        <p class="muted-line" style="margin:0">등록된 운영자 전체 공지사항이 아직 없습니다.</p>
        ${state?.isGm ? '<p class="muted-line" style="margin:6px 0 0">우상단 <strong>[✏️ 공지 작성 (GM)]</strong> 또는 <strong>GM 관제센터 → ① 현황·시즌</strong>에서 큰 공지를 바로 작성할 수 있습니다!</p>' : ''}
      </div>
    `;
    return;
  }
  body.innerHTML = list.map((a, idx) => {
    const dt = new Date(a.updatedAt || a.createdAt || Date.now());
    const dateStr = `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
    return `
      <article class="gm-card" style="${idx === 0 ? 'border-color:color-mix(in srgb, var(--amber) 55%, var(--border))' : ''}">
        <div class="section-head" style="margin-bottom:8px">
          <h2 style="margin:0;font-size:1.15rem;color:${idx === 0 ? 'var(--amber)' : 'var(--text)'}">${a.pinned ? '📌 ' : ''}${esc(a.title)}</h2>
          <span class="muted-line">${esc(a.authorName || '운영진')} · ${dateStr}${a.updatedAt && a.updatedAt !== a.createdAt ? ' (수정됨)' : ''}</span>
        </div>
        <div style="white-space:pre-wrap;line-height:1.72;font-size:1rem;word-break:break-word">${esc(a.body)}</div>
      </article>
    `;
  }).join('') + `
    <div style="display:flex;justify-content:flex-end;margin-top:4px">
      <button type="button" id="noticeBoardConfirmBtn" class="btn-amber">확인</button>
    </div>
  `;
  body.querySelector('#noticeBoardConfirmBtn')?.addEventListener('click', () => noticeBoardDialog?.close());
}

function openNoticeBoardModal() {
  if (!noticeBoardDialog) return;
  const key = getLatestAnnouncementKey();
  if (key) {
    try { localStorage.setItem(STORAGE_NOTICE_SEEN_KEY, key); } catch {}
  }
  updateNoticeUnreadBadge();
  renderNoticeBoard();
  if (!noticeBoardDialog.open) noticeBoardDialog.showModal();
}

function maybeShowLatestAnnouncementPopup() {
  updateNoticeUnreadBadge();
  const popupKey = state?.config?.latestPopupAnnouncementId || '';
  if (!popupKey || !noticeBoardDialog || !(state?.announcements || []).length) return;
  let seen = '';
  try { seen = localStorage.getItem(STORAGE_NOTICE_SEEN_KEY) || ''; } catch {}
  if (seen === popupKey) return;
  // GM 관제센터가 열려 있는 동안(본인이 방금 작성한 직후)에는 방해하지 않고 뱃지만 갱신
  if (gmDialog?.open || authDialog?.open) return;
  try { localStorage.setItem(STORAGE_NOTICE_SEEN_KEY, popupKey); } catch {}
  updateNoticeUnreadBadge();
  renderNoticeBoard();
  if (!noticeBoardDialog.open) noticeBoardDialog.showModal();
}

/* ---------------- Modern Web Guidance: light-dismiss fallback & dark mode ---------------- */
function initDialogs() {
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => btn.closest('dialog')?.close());
  });
  // 닫힌 로그인/GM 모달의 password input을 비활성화해 채팅창에 브라우저 비밀번호 팝업이 뜨는 버그 원천 차단
  [authDialog, gmAuthDialog].forEach((dlg) => {
    dlg?.addEventListener('close', () => {
      dlg.querySelectorAll('input[type="password"], input[name="username"]').forEach((inp) => { inp.disabled = true; });
    });
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e, dlg) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dlg of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dlg.addEventListener('pointerdown', (e) => { pressedOutside = outside(e, dlg); });
      dlg.addEventListener('pointerup', (e) => { if (pressedOutside && outside(e, dlg)) dlg.close(); });
    }
  }
}

function initThemeAndWorkMode() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  $('#themeToggleBtn').addEventListener('click', () => {
    const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const stored = localStorage.getItem('color-scheme');
    const currentlyDark = stored ? stored === 'dark' : meta.content === 'dark' || sysDark;
    const target = currentlyDark ? 'light' : 'dark';
    localStorage.setItem('color-scheme', target);
    meta.content = target;
    toast(target === 'dark' ? '심야 항만 다크 모드로 전환했습니다.' : '활판 신문지 라이트 모드로 전환했습니다.');
  });

  const fontScaleBtn = $('#fontScaleBtn');
  if (fontScaleBtn) {
    const scales = [
      { id: 'normal', label: '가', toast: '글자 크기: 보통 (16px)' },
      { id: 'large', label: '가+', toast: '글자 크기: 크게 (노안 친화 18px)' },
      { id: 'xlarge', label: '가++', toast: '글자 크기: 아주 크게 (20px)' },
    ];
    const applyFontScale = (scaleId) => {
      const idx = Math.max(0, scales.findIndex((s) => s.id === scaleId));
      const cur = scales[idx];
      if (cur.id === 'normal') delete document.documentElement.dataset.fontScale;
      else document.documentElement.dataset.fontScale = cur.id;
      fontScaleBtn.textContent = cur.label;
      fontScaleBtn.classList.toggle('is-on', cur.id !== 'normal');
      try { localStorage.setItem('seonmun_noir_font_scale', cur.id); } catch {}
      return cur;
    };
    applyFontScale(localStorage.getItem('seonmun_noir_font_scale') || 'normal');
    fontScaleBtn.addEventListener('click', () => {
      const curId = document.documentElement.dataset.fontScale || 'normal';
      const idx = scales.findIndex((s) => s.id === curId);
      const next = applyFontScale(scales[(idx + 1) % scales.length].id);
      toast(next.toast);
    });
  }

  const soundBtn = $('#soundToggleBtn');
  if (soundBtn) {
    soundBtn.textContent = isMuted() ? '🔇' : '🔊';
    soundBtn.addEventListener('click', () => {
      unlockAudio();
      const next = !isMuted();
      setMuted(next);
      soundBtn.textContent = next ? '🔇' : '🔊';
      if (!next) noirSfx.typewriter();
      toast(next ? '느와르 효과음을 음소거했습니다.' : '느와르 효과음을 켰습니다.');
    });
  }
  window.addEventListener('pointerdown', unlockAudio, { once: true });
  window.addEventListener('keydown', unlockAudio, { once: true });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'dark';
    }
  });

  const workBtn = $('#workModeBtn');
  const applyWork = (on) => {
    document.documentElement.dataset.workMode = on ? '1' : '0';
    workBtn.classList.toggle('is-on', on);
  };
  applyWork(localStorage.getItem(STORAGE_WORK_KEY) === '1');
  workBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.workMode !== '1';
    localStorage.setItem(STORAGE_WORK_KEY, next ? '1' : '0');
    applyWork(next);
    toast(next ? '회사 웹 모드(물류 장부 위장) ON' : '야간 항만 모드 복귀');
  });
}

/* ---------------- 시계 & 이동 카운트다운 ---------------- */
function fmtMMSS(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function tickClockAndTravel() {
  if (document.hidden) return;
  const now = Date.now();
  const el = $('#headerClock');
  if (el) el.textContent = fmtHHMM(now);

  const tr = state?.me?.travel;
  if (tr) {
    const remainSec = Math.max(0, Math.ceil((tr.arriveAt - now) / 1000));
    const v = $('#voyageCountdown');
    if (v) v.textContent = remainSec > 0 ? `${remainSec}초 후 입항` : '입항 확인 중…';
    if (remainSec <= 0 && travelSyncSentFor !== tr.arriveAt) {
      travelSyncSentFor = tr.arriveAt;
      callRpc('travel.sync');
    }
  }

  const jailUntil = state?.me?.detainedUntil || 0;
  const jailEl = $('#myJailCountdown');
  if (jailEl && jailUntil > now) {
    jailEl.textContent = fmtMMSS(jailUntil - now);
  }

  const hospUntil = state?.me?.hospitalUntil || 0;
  const hospEl = $('#myHospCountdown');
  if (hospEl && hospUntil > now) {
    hospEl.textContent = fmtMMSS(hospUntil - now);
  }

  const turfEnd = state?.noir?.turfWar?.endsAt || 0;
  const turfEl = $('#turfCountdown');
  if (turfEl && turfEnd > now) {
    turfEl.textContent = fmtMMSS(turfEnd - now);
  }

  const mySide = state?.me?.side;
  const purgeEnd = (mySide === 'baek' || mySide === 'heuk') ? (state?.noir?.purgeTrials?.[mySide]?.endsAt || 0) : 0;
  const purgeEl = $('#purgeCountdown');
  if (purgeEl && purgeEnd > now) {
    purgeEl.textContent = fmtMMSS(purgeEnd - now);
  }

  // 행동력(AP) 다음 회복 카운트다운 (상단 전광판 + 통행패 동시 갱신, 0초 시 자동 동기화)
  const me = state?.me;
  if (me) {
    const nextApAt = me.nextApAt || 0;
    const remainMs = nextApAt > now ? nextApAt - now : 0;
    const tkAp = $('#tkAp');
    if (tkAp) {
      tkAp.textContent = nextApAt > 0 && me.ap < me.maxAp
        ? `${me.ap}/${me.maxAp} (+1 ${fmtMMSS(remainMs)})`
        : `${me.ap}/${me.maxAp} MAX`;
    }
    const passAp = $('#passApTimer');
    if (passAp) {
      passAp.textContent = nextApAt > 0 && me.ap < me.maxAp
        ? `+1까지 ${fmtMMSS(remainMs)}`
        : `MAX · ${me.apRegenMinutes || 5}분당 +1`;
    }
    if (nextApAt > 0 && me.ap < me.maxAp && remainMs <= 0 && apSyncSentFor !== nextApAt) {
      apSyncSentFor = nextApAt;
      callRpc('travel.sync');
    }
  }
}

function startClock() {
  if (clockTimer) return;
  tickClockAndTravel();
  clockTimer = setInterval(tickClockAndTravel, 1000);
}

/* ---------------- WebSocket ---------------- */
function connectWs() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  $('#wsStatusText').textContent = '항만 무전 연결 중…';
  const socket = new WebSocket(`${proto}//${location.host}/ws`);
  ws = socket;

  socket.addEventListener('open', async () => {
    reconnectAttempt = 0;
    $('#wsStatusText').textContent = '항만 무전 실시간 연결됨';
    const token = localStorage.getItem(STORAGE_TOKEN_KEY) || '';
    const adminKey = localStorage.getItem(STORAGE_GM_KEY) || '';
    const hello = await callRpc('auth.hello', { token, adminKey });
    if (token && !hello.authed) localStorage.removeItem(STORAGE_TOKEN_KEY);
    if (adminKey && !hello.isGm) localStorage.removeItem(STORAGE_GM_KEY);

    // 본편(시즌1/시즌2) 1클릭 SSO 점프 토큰(?sso=...) 자동 무가입 로그인
    const ssoToken = new URLSearchParams(location.search).get('sso');
    if (ssoToken) {
      history.replaceState({}, '', location.pathname);
      const ssoRes = await callRpc('auth.sso', { ssoToken });
      if (ssoRes.ok && ssoRes.token) {
        localStorage.setItem(STORAGE_TOKEN_KEY, ssoRes.token);
        toast('🏮 선문야사 본편 연동으로 자동 입장했습니다!');
      } else {
        toast(ssoRes.error || 'SSO 자동 입장 실패', true);
      }
    }
    checkUrlGmEntry();
  });

  socket.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.type === 'connected') {
      const prevMe = state?.me || null;
      catalog = msg.catalog;
      state = msg.state;
      if (!state.me && prevMe && localStorage.getItem(STORAGE_TOKEN_KEY)) {
        state.me = prevMe;
      }
      populateSectSelects();
      scheduleRender();
      maybeOpenInviteModal();
      return;
    }
    if (msg.type === 'presence') {
      if (state) state.online = msg.online;
      $('#presencePill').textContent = `접속 ${msg.online}`;
      return;
    }
    if (msg.type === 'chat_append' && msg.msg) {
      if (state) {
        if (!Array.isArray(state.chat)) state.chat = [];
        if (!state.chat.some((c) => c.id === msg.msg.id)) {
          state.chat.push(msg.msg);
          if (state.chat.length > 240) state.chat.splice(0, state.chat.length - 240);
        }
        // 지도/차트 재렌더 없이 채팅 영역만 초경량 부분 갱신!
        if (!document.hidden) {
          renderChatDrawer();
          if (activeTab === 'chat') renderChatTab();
        } else {
          pendingRender = true;
        }
      }
      return;
    }
    if (msg.type === 'chat_update' && msg.chatId) {
      if (state?.chat) {
        const target = state.chat.find((c) => c.id === msg.chatId);
        if (target) {
          target.text = msg.text;
          target.editedAt = msg.editedAt || Date.now();
          if (!document.hidden) {
            renderChatDrawer();
            if (activeTab === 'chat') renderChatTab();
          } else {
            pendingRender = true;
          }
        }
      }
      return;
    }
    if (msg.type === 'chat_delete' && msg.chatId) {
      if (state?.chat) {
        state.chat = state.chat.filter((c) => c.id !== msg.chatId);
        if (!document.hidden) {
          renderChatDrawer();
          if (activeTab === 'chat') renderChatTab();
        } else {
          pendingRender = true;
        }
      }
      return;
    }
    if (msg.type === 'market_tick' && msg.market) {
      if (state) {
        state.market = msg.market;
        if (msg.serverNow) state.serverNow = msg.serverNow;
        if (!document.hidden) {
          renderHeaderAndTicker();
          if (activeTab === 'market') renderMarketTab();
          else if (activeTab === 'harbor' && harborMapCtrl) {
            harborMapCtrl.update({ state, selectedDistrictId });
          }
        } else {
          pendingRender = true;
        }
      }
      return;
    }
    if (msg.type === 'state') {
      state = msg.state;
      scheduleRender();
      maybeOpenInviteModal();
      maybeShowLatestAnnouncementPopup();
      if (state?.me) maybeShowFirstGuide();
      return;
    }
    if (msg.type === 'reply' && msg.reqId && pendingReqs.has(msg.reqId)) {
      const fn = pendingReqs.get(msg.reqId);
      pendingReqs.delete(msg.reqId);
      fn(msg);
      return;
    }
    if (msg.type === 'toast') toast(msg.text, msg.level === 'error');
  });

  socket.addEventListener('close', () => {
    ws = null;
    for (const [, fn] of pendingReqs) fn({ ok: false, error: '연결이 끊어졌습니다.' });
    pendingReqs.clear();
    if (document.hidden) {
      $('#wsStatusText').textContent = '백그라운드 절전 중';
      return;
    }
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const base = Math.min(25_000, 1000 * Math.pow(1.7, reconnectAttempt));
  const jitter = Math.random() * 700;
  reconnectAttempt += 1;
  $('#wsStatusText').textContent = `재연결 대기 (${Math.round((base + jitter) / 1000)}초)…`;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!document.hidden) connectWs();
  }, base + jitter);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (!ws || ws.readyState === WebSocket.CLOSED) connectWs();
    tickClockAndTravel();
    if (pendingRender) {
      pendingRender = false;
      renderAll();
    }
  }
});

function scheduleRender() {
  if (document.hidden) {
    pendingRender = true;
    return;
  }
  renderAll();
}

function maybeOpenInviteModal() {
  if (autoPromptedInvite || !state) return;
  const hasSavedToken = Boolean(localStorage.getItem(STORAGE_TOKEN_KEY));
  if (state.config?.inviteOnly && !state.me && !hasSavedToken && !authDialog.open) {
    autoPromptedInvite = true;
    openAuthModal('register');
  }
}

/* ---------------- GM 비밀 진입 ---------------- */
function openGmEntry() {
  if (state?.isGm) gmController.open();
  else {
    $('#gmAuthError').classList.add('hidden');
    gmAuthDialog.querySelectorAll('input[type="password"]').forEach((inp) => { inp.disabled = false; });
    if (!gmAuthDialog.open) gmAuthDialog.showModal();
  }
}

function checkUrlGmEntry() {
  const params = new URLSearchParams(location.search);
  if (params.get('gm') === '1') {
    history.replaceState({}, '', location.pathname);
    openGmEntry();
  }
}

function initSecretGmTriggers() {
  $('#brandLogoBtn').addEventListener('click', () => {
    logoTapCount += 1;
    clearTimeout(logoTapTimer);
    if (logoTapCount >= 5) {
      logoTapCount = 0;
      openGmEntry();
      return;
    }
    logoTapTimer = setTimeout(() => { logoTapCount = 0; }, 1600);
  });

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'G' || e.key === 'g')) {
      e.preventDefault();
      openGmEntry();
    }
  });

  $('#gmOpenBtn').addEventListener('click', async () => {
    if (!state?.isGm && catalog && !catalog.isPublicServer) {
      // 로컬 개발 서버에서는 1클릭 즉시 GM 관제센터 오픈
      await callRpc('gm.auth', { adminKey: 'local-dev' });
    }
    if (state?.isGm || (catalog && !catalog.isPublicServer)) gmController.open();
    else openGmEntry();
  });
  $('#gmLogoutBtn').addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_GM_KEY);
    await callRpc('gm.logout');
    gmDialog.close();
    toast('운영자 권한을 잠갔습니다.');
  });

  $('#gmAuthForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const key = String(new FormData(form).get('adminKey') || '').trim();
    const res = await callRpc('gm.auth', { adminKey: key });
    if (!res.ok) {
      $('#gmAuthError').textContent = res.error || '인증 실패';
      $('#gmAuthError').classList.remove('hidden');
      return;
    }
    localStorage.setItem(STORAGE_GM_KEY, key);
    gmAuthDialog.close();
    form?.reset();
    toast('운영 관제센터 인증 완료!');
    gmController.open();
  });
}

/* ---------------- 인증 모달 ---------------- */
function populateSectSelects() {
  if (!catalog) return;
  const groups = [
    { side: 'baek', label: '백도 연합 (5대 명문 상회)' },
    { side: 'heuk', label: '흑도 연합 (3대 뒷골목 방파)' },
    { side: 'neutral', label: '중립 4대 불가침 길드' },
  ];
  const optsHtml = groups
    .map((g) => {
      const items = catalog.sects
        .filter((s) => s.side === g.side)
        .map((s) => `<option value="${s.id}">${s.name} · ${s.noirName} (${s.perk})</option>`)
        .join('');
      return `<optgroup label="${g.label}">${items}</optgroup>`;
    })
    .join('');

  $('#registerSectSelect').innerHTML = optsHtml;
  $('#legacySectSelect').innerHTML = `<option value="">선택 안 함</option>${optsHtml}`;
}

function openAuthModal(mode = 'login') {
  const s1Only = Boolean(state?.config?.s1Only);
  const isReg = !s1Only && mode === 'register';
  $('#authModeTabs')?.classList.toggle('hidden', s1Only);
  $('#s1AuthBanner')?.classList.toggle('hidden', !s1Only);
  $('#loginForm').classList.toggle('hidden', isReg);
  $('#registerForm').classList.toggle('hidden', !isReg);
  const submitBtn = $('#loginSubmitBtn');
  if (submitBtn) submitBtn.textContent = s1Only ? '🏮 시즌 1 계정으로 바로 입장' : '로그인하고 항만 입장';
  $$('[data-auth-mode]').forEach((b) => b.classList.toggle('is-active', b.dataset.authMode === (isReg ? 'register' : 'login')));
  $('#inviteFieldWrap').classList.toggle('hidden', !state?.config?.inviteOnly);
  $('#loginError').classList.add('hidden');
  $('#registerError').classList.add('hidden');
  authDialog.querySelectorAll('input[type="password"], input[name="username"]').forEach((inp) => { inp.disabled = false; });
  if (!authDialog.open) authDialog.showModal();
}

function initAuthForms() {
  $$('[data-auth-mode]').forEach((btn) => {
    btn.addEventListener('click', () => openAuthModal(btn.dataset.authMode));
  });

  $('#authBtn').addEventListener('click', () => {
    if (state?.me) switchTab('hall');
    else if (state?.config?.s1Only) openAuthModal('login');
    else openAuthModal(state?.config?.inviteOnly ? 'register' : 'login');
  });

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('auth.login', { username: fd.get('username'), password: fd.get('password') });
    if (!res.ok) {
      $('#loginError').textContent = res.error;
      $('#loginError').classList.remove('hidden');
      return;
    }
    localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
    authDialog.close();
    form?.reset();
    toast(res.provisionedFromS1 ? '🏮 선문야사 시즌 1 동문 확인 완료! 기존 도호·선문으로 즉시 합류했습니다.' : '제0부두에 입항했습니다.');
  });

  $('#registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('auth.register', {
      inviteCode: fd.get('inviteCode'),
      username: fd.get('username'),
      displayName: fd.get('displayName'),
      password: fd.get('password'),
      sectId: fd.get('sectId'),
      legacyS1Name: fd.get('legacyS1Name'),
      legacyS1SectId: fd.get('legacyS1SectId'),
    });
    if (!res.ok) {
      $('#registerError').textContent = res.error;
      $('#registerError').classList.remove('hidden');
      return;
    }
    localStorage.setItem(STORAGE_TOKEN_KEY, res.token);
    authDialog.close();
    form?.reset();
    toast('가입 완료! 백당전선에 합류했습니다.');
  });

  $('#ticketBtn').addEventListener('click', () => {
    if (!ticketDialog.open) ticketDialog.showModal();
  });

  $('#noticeBoardBtn')?.addEventListener('click', () => openNoticeBoardModal());
  $('#noticeWriteGmBtn')?.addEventListener('click', () => {
    noticeBoardDialog?.close();
    $('#gmOpenBtn')?.click();
  });
  $('#patchNoteBtn')?.addEventListener('click', () => openPatchNoteModal());
  $('#patchNoteConfirmBtn')?.addEventListener('click', () => patchNoteDialog?.close());
  $('#guideBtn')?.addEventListener('click', () => openGuideModal(0));
  $('#bagBtn')?.addEventListener('click', () => openBagModal());

  $('#ticketForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('ticket.submit', {
      category: fd.get('category'),
      title: fd.get('title'),
      body: fd.get('body'),
    });
    if (!res.ok) return toast(res.error, true);
    ticketDialog.close();
    form?.reset();
    toast(res.message);
  });

  $('#openSeasonSectBtn').addEventListener('click', () => switchTab('hall'));
}

/* ---------------- 호외 · 머그샷 · 입원증 · 비무전보 PNG 공유 카드 ---------------- */
async function openShareCard(opts = null) {
  const payload = typeof opts === 'string' ? { articleId: opts, mode: 'news' } : (opts || {});
  const res = await callRpc('card.get', payload);
  if (!res.ok || !res.card) return toast(res.error || '공유 카드를 불러오지 못했습니다.', true);
  if (!shareCardDialog.open) shareCardDialog.showModal();
  const canvas = $('#shareCardCanvas');
  await renderCard(res.card.templateId, res.card.data, { size: 'landscape', canvas });
  const prefix = payload.mode === 'mugshot' ? '머그샷' : payload.mode === 'hospital' ? '백약의원' : payload.mode === 'duel' ? '비무전보' : '흑야판';
  $('#downloadCardBtn').onclick = () => {
    const name = suggestedFileName(res.card.templateId, { w: 1200, h: 675 }, `S${state?.season?.number || 1}_${prefix}`);
    downloadCardPng(canvas, name);
    toast(`《선문야사: 흑야 IF》 ${prefix} PNG를 저장했습니다.`);
  };
  $('#copyCardBtn').onclick = async () => {
    const copied = await copyCardPngToClipboard(canvas);
    toast(copied.ok ? '클립보드에 이미지를 복사했습니다! X/카톡에 바로 붙여넣어 보세요.' : copied.reason, !copied.ok);
  };
  const tweetBtn = $('#tweetCardBtn');
  if (tweetBtn) {
    tweetBtn.onclick = () => {
      const shareText = `${res.card.tweetText || `《선문야사: 흑야 IF》 ${res.card.data?.headline || ''}`}\n${location.origin}`;
      const intentUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
      window.open(intentUrl, '_blank', 'noopener,noreferrer');
      toast('X 공유 창을 열었습니다! PNG 저장/복사 후 이미지를 첨부해 보세요.');
    };
  }
}

/** 채팅·RP 지문 서식 안전 변환 (*지문* -> 기울임, XSS 차단) */
function formatChatHtml(text, isDice = false) {
  const safe = esc(text);
  if (isDice) return `<strong>${safe}</strong>`;
  return safe.replace(/\*([^*\n]{1,120})\*/g, '<em class="rp-action">$1</em>');
}

function compressAvatarFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('이미지 형식이 올바르지 않습니다.'));
      img.onload = () => {
        const cv = document.createElement('canvas');
        cv.width = 192;
        cv.height = 192;
        const ctx = cv.getContext('2d');
        const side = Math.min(img.width, img.height);
        ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 192, 192);
        resolve(cv.toDataURL('image/jpeg', 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------------- 1:1 뒷골목 3합 비무 강탈전 모달 ---------------- */
function openDuelModal(targetUserId) {
  if (!state?.me || !catalog) return openAuthModal('login');
  const target = (state.roster || []).find((u) => u.id === targetUserId);
  if (!target) return toast('결투 대상을 찾을 수 없습니다.', true);
  const me = state.me;
  const mySig = catalog.sectDuelSigs?.[me.sectId] || '선문 비기';
  const tactics = catalog.duelTactics || [];
  const moves = catalog.duelMoves || [];
  const saved = me.duelLoadout || { tactic: 'rush', slots: ['strike', 'sig', 'guard'] };

  const moveOpts = (selected) =>
    moves
      .map((m) => `<option value="${m.id}" ${selected === m.id ? 'selected' : ''}>${m.id === 'sig' ? `★ ${mySig}` : m.name} — ${m.desc}</option>`)
      .join('');

  const body = $('#duelDialogBody');
  body.innerHTML = `
    <div class="pipe-row" style="padding:12px 14px">
      <span><strong>${esc(me.displayName)}</strong> (${esc(me.sectName)})</span>
      <strong style="color:var(--amber)">⚔️ VS ⚔️</strong>
      <span><strong>${esc(target.displayName)}</strong> (${esc(target.sectName)})</span>
    </div>
    <p class="muted-line" style="margin:0">
      본편 비무처럼 <strong>작전 1개 + 3합 초식</strong>을 조합해 1:1로 붙습니다!
      이기면 상대의 <strong>흰 가루(설탕?)·밀크티·은화</strong>를 물리적으로 빼앗고, 지면 합의금 100냥을 뜯기고 입원합니다. (선문 비기는 3합 중 1회 적용)
    </p>
    <form id="duelLaunchForm" class="stack-form">
      <label class="field">
        <span>작전 선택 (상성 우세 시 위력 +22%)</span>
        <select name="tactic">
          ${tactics.map((t) => `<option value="${t.id}" ${saved.tactic === t.id ? 'selected' : ''}>${esc(t.name)} — ${esc(t.desc)}</option>`).join('')}
        </select>
      </label>
      <div class="field-row field-row-3">
        <label class="field"><span>1합 초식</span><select name="slot0">${moveOpts(saved.slots?.[0] || 'strike')}</select></label>
        <label class="field"><span>2합 초식</span><select name="slot1">${moveOpts(saved.slots?.[1] || 'sig')}</select></label>
        <label class="field"><span>3합 초식</span><select name="slot2">${moveOpts(saved.slots?.[2] || 'guard')}</select></label>
      </div>
      <button type="submit" class="btn-amber full">⚔️ 1:1 비무 강탈 개시! (AP 2 소모)</button>
    </form>
    <div id="duelResultArea"></div>
  `;

  body.querySelector('#duelLaunchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('rob.player', {
      targetUserId,
      tactic: fd.get('tactic'),
      slots: [fd.get('slot0'), fd.get('slot1'), fd.get('slot2')],
    });
    toast(res.ok ? res.message : res.error, !res.ok || !res.success);
    if (!res.ok || !res.duelReport) return;

    const r = res.duelReport;
    const resArea = body.querySelector('#duelResultArea');
    resArea.innerHTML = `
      <div class="panel" style="background:var(--surface-2);margin-top:6px">
        <div class="section-head">
          <h3>${r.attackerWon ? `🏆 비무 승리! 전리품 [${esc(r.lootDesc)}] 강탈!` : '💥 비무 패배 — 상대 역공에 밀려 후퇴!'}</h3>
          <span class="muted-line">${esc(r.tacticEdge)}</span>
        </div>
        <div class="pipe-row" style="margin-bottom:8px">
          <span>${esc(r.attacker.name)} (${esc(r.attacker.tactic)})${r.attacker.kitUsed ? ' 🛡️호신구' : ''} — 기혈 <strong>${r.attacker.endHp}/${r.attacker.maxHp}</strong></span>
          <span>${esc(r.defender.name)} (${esc(r.defender.tactic)})${r.defender.kitUsed ? ' 🛡️호신구' : ''} — 기혈 <strong>${r.defender.endHp}/${r.defender.maxHp}</strong></span>
        </div>
        <div class="commodity-list">
          ${r.rounds.map((rd) => `
            <div class="chat-msg">
              <strong>${rd.round}합</strong> ·
              <span>${esc(r.attacker.name)}의 <strong>${esc(rd.atkMove)}</strong> (${rd.dmgToDef} 피해${rd.atkCrit ? ' 🔥치명!' : ''})</span>
              ↔
              <span>${esc(r.defender.name)}의 <strong>${esc(rd.defMove)}</strong> (${rd.dmgToAtk} 반격${rd.defCrit ? ' 🔥치명!' : ''})</span>
              <span class="muted-line" style="display:block;font-size:12px">남은 기혈: ${rd.atkHp} vs ${rd.defHp}</span>
            </div>
          `).join('')}
        </div>
        <div style="margin-top:10px;display:flex;justify-content:flex-end">
          <button type="button" id="shareDuelCardBtn" class="btn-amber-sm">📸 비무 전보 카드 저장 · X 공유</button>
        </div>
      </div>
    `;
    resArea.querySelector('#shareDuelCardBtn')?.addEventListener('click', () => {
      openShareCard({
        mode: 'duel',
        summary: {
          won: r.attackerWon,
          opponentName: r.defender.name,
          message: res.message,
        },
      });
    });
  });

  if (!duelDialog.open) duelDialog.showModal();
}

/* ---------------- 탭 전환 & 플립보드 헤더 렌더 ---------------- */
function switchTab(tab, opts = {}) {
  activeTab = tab;
  if (opts.chatChannel) chatChannel = opts.chatChannel;
  $$('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
  if (window.innerWidth <= 960) {
    const activeTop = $(`.top-tabs .nav-tab[data-tab="${tab}"]`);
    activeTop?.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }
  if (tab === 'chat' && chatChannel === 'dm' && state?.me?.unreadDms > 0) {
    callRpc('dm.markRead');
  }
  renderActiveTab();
}

function renderHeaderAndTicker() {
  if (!state || !catalog) return;
  const s = state.season;
  const m = state.market;
  const customsDist = getDistrict(m?.customsDistrictId);
  const sugarPrice = m?.prices?.white_sugar || 310;
  const sugarDelta = m?.trends?.white_sugar || 0;

  $('#presencePill').textContent = `접속 ${state.online ?? 0}`;
  $('#seasonMiniLabel').textContent = `제${s.number}시즌 · ${s.day}/${s.totalDays}일차`;

  $('#tkSeason').textContent = `S${s.number} ${s.day}/${s.totalDays}일차 · ${s.phase?.label?.split('·')[1]?.trim() || '진행 중'}`;
  $('#tkSugar').textContent = `${sugarPrice.toLocaleString()}냥 (${sugarDelta >= 0 ? `+${sugarDelta}` : sugarDelta})`;
  $('#tkCustoms').textContent = customsDist?.shortName || '한빙부두';
  $('#tkFaction').textContent = `백도 ${s.baekDistricts} : 흑도 ${s.heukDistricts}`;
  $('#tkWeather').textContent = state.weather?.label || '비 · 그칠 기미 없음';
  const tkApWrap = $('#tkApWrap');
  if (tkApWrap) {
    const me = state.me;
    tkApWrap.classList.toggle('hidden', !me);
    if (me) {
      const nextApAt = me.nextApAt || 0;
      const remainMs = Math.max(0, nextApAt - Date.now());
      $('#tkAp').textContent = nextApAt > 0 && me.ap < me.maxAp
        ? `${me.ap}/${me.maxAp} (+1 ${fmtMMSS(remainMs)})`
        : `${me.ap}/${me.maxAp} MAX`;
    }
  }

  const banner = $('#urgentBanner');
  if (state.config?.bannerNotice) {
    $('#urgentBannerText').textContent = state.config.bannerNotice;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }

  const curfewOn = Boolean(state.noir?.curfewActive);
  document.body.classList.toggle('is-curfew', curfewOn);
  const tkCurfew = $('#tkCurfew');
  if (tkCurfew) tkCurfew.classList.toggle('hidden', !curfewOn);

  const kfBar = $('#killFeedBar');
  const latestKf = state.noir?.killFeed?.[0];
  if (kfBar) {
    if (latestKf) {
      $('#killFeedText').textContent = latestKf.text;
      kfBar.classList.remove('hidden');
      if (lastSeenKillFeedId && lastSeenKillFeedId !== latestKf.id) {
        const cutin = $('#noirCutin');
        if (cutin) {
          const tagMap = {
            turf: '🔥 심야 항쟁',
            purge: '⚖️ 숙청 재판',
            jailbreak: '🚨 탈옥·습격',
            extort: '✉️ 협박장',
            market: '📊 작전세력',
            roulette: '🍵 독배 룰렛',
            contract: '🕶️ 암흑가 의뢰',
            racket: '💰 보호비',
            bounty: '🎯 현상수배',
          };
          $('#noirCutinTag').textContent = tagMap[latestKf.kind] || '흑야 속보';
          $('#noirCutinText').textContent = latestKf.text;
          cutin.classList.remove('hidden');
          clearTimeout(noirCutinTimer);
          noirCutinTimer = setTimeout(() => cutin.classList.add('hidden'), 3600);
        }
        if (latestKf.kind === 'jailbreak' || latestKf.kind === 'turf') noirSfx.siren();
        else if (latestKf.kind === 'roulette') noirSfx.gunshot();
        else if (latestKf.kind === 'racket' || latestKf.kind === 'contract') noirSfx.coin();
        else noirSfx.typewriter();
      }
      lastSeenKillFeedId = latestKf.id;
    } else {
      kfBar.classList.add('hidden');
    }
  }
  $('#seasonChoiceBanner').classList.toggle('hidden', !state.me?.needsSectChoice);

  const gmBtn = $('#gmOpenBtn');
  // 공개 서버(ADMIN_KEY 설정)에서는 일반 유저에게 완전 숨김, 로컬 개발 모드에서는 편의를 위해 노출
  const showGmBtn = Boolean(state.isGm || (catalog && !catalog.isPublicServer));
  gmBtn.classList.toggle('hidden', !showGmBtn);
  const unread = state.unreadTickets || 0;
  $('#gmUnreadBadge').textContent = String(unread);
  $('#gmUnreadBadge').classList.toggle('hidden', unread === 0);

  $('#authBtn').textContent = state.me ? state.me.displayName : (state.config?.s1Only ? '시즌 1 로그인' : '입장 · 로그인');
  const bagBtn = $('#bagBtn');
  if (bagBtn) {
    bagBtn.classList.toggle('hidden', !state.me);
    if (state.me) {
      const cnt = getMyTotalBagCount(state.me);
      bagBtn.textContent = cnt > 0 ? `🎒 가방 (${cnt})` : '🎒 가방';
    }
  }
  if (bagDialog?.open) renderBagDialog();
}

function destroyTabControllers() {
  if (harborMapCtrl) {
    harborMapCtrl.destroy();
    harborMapCtrl = null;
  }
  if (stockChartCtrl) {
    stockChartCtrl.destroy();
    stockChartCtrl = null;
  }
}

function renderActiveTab() {
  if (!state || !catalog) return;
  if (lastRenderedTab !== activeTab) {
    destroyTabControllers();
    lastRenderedTab = activeTab;
  }
  if (activeTab === 'harbor') renderHarborTab();
  else if (activeTab === 'market') renderMarketTab();
  else if (activeTab === 'orders') renderOrdersTab();
  else if (activeTab === 'syndicate') renderSyndicateTab(tabViewport, { state, catalog, callRpc, toast, openDuelModal });
  else if (activeTab === 'desk') renderNoirDeskTab(tabViewport, { state, catalog, callRpc, toast });
  else if (activeTab === 'news') renderNewsTab();
  else if (activeTab === 'chat') renderChatTab();
  else if (activeTab === 'hall') renderHallTab();
}

function filterMessagesFor(baseChannel, rpSub) {
  const me = state?.me;
  const mySide = me?.side || 'baek';
  const mySectId = me?.sectId || '';
  const myDistId = me?.currentDistrictId || 'hwahu_bakery';
  return (state?.chat || []).filter((m) => {
    const isIncident = m.userId === 'system' || m.userId === 'anonymous_payphone' || m.channel === 'sys';
    // 실시간 채팅(광장/진영)에는 순수 유저 대화만 표시
    if (baseChannel === 'all') return m.channel === 'all' && !isIncident;
    if (baseChannel === 'side') return m.channel === mySide && !isIncident;
    // 부두 무전(사건·추격 로그)에는 시스템 사건·추격·다굴·사망·환생·검문·찌라시만 표시
    if (baseChannel === 'sys') return isIncident;
    if (baseChannel === 'rp') {
      if (rpSub === 'rp_all') return m.channel === 'rp_all' || m.channel === 'rp';
      if (rpSub === 'rp_dist') return m.channel === `rp_dist:${myDistId}`;
      if (rpSub === 'rp_side') return m.channel === `rp_side:${mySide}`;
      if (rpSub === 'rp_sect') return m.channel === `rp_sect:${mySectId}`;
    }
    return false;
  });
}

function renderChatDrawer() {
  if (!state) return;
  const drawer = $('#liveChatDrawer');
  const badge = $('#liveChatUnread');
  const allCount = (state.chat || []).filter((m) => m.channel !== 'sys' && m.userId !== 'system').length;
  if (drawer.classList.contains('hidden')) {
    if (allCount > lastSeenChatCount && lastSeenChatCount > 0) {
      badge.textContent = String(Math.min(99, allCount - lastSeenChatCount));
      badge.classList.remove('hidden');
    } else if (lastSeenChatCount === 0) {
      lastSeenChatCount = allCount;
    }
    return;
  }
  lastSeenChatCount = allCount;
  badge.classList.add('hidden');
  $$('[data-drawer-ch]').forEach((b) => b.classList.toggle('is-ch-active', b.dataset.drawerCh === drawerChannel));
  const rpBar = $('#drawerRpBar');
  rpBar.classList.toggle('hidden', drawerChannel !== 'rp');
  $('#liveChatForm')?.classList.toggle('hidden', drawerChannel === 'sys');
  $$('[data-drawer-rp]').forEach((b) => b.classList.toggle('is-active', b.dataset.drawerRp === drawerRpSub));

  const list = filterMessagesFor(drawerChannel, drawerRpSub);
  const box = $('#liveChatMessages');
  const me = state.me;
  const isNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  box.innerHTML = list.slice(-80).map((m) => {
    const sect = getSect(m.sectId);
    const canManage = Boolean((me && m.userId === me.id) || state.isGm);
    return `
      <div class="chat-msg${m.userId === 'system' || m.userId === 'anonymous_payphone' ? ' is-system' : ''}${m.isDice ? ' is-dice' : ''}">
        <div class="chat-meta">
          <span><strong>${esc(m.name)}</strong> ${sect ? `(${esc(sect.name)})` : ''}</span>
          <span>
            ${fmtHHMM(m.createdAt)}${m.editedAt ? ' (수정)' : ''}
            ${canManage && !m.isDice ? ` · <button type="button" class="btn-ghost-sm" style="padding:1px 5px;font-size:10.5px" data-drawer-edit="${m.id}">수정</button>` : ''}
            ${canManage ? ` <button type="button" class="btn-ghost-sm" style="padding:1px 5px;font-size:10.5px" data-drawer-del="${m.id}">삭제</button>` : ''}
          </span>
        </div>
        <div>${formatChatHtml(m.text, m.isDice)}</div>
      </div>
    `;
  }).join('') || '<p class="muted-line">아직 메시지가 없습니다. *지문*이나 /주사위도 쓸 수 있어요!</p>';
  box.querySelectorAll('[data-drawer-edit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cur = (state.chat || []).find((c) => c.id === btn.dataset.drawerEdit);
      if (!cur) return;
      const next = prompt('메시지 수정:', cur.text);
      if (next === null || !next.trim() || next.trim() === cur.text) return;
      const res = await callRpc('chat.edit', { chatId: cur.id, text: next });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  box.querySelectorAll('[data-drawer-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('chat.delete', { chatId: btn.dataset.drawerDel });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  if (isNearBottom) box.scrollTop = box.scrollHeight;
}

function initLiveChatDrawer() {
  const fab = $('#liveChatFab');
  const drawer = $('#liveChatDrawer');
  const RAIL_COLLAPSED_KEY = 'seonmun_noir_chat_rail_collapsed';
  const isDesktopRail = () => window.innerWidth >= 1100;

  const setOpen = (open, persistDesktop = false) => {
    drawer.classList.toggle('hidden', !open);
    fab.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('has-chat-rail', Boolean(open && isDesktopRail()));
    if (persistDesktop && isDesktopRail()) {
      try { localStorage.setItem(RAIL_COLLAPSED_KEY, open ? '0' : '1'); } catch {}
    }
    if (open) {
      renderChatDrawer();
      const box = $('#liveChatMessages');
      if (box) box.scrollTop = box.scrollHeight;
    }
    // 우측 사이드바 개폐 시 캔버스(항구 지도 등) 너비 재측정
    if (harborMapCtrl && state) harborMapCtrl.update({ state, selectedDistrictId });
  };

  // 데스크톱(>=1100px)에서는 기본적으로 우측 세로 채팅 사이드바를 펼쳐 둔 상태로 시작!
  const collapsedSaved = (() => { try { return localStorage.getItem(RAIL_COLLAPSED_KEY) === '1'; } catch { return false; } })();
  if (isDesktopRail() && !collapsedSaved) {
    setOpen(true, false);
  }

  window.addEventListener('resize', () => {
    const open = !drawer.classList.contains('hidden');
    document.body.classList.toggle('has-chat-rail', Boolean(open && isDesktopRail()));
  });

  fab.addEventListener('click', () => setOpen(drawer.classList.contains('hidden'), true));
  $('#closeChatDrawerBtn').addEventListener('click', () => setOpen(false, true));
  $$('[data-drawer-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      drawerChannel = btn.dataset.drawerCh;
      renderChatDrawer();
      const box = $('#liveChatMessages');
      if (box) box.scrollTop = box.scrollHeight;
    });
  });
  $$('[data-drawer-rp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      drawerRpSub = btn.dataset.drawerRp;
      renderChatDrawer();
      const box = $('#liveChatMessages');
      if (box) box.scrollTop = box.scrollHeight;
    });
  });
  $('#liveChatDiceBtn')?.addEventListener('click', async () => {
    if (!state?.me) {
      openAuthModal(state?.config?.s1Only ? 'login' : (state?.config?.inviteOnly ? 'register' : 'login'));
      return;
    }
    const sendCh = drawerChannel === 'rp' ? drawerRpSub : drawerChannel;
    const res = await callRpc('chat.send', { channel: sendCh, text: '/주사위' });
    if (!res.ok) toast(res.error, true);
  });
  const sendLiveChat = async () => {
    const inp = $('#liveChatInput');
    if (!inp) return;
    if (!state?.me) {
      openAuthModal(state?.config?.s1Only ? 'login' : (state?.config?.inviteOnly ? 'register' : 'login'));
      return;
    }
    const text = inp.value.trim();
    if (!text) return;
    const sendCh = drawerChannel === 'rp' ? drawerRpSub : drawerChannel;
    const res = await callRpc('chat.send', { channel: sendCh, text });
    if (!res.ok) return toast(res.error, true);
    inp.value = '';
    const box = $('#liveChatMessages');
    if (box) box.scrollTop = box.scrollHeight;
  };
  $('#liveChatSendBtn')?.addEventListener('click', sendLiveChat);
  $('#liveChatInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendLiveChat();
    }
  });
}

function renderAll() {
  renderHeaderAndTicker();
  renderActiveTab();
  renderChatDrawer();
}

/* =====================================================================
 * 탭 0 (메인): 2.5D 아이소메트릭 항구 도시 지도 (studio-vault tilemap_iso) + 유치장/보석 + 통행패
 * ===================================================================== */
function renderJailBannerHtml() {
  const me = state?.me;
  if (!me) return '';
  const now = Date.now();
  let html = '';

  // ☠️ 실제 사망 & 복수귀 환생 배너 (사망 시 최상단 고정)
  if (me.dead) {
    const nextLife = (me.reincarnations || 0) + 2;
    const killerList = (me.dead.killerNames || []).join(', ');
    html += `
      <div class="jail-banner" style="border:2px solid var(--seal);background:linear-gradient(135deg, color-mix(in srgb, var(--seal) 28%, var(--surface)), color-mix(in srgb, #14080c 92%, var(--surface)))" role="alert">
        <div>
          <strong style="color:#ff7b7b;font-size:1.05rem">☠️ [제${me.dead.lifeNumber || 1}생 비명횡사!] ${esc(me.dead.sectName)} 조직원 ${(me.dead.killerNames || []).length}명의 우르르 다굴에 사망했습니다!</strong>
          <p class="muted-line" style="margin:4px 0 0">
            가해 원수: <strong>${esc(killerList)}</strong> ·
            강탈당한 은화: <strong style="color:#ff9494">-${(me.dead.droppedSilver || 0).toLocaleString()}냥</strong>
            (가해 원수 NPC들의 현상금으로 적립됨 — 환생해서 직접 죽이고 되찾으세요!)
          </p>
        </div>
        <div class="trade-controls">
          <button type="button" id="reincarnateNowBtn" class="btn-danger-sm" style="padding:10px 16px;font-size:0.95rem">🔥 제${nextLife}생 복수귀로 환생하기 (체력 100% · AP +4)</button>
        </div>
      </div>
    `;
  } else {
    const hp = me.hp ?? 100;
    const maxHp = me.maxHp ?? 100;
    const wantedList = me.sectWanted || [];
    const nemesisCount = (me.nemesisNpcIds || []).length;
    const revengeLeft = (me.revengeBuffUntil || 0) > now ? fmtMMSS(me.revengeBuffUntil - now) : '';
    if (hp < maxHp || wantedList.length > 0 || nemesisCount > 0 || revengeLeft) {
      const wantedTags = wantedList
        .map((w) => `<span class="customs-flag" style="margin-right:4px">🚨 ${esc(w.sectName)} 수배 ×${w.kills}</span>`)
        .join('');
      html += `
        <div class="revenge-banner" style="border-color:${hp <= 35 ? 'var(--seal)' : 'var(--amber)'}">
          <div>
            <span>
              ❤️ 체력 <strong style="color:${hp <= 35 ? '#ff7b7b' : 'var(--jade)'}">${hp}/${maxHp}</strong>
              ${(me.reincarnations || 0) > 0 ? ` · <strong style="color:var(--amber)">🔥 제${me.reincarnations + 1}생</strong>` : ''}
              ${revengeLeft ? ` · <strong style="color:#ff9494">복수의 피 ${revengeLeft} (보상 +40% · 다굴피해 -35%)</strong>` : ''}
            </span>
            ${wantedTags ? `<div style="margin-top:4px">${wantedTags} <span class="muted-line">(해당 조직 NPC 처단·이동 시 동료들이 우르르 다굴!)</span></div>` : ''}
          </div>
          <div class="trade-controls">
            ${hp < maxHp ? `<button type="button" id="clinicPatchHpBtn" class="btn-amber-sm">🩺 응급 치료 (${me.sectId === 'baekyak' ? '무료' : '250냥'})</button>` : ''}
            ${nemesisCount > 0 ? `<button type="button" id="goHuntNemesisBtn" class="btn-danger-sm">🩸 내 원수 ${nemesisCount}명 사냥 ↗</button>` : ''}
          </div>
        </div>
      `;
    }
  }

  if (me.detainedUntil && me.detainedUntil > now) {
    const leftStr = fmtMMSS(me.detainedUntil - now);
    const bail = me.bailAmount || 450;
    html += `
      <div class="jail-banner" role="alert">
        <div>
          <strong>🚔 세관 유치장 수감 중 — 남은 시간 <span id="myJailCountdown">${leftStr}</span></strong>
          <p class="muted-line" style="margin:2px 0 0">${esc(me.detainReason || '불시검문에 적발되어 실제 시간 1시간 수감되었습니다.')}</p>
        </div>
        <div class="trade-controls">
          <button type="button" id="payMyBailBtn" class="btn-amber-sm">보석금 ${bail.toLocaleString()}냥 즉시 석방</button>
          <button type="button" id="attemptBreakoutBtn" class="btn-danger-sm">🚨 감방 탈옥 시도 (2AP·150냥)</button>
          <button type="button" id="shareMugshotBtn" class="btn-ghost-sm">📸 머그샷 카드</button>
          <button type="button" id="askRescueBtn" class="btn-ghost-sm">무전으로 구출 요청</button>
        </div>
      </div>
    `;
  }
  const incomingExts = (me.incomingExtortions || []).filter((e) => e.expiresAt > now);
  if (incomingExts.length) {
    for (const ext of incomingExts) {
      html += `
        <div class="extort-banner" role="alert">
          <div>
            <strong>✉️ [협박장 도착] ${esc(ext.fromName)} (${esc(ext.fromSect)}) — 입막음 ${ext.amount.toLocaleString()}냥 요구!</strong>
            <p class="muted-line" style="margin:2px 0 0">"${esc(ext.reason)}" · 남은 응답 시간 ${fmtMMSS(ext.expiresAt - now)} (거절 시 흑야판 폭로 + 주의도 +25% + 혈채 복수권)</p>
          </div>
          <div class="trade-controls">
            <button type="button" class="btn-amber-sm" data-extort-pay="${ext.id}">💼 입막음 ${ext.amount.toLocaleString()}냥 상납</button>
            <button type="button" class="btn-danger-sm" data-extort-refuse="${ext.id}">🔥 거절 · 맞불</button>
          </div>
        </div>
      `;
    }
  }
  if (me.hospitalUntil && me.hospitalUntil > now) {
    const leftStr = fmtMMSS(me.hospitalUntil - now);
    const tonics = me.gear?.baekyak_tonic || 0;
    const isDoc = me.sectId === 'baekyak';
    html += `
      <div class="jail-banner" style="border-color:var(--amber);background:color-mix(in srgb, var(--amber) 12%, var(--surface))" role="alert">
        <div>
          <strong style="color:var(--amber)">🏥 백약의원 중환자실 입원 중 — 남은 시간 <span id="myHospCountdown">${leftStr}</span></strong>
          <p class="muted-line" style="margin:2px 0 0">${esc(me.hospitalReason || '1:1 비무에서 쓰러져 들것에 실려 왔습니다. 거래·이동 불가!')}</p>
        </div>
        <div class="trade-controls">
          ${tonics > 0 ? `<button type="button" id="useTonicFastBtn" class="btn-amber-sm">🍵 청심탕 복용 (${tonics}개)</button>` : ''}
          <button type="button" id="selfDischargeBtn" class="btn-ghost-sm">${isDoc ? '🩺 자가 무료 퇴원' : '긴급 특진 퇴원 (350냥)'}</button>
          <button type="button" id="shareHospitalBtn" class="btn-ghost-sm">📸 입원증 카드</button>
          <button type="button" id="callBaekyakBtn" class="btn-ghost-sm">무전으로 백약곡 호출</button>
        </div>
      </div>
    `;
  }
  // 심야 항쟁(구역 전면전) 진행 중 긴급 배너
  const tw = state?.noir?.turfWar;
  if (tw && tw.endsAt > now) {
    html += `
      <div class="turf-banner" role="alert">
        <div>
          <strong>🔥 심야 항쟁 발발 — [${esc(tw.districtName)}] · 남은 시간 <span id="turfCountdown">${fmtMMSS(tw.endsAt - now)}</span></strong>
          <p class="muted-line" style="margin:2px 0 0">
            비무 강탈 <strong>AP 반값(1 AP)</strong> · 적 격파 시 구역 점령도 <strong>-18%</strong> ·
            현재 킬스코어 <strong>백도 ${tw.baekKills} : 흑도 ${tw.heukKills}</strong> (승리 참전자 배당 +350냥)
          </p>
        </div>
        <button type="button" id="goTurfWarBtn" class="btn-danger-sm">🔥 항쟁 부두로 집결</button>
      </div>
    `;
  }

  // 소속 진영 심야 숙청 재판(3분 실시간 투표) 진행 중 긴급 배너
  const myTrial = (me.side === 'baek' || me.side === 'heuk') ? state?.noir?.purgeTrials?.[me.side] : null;
  if (myTrial && myTrial.endsAt > now) {
    html += `
      <div class="turf-banner" style="border-color:var(--amber)" role="alert">
        <div>
          <strong>⚖️ 심야 숙청 재판 진행 중 — 피고인 [${esc(myTrial.targetName)}] · <span id="purgeCountdown">${fmtMMSS(myTrial.endsAt - now)}</span></strong>
          <p class="muted-line" style="margin:2px 0 0">
            혐의: "${esc(myTrial.reason)}" (발의: ${esc(myTrial.initiatorName)}) · 현재 찬성 <strong>${myTrial.yesCount}</strong> : 반대 <strong>${myTrial.noCount}</strong>
          </p>
        </div>
        <div class="trade-controls">
          <button type="button" class="btn-danger-sm" data-quick-purge="yes" ${myTrial.targetUserId === me.id ? 'disabled' : ''}>⚖️ 숙청 찬성</button>
          <button type="button" class="btn-ghost-sm" data-quick-purge="no" ${myTrial.targetUserId === me.id ? 'disabled' : ''}>🛡️ 변호 반대</button>
        </div>
      </div>
    `;
  }

  // 피의 빚 (2시간 내 복수 표식)
  const debts = (me.bloodDebts || []).filter((d) => d.expiresAt > now);
  if (debts.length) {
    html += `
      <div class="revenge-banner">
        <span>🩸 <strong>피의 빚 복수 표식 활성!</strong> ${debts.map((d) => `<strong>${esc(d.attackerName)}</strong>`).join(', ')}에게 복수 비무 시 <strong>공격력 +18% + 위자료 추가 회수</strong>!</span>
        <div class="trade-controls">
          ${debts.slice(0, 2).map((d) => `<button type="button" class="btn-danger-sm" data-revenge-duel="${d.attackerId}">🩸 ${esc(d.attackerName)} 복수전</button>`).join('')}
        </div>
      </div>
    `;
  }

  // 오늘의 부두 밀수 지령 3종 (전부 수령 완료하면 깔끔하게 자동 숨김)
  const dm = me.dailyMissions;
  if (dm && !dm.allBonusClaimed) {
    const items = [
      { key: 'trade', label: '① 백당·홍차 거래', reward: '+150냥', tab: 'market', done: dm.trade, claimed: dm.claimed?.trade },
      { key: 'op', label: '② 부두 이동·작전', reward: '+150냥', tab: 'harbor', done: dm.op, claimed: dm.claimed?.op },
      { key: 'chat', label: '③ 무전·RP 인사', reward: '+120냥·AP+1', tab: 'chat', done: dm.chat, claimed: dm.claimed?.chat },
    ];
    const doneCnt = items.filter((i) => i.claimed).length;
    html += `
      <div class="mission-bar">
        <div>
          <strong style="font-size:13px">📋 오늘의 부두 지령 (${doneCnt}/3 · 올클리어 +200냥)</strong>
        </div>
        <div class="mission-chips">
          ${items.map((it) => `
            <button type="button" class="mission-chip${it.claimed ? ' is-claimed' : it.done ? ' is-ready' : ''}"
              ${it.claimed ? 'disabled' : it.done ? `data-claim-mission="${it.key}"` : `data-goto-tab="${it.tab}"`}>
              ${it.claimed ? '✅' : it.done ? '🎁 수령' : '○'} ${it.label} (${it.reward})
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }
  return html;
}

function bindJailBannerEvents() {
  tabViewport.querySelector('#reincarnateNowBtn')?.addEventListener('click', async () => {
    const res = await callRpc('npc.reincarnate');
    if (res.ok) noirSfx.siren();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#clinicPatchHpBtn')?.addEventListener('click', async () => {
    const res = await callRpc('npc.clinic_rest');
    if (res.ok) noirSfx.sip();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#goHuntNemesisBtn')?.addEventListener('click', () => switchTab('desk'));
  tabViewport.querySelector('#payMyBailBtn')?.addEventListener('click', async () => {
    const res = await callRpc('bail.pay');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#attemptBreakoutBtn')?.addEventListener('click', async () => {
    const res = await callRpc('jail.breakout');
    if (res.ok) {
      if (res.escaped) noirSfx.siren();
      else noirSfx.jail();
    }
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelectorAll('[data-extort-pay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('extort.respond', { extortionId: btn.dataset.extortPay, accept: true });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelectorAll('[data-extort-refuse]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('extort.respond', { extortionId: btn.dataset.extortRefuse, accept: false });
      if (res.ok) noirSfx.typewriter();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelector('#shareMugshotBtn')?.addEventListener('click', () => openShareCard({ mode: 'mugshot' }));
  tabViewport.querySelector('#askRescueBtn')?.addEventListener('click', () => switchTab('chat'));
  tabViewport.querySelector('#useTonicFastBtn')?.addEventListener('click', async () => {
    const res = await callRpc('item.use', { itemId: 'baekyak_tonic' });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#selfDischargeBtn')?.addEventListener('click', async () => {
    const res = await callRpc('clinic.heal', { mode: 'self_discharge' });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#shareHospitalBtn')?.addEventListener('click', () => openShareCard({ mode: 'hospital' }));
  tabViewport.querySelector('#callBaekyakBtn')?.addEventListener('click', () => switchTab('chat'));
  tabViewport.querySelectorAll('[data-claim-mission]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('mission.claim', { kind: btn.dataset.claimMission });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelectorAll('[data-goto-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.gotoTab));
  });
  tabViewport.querySelector('#goTurfWarBtn')?.addEventListener('click', async () => {
    const tw = state?.noir?.turfWar;
    if (!tw) return;
    selectedDistrictId = tw.districtId;
    const res = await callRpc('travel.start', { districtId: tw.districtId });
    toast(res.ok ? res.message : res.error, !res.ok);
    renderHarborTab();
  });
  tabViewport.querySelectorAll('[data-quick-purge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('purge.vote', { vote: btn.dataset.quickPurge });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelectorAll('[data-revenge-duel]').forEach((btn) => {
    btn.addEventListener('click', () => openDuelModal(btn.dataset.revengeDuel));
  });
}

function updateHarborPanels() {
  const s = state.season;
  const me = state.me;
  const sect = me ? getSect(me.sectId) : null;
  const sel = getDistrict(selectedDistrictId);
  const ds = state.districts[sel.id] || { owner: sel.defaultOwner, baekScore: 50, heukScore: 50 };
  const total = Math.max(1, ds.baekScore + ds.heukScore);
  const baekPct = Math.round((ds.baekScore / total) * 100);
  const isHere = me && !me.travel && me.currentDistrictId === sel.id;
  const isCustomsHere = ds.customsAlert || state.market?.customsDistrictId === sel.id;
  const travel = me?.travel || null;
  const remainSec = travel ? Math.max(0, Math.ceil((travel.arriveAt - Date.now()) / 1000)) : 0;

  const jailSlot = tabViewport.querySelector('#harborJailSlot');
  if (jailSlot) {
    jailSlot.innerHTML = renderJailBannerHtml();
    bindJailBannerEvents();
  }

  const titleEl = tabViewport.querySelector('#harborMapTitle');
  if (titleEl) titleEl.textContent = `제${s.number}시즌 야간 항구 도시 지도 · ${s.scenario?.name || ''}`;

  const briefEl = tabViewport.querySelector('#harborDistrictBrief');
  const herePlayers = (state.roster || []).filter((u) => u.currentDistrictId === sel.id && u.id !== me?.id);
  const hereNpcs = (state.noir?.npcs || []).filter((n) => n.districtId === sel.id && (n.status || 'active') === 'active');
  const nemesisSet = new Set(me?.nemesisNpcIds || []);
  if (briefEl) {
    briefEl.innerHTML = `
      <div class="brief-info">
        <strong>${esc(sel.name)}</strong>
        <span class="muted-line" style="display:block;margin:2px 0">
          ${esc(sel.specialty)}${sel.taxBonus ? ` · 일일 배당 ${sel.taxBonus}냥` : ''}
          ${isCustomsHere ? ' · <span class="customs-flag">🚨 불시검문 경보 (위조 통행증 없으면 1시간 수감 주의!)</span>' : ''}
        </span>
        ${!sel.isSanctuary ? `
          <div class="faction-bar"><div class="bar-baek" style="width:${baekPct}%"></div><div class="bar-heuk" style="width:${100 - baekPct}%"></div></div>
        ` : '<small class="muted-line">백도도 흑도도 총을 뽑지 않는 중립 4길드 불가침 거리입니다.</small>'}
        ${herePlayers.length ? `
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <small class="muted-line">이 구역 유저 체류자:</small>
            ${herePlayers.slice(0, 6).map((p) => `
              <span class="flap-item" style="padding:2px 7px">
                <strong>${esc(p.displayName)}</strong> (${esc(p.sectName)})
                ${me && isHere && !sel.isSanctuary ? `<button type="button" class="btn-danger-sm" style="padding:1px 6px;font-size:11px;margin-left:4px" data-rob-id="${p.id}">🥊 강탈</button>` : ''}
              </span>
            `).join('')}
          </div>
        ` : ''}
        ${hereNpcs.length ? `
          <div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <small class="muted-line">👥 이 구역 NPC (${hereNpcs.length}명):</small>
            ${hereNpcs.slice(0, 5).map((n) => {
              const sMeta = getSect(n.sectId);
              const isNem = nemesisSet.has(n.id);
              return `
                <span class="flap-item" style="padding:3px 7px;${isNem ? 'border-color:var(--seal)' : ''}">
                  <strong>${isNem ? '🩸 ' : ''}${esc(n.name)}</strong> (${esc(n.role)} · ${esc(sMeta?.name || n.sectId)})
                  ${me && !me.dead ? `<button type="button" class="btn-danger-sm" style="padding:1px 6px;font-size:11px;margin-left:4px" data-brief-npc-kill="${n.id}">☠️ 처단</button>` : ''}
                  ${me && !me.dead && !sel.isSanctuary ? `<button type="button" class="btn-amber-sm" style="padding:1px 6px;font-size:11px;margin-left:2px" data-brief-npc-duel="${n.id}">⚔️ 강탈</button>` : ''}
                </span>
              `;
            }).join('')}
            <button type="button" class="btn-ghost-sm" id="briefOpenNpcDeskBtn" style="padding:3px 8px;font-size:11.5px">🕵️ 전체 100명 보기 ↗</button>
          </div>
        ` : ''}
      </div>
      <div class="brief-actions">
        <button type="button" class="btn-ghost-sm" id="briefMoveBtn" ${!me || isHere ? 'disabled' : ''}>${isHere ? '현재 체류 중' : '이 부두로 이동 (15초)'}</button>
        ${!sel.isSanctuary ? `
          <button type="button" class="btn-amber-sm" data-dact="attack" ${!me ? 'disabled' : ''}>세력 확장 (2AP)</button>
          <button type="button" class="btn-ghost-sm" data-dact="defend" ${!me ? 'disabled' : ''}>수성</button>
          <button type="button" class="btn-danger-sm" data-dact="tipoff" ${!me ? 'disabled' : ''}>세관 밀고</button>
        ` : `
          <button type="button" class="btn-amber-sm" id="briefGoMarketBtn">정제·밀크티 공방</button>
        `}
        <button type="button" class="btn-ghost-sm" data-dact="search" ${!me ? 'disabled' : ''}>장부 수색</button>
      </div>
    `;
    briefEl.querySelector('#briefMoveBtn')?.addEventListener('click', async () => {
      const res = await callRpc('travel.start', { districtId: sel.id });
      toast(res.ok ? res.message : res.error, !res.ok || res.detained);
    });
    briefEl.querySelectorAll('[data-dact]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('district.action', { districtId: sel.id, action: btn.dataset.dact });
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    briefEl.querySelectorAll('[data-rob-id]').forEach((btn) => {
      btn.addEventListener('click', () => openDuelModal(btn.dataset.robId));
    });
    briefEl.querySelectorAll('[data-brief-npc-kill]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('npc.assassinate', { npcId: btn.dataset.briefNpcKill });
        if (res.ok) noirSfx.gunshot();
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    briefEl.querySelectorAll('[data-brief-npc-duel]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('npc.duel', { npcId: btn.dataset.briefNpcDuel });
        if (res.ok) noirSfx.gunshot();
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    briefEl.querySelector('#briefOpenNpcDeskBtn')?.addEventListener('click', () => switchTab('desk'));
    briefEl.querySelector('#briefGoMarketBtn')?.addEventListener('click', () => switchTab('market'));
  }

  const sideEl = tabViewport.querySelector('#harborSideStack');
  const latestNews = state.news?.[0];
  const detainees = state.detainees || [];
  const patients = state.patients || [];
  if (sideEl) {
    sideEl.innerHTML = `
      <article class="pass-card">
        <div class="pass-head">
          <span class="pass-title">선문 출정 통행패 · HARBOR PASS</span>
          <span class="muted-line" style="margin:0">${esc(s.phase?.label || '')}</span>
        </div>
        ${me ? `
          <div class="me-header">
            <div class="avatar-circle" style="border-color:${sect?.color || 'var(--amber)'}">
              ${me.avatarUrl ? `<img src="${esc(me.avatarUrl)}" alt="${esc(me.displayName)}">` : esc(sect?.mark || me.displayName[0])}
            </div>
            <div>
              <strong>${esc(me.displayName)}</strong>
              <span class="muted-line" style="display:block;margin:0">
                ${esc(sect?.noirName || '')} (${esc(sect?.name || '')}) · ${esc(me.rankTitle)}
                ${me.legacyS1Name ? ` · 🏮시즌1 ${esc(me.legacyS1Name)}` : ''}
              </span>
              <small class="muted-line">체류: <strong>${esc(getDistrict(me.currentDistrictId)?.shortName || '-')}</strong> · 위조 통행증 ${me.gear?.forged_pass || 0}장</small>
            </div>
          </div>
          <div class="pass-stats">
            <div class="pass-stat"><span>은화</span><strong>${me.silver.toLocaleString()}</strong></div>
            <div class="pass-stat">
              <span>행동력</span>
              <strong>${me.ap}/${me.maxAp}</strong>
              <small id="passApTimer" class="muted-line" style="display:block;font-size:10.5px;margin-top:2px">
                ${me.nextApAt > 0 && me.ap < me.maxAp ? `+1까지 ${fmtMMSS(me.nextApAt - Date.now())}` : `MAX · ${me.apRegenMinutes || 5}분당 +1`}
              </small>
            </div>
            <div class="pass-stat"><span>명성</span><strong>${me.fame}</strong></div>
            <div class="pass-stat"><span>주의도</span><strong>${me.heat}%</strong></div>
          </div>
          ${(() => {
            const bagSummary = [
              ...(catalog.commodities || []).filter((c) => (me.inventory?.[c.id] || 0) > 0).map((c) => `${c.name.split(' ')[0]} ×${me.inventory[c.id]}`),
              ...(catalog.gear || []).filter((g) => (me.gear?.[g.id] || 0) > 0).map((g) => `${g.name} ×${me.gear[g.id]}`),
            ];
            return `
              <div class="pipe-row" style="margin-top:8px;padding:7px 10px">
                <span style="font-size:12px">🎒 <strong>내 소지품:</strong> ${bagSummary.length ? esc(bagSummary.slice(0, 4).join(' · ')) + (bagSummary.length > 4 ? ` 외 ${bagSummary.length - 4}종` : '') : '비어 있음'}</span>
                <button type="button" id="passOpenBagBtn" class="btn-ghost-sm" style="padding:3px 8px;font-size:11.5px">가방 열기</button>
              </div>
            `;
          })()}
          ${(me.heat || 0) > 0 ? `
            <div class="pipe-row" style="margin-top:6px;padding:7px 10px;border-color:color-mix(in srgb, var(--seal) 38%, var(--border))">
              <span style="font-size:12px">🚨 <strong>주의도 ${me.heat}%</strong> <small class="muted-line">(5분당 -2% 자연냉각)</small></span>
              <div class="trade-controls" style="gap:4px">
                <button type="button" class="btn-ghost-sm" style="padding:3px 7px;font-size:11px" data-pass-guild="alibi_tea">🧁 잠복 -20%(무료)</button>
                <button type="button" class="btn-amber-sm" style="padding:3px 7px;font-size:11px" data-pass-guild="bribe_customs">💵 떡값 -35%(${me.sectId === 'hyeoncheon' || me.sectId === 'hwahugak' ? 125 : 180}냥)</button>
              </div>
            </div>
          ` : ''}
          ${travel ? `
            <div class="voyage-bar">
              <strong>⚓ 항로 이동 중 · ${esc(getDistrict(travel.fromId)?.shortName)} → ${esc(getDistrict(travel.toId)?.shortName)} (<span id="voyageCountdown">${remainSec}초 후 입항</span>)</strong>
              <p class="voyage-line">${esc(travel.line)}</p>
            </div>
          ` : ''}
        ` : `
          <p class="muted-line" style="margin:0 0 10px">방문자 관전 중입니다. 12선문에 합류해 흰 가루(설탕?) 시세 투자와 항구 쟁탈전에 참전하세요.</p>
          <button type="button" id="passJoinBtn" class="btn-amber full">승선 수속 · 가입 / 로그인</button>
        `}
      </article>

      ${detainees.length ? `
        <article class="dispatch-card" style="border-left-color:var(--seal)">
          <div class="dispatch-head">
            <strong>🚔 세관 유치장 수감자 (${detainees.length}명)</strong>
            <span>보석 · 호송차 습격 · 사식 면회</span>
          </div>
          ${detainees.map((dt) => `
            <div class="pipe-row" style="flex-wrap:wrap;gap:6px">
              <span><strong>${esc(dt.displayName)}</strong> (${esc(dt.sectName)}) · ${fmtMMSS(dt.detainedUntil - Date.now())} 남음</span>
              ${me && me.id !== dt.userId
                ? `<div class="trade-controls">
                     <button type="button" class="btn-amber-sm" data-rescue-id="${dt.userId}">보석 ${dt.bailAmount}냥</button>
                     <button type="button" class="btn-danger-sm" data-ambush-id="${dt.userId}" title="3AP · 120냥 · 성공 시 탈환+180냥 / 실패 시 15분 입원">💥 호송차 습격</button>
                     <button type="button" class="btn-ghost-sm" data-visit-id="${dt.userId}" data-visit-name="${esc(dt.displayName)}" title="80냥 사식 전달 · 형기 5분 단축">🪟 면회·사식</button>
                   </div>`
                : `<small class="customs-flag">보석금 ${dt.bailAmount}냥</small>`}
            </div>
          `).join('')}
        </article>
      ` : ''}

      ${patients.length ? `
        <article class="dispatch-card" style="border-left-color:var(--jade)">
          <div class="dispatch-head">
            <strong>🏥 백약의원 입원 환자 (${patients.length}명)</strong>
            <span>${me?.sectId === 'baekyak' ? '왕진 치료 +180냥·명성 35' : '백약곡 의원·청심탕 치료'}</span>
          </div>
          ${patients.map((pt) => `
            <div class="pipe-row">
              <span><strong>${esc(pt.displayName)}</strong> (${esc(pt.sectName)}) · ${fmtMMSS(pt.hospitalUntil - Date.now())} 남음</span>
              ${me && me.id !== pt.userId
                ? `<button type="button" class="btn-amber-sm" data-heal-id="${pt.userId}">${me.sectId === 'baekyak' ? '🩺 왕진 치료' : '🍵 청심탕 병문안'}</button>`
                : '<small class="muted-line">치료 대기</small>'}
            </div>
          `).join('')}
        </article>
      ` : ''}

      <article class="dispatch-card">
        <div class="dispatch-head">
          <strong>《선문야사: 흑야판》 최신 특보</strong>
          <span>제${latestNews?.season || s.number}시즌 ${latestNews?.day || s.day}일차</span>
        </div>
        <h2>${esc(latestNews?.headline || '제0부두 백당선 입항 — 항구 전역 비상')}</h2>
        <p class="muted-line" style="margin:0">${esc(latestNews?.subhead || latestNews?.body || '')}</p>
        <div class="dispatch-actions">
          <button type="button" id="goNewsBtn" class="btn-amber-sm">신문 전체 보기</button>
          <button type="button" id="quickShareBtn" class="btn-ghost-sm">📰 호외 PNG 카드</button>
          <button type="button" id="goDmBtn" class="btn-ghost-sm">1:1 밀담 (${me?.unreadDms || 0})</button>
        </div>
      </article>
    `;
    sideEl.querySelector('#passJoinBtn')?.addEventListener('click', () => openAuthModal(state.config?.s1Only ? 'login' : (state.config?.inviteOnly ? 'register' : 'login')));
    sideEl.querySelector('#passOpenBagBtn')?.addEventListener('click', () => openBagModal());
    sideEl.querySelectorAll('[data-pass-guild]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('guild.action', { action: btn.dataset.passGuild });
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    sideEl.querySelector('#goNewsBtn')?.addEventListener('click', () => switchTab('news'));
    sideEl.querySelector('#quickShareBtn')?.addEventListener('click', () => openShareCard(latestNews?.id));
    sideEl.querySelector('#goDmBtn')?.addEventListener('click', () => switchTab('chat', { chatChannel: 'dm' }));
    sideEl.querySelectorAll('[data-rescue-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('bail.rescue', { targetUserId: btn.dataset.rescueId });
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    sideEl.querySelectorAll('[data-ambush-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('세관 호송차를 습격해 무력 탈환하시겠습니까? (3AP · 120냥 · 실패 시 15분 입원)')) return;
        const res = await callRpc('jail.ambush', { targetUserId: btn.dataset.ambushId });
        if (res.ok) noirSfx.gunshot();
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    sideEl.querySelectorAll('[data-visit-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const note = prompt(`${btn.dataset.visitName || '수감자'}님께 유리창 너머로 전할 사식 쪽지 (80냥 · 형기 5분 단축):`, '버텨라. 곧 밖에서 빼내줄 테니.');
        if (note === null) return;
        const res = await callRpc('jail.visit', { targetUserId: btn.dataset.visitId, note });
        if (res.ok) noirSfx.typewriter();
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
    sideEl.querySelectorAll('[data-heal-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await callRpc('clinic.heal', { targetUserId: btn.dataset.healId });
        toast(res.ok ? res.message : res.error, !res.ok);
      });
    });
  }

  const trioEl = tabViewport.querySelector('#harborQuickTrio');
  if (trioEl) {
    const whitePrice = state.market?.prices?.white_sugar || 310;
    const teaPrice = state.market?.prices?.black_tea || 230;
    const milkPrice = state.market?.prices?.milk_tea_set || 660;
    const recentChats = (state.chat || []).filter((c) => c.channel === 'all' && c.userId !== 'system').slice(-3);
    trioEl.innerHTML = `
      <section class="trio-card">
        <div class="section-head" style="margin:0">
          <h3>📈 백당·홍차 주식판 시세</h3>
          <button type="button" id="trioMarketBtn" class="btn-ghost-sm">차트·거래 ↗</button>
        </div>
        <div class="pipe-row"><span>주어 없는 흰 가루 (설탕?)</span><strong>${whitePrice}냥</strong></div>
        <div class="pipe-row"><span>기문 밀수 홍차 (紅茶)</span><strong>${teaPrice}냥</strong></div>
        <div class="pipe-row"><span>화후 특제 밀크티 상자</span><strong>${milkPrice}냥</strong></div>
      </section>

      <section class="trio-card">
        <div class="section-head" style="margin:0">
          <h3>🏮 중립 4대 불가침 길드</h3>
          <button type="button" id="trioOrdersBtn" class="btn-ghost-sm">암시장 ↗</button>
        </div>
        <div class="pipe-row"><span>백약곡 · 정제소</span><small class="muted-line">원당→흰 가루 정제·치료</small></div>
        <div class="pipe-row"><span>현천기문 · 천공각</span><small class="muted-line">시세 예고·위조 통행증</small></div>
        <div class="pipe-row"><span>화후각 · 양과자점</span><small class="muted-line">홍차+설탕 밀크티 세탁</small></div>
      </section>

      <section class="trio-card">
        <div class="section-head" style="margin:0">
          <h3>📻 부두 실시간 무전</h3>
          <button type="button" id="trioChatBtn" class="btn-ghost-sm">무전실 ↗</button>
        </div>
        ${recentChats.map((c) => `
          <div class="pipe-row" style="align-items:flex-start;flex-direction:column;gap:2px">
            <strong style="font-size:12px">${esc(c.name)}</strong>
            <span class="muted-line" style="margin:0;font-size:12px">${esc(c.text.slice(0, 48))}${c.text.length > 48 ? '…' : ''}</span>
          </div>
        `).join('') || '<p class="muted-line">수신된 무전이 없습니다.</p>'}
      </section>
    `;
    trioEl.querySelector('#trioMarketBtn')?.addEventListener('click', () => switchTab('market'));
    trioEl.querySelector('#trioOrdersBtn')?.addEventListener('click', () => switchTab('orders'));
    trioEl.querySelector('#trioChatBtn')?.addEventListener('click', () => switchTab('chat'));
  }
}

function renderHarborTab() {
  // 2.5D 캔버스가 이미 마운트돼 있으면 카메라 리셋 없이 상태/패널만 부드럽게 갱신!
  if (harborMapCtrl && tabViewport.querySelector('#harborIsoCanvas')) {
    harborMapCtrl.update({ state, selectedDistrictId });
    updateHarborPanels();
    return;
  }

  tabViewport.innerHTML = `
    <div id="harborJailSlot"></div>
    <div class="harbor-desk">
      <div class="map-panel">
        <div class="map-topbar">
          <h1 id="harborMapTitle">야간 항구 도시 지도</h1>
          <div class="map-legend">
            <span class="dot-baek">● 백도</span>
            <span class="dot-heuk">● 흑도</span>
            <span class="dot-amber">● 분쟁/성지</span>
          </div>
        </div>
        <div class="harbor-canvas-wrap">
          <canvas id="harborIsoCanvas" class="harbor-canvas"></canvas>
          <div class="map-float-controls">
            <button type="button" id="mapProjBtn">🌙 흑야 조명</button>
            <button type="button" id="mapZoomInBtn" aria-label="확대">＋</button>
            <button type="button" id="mapZoomOutBtn" aria-label="축소">－</button>
            <button type="button" id="mapResetBtn">중앙</button>
          </div>
        </div>
        <div id="harborDistrictBrief" class="district-brief"></div>
      </div>

      <div id="harborSideStack" class="side-stack"></div>
    </div>

    <div id="harborQuickTrio" class="quick-trio"></div>
  `;

  const canvas = tabViewport.querySelector('#harborIsoCanvas');
  harborMapCtrl = mountHarborMap(canvas, {
    districts: catalog.districts,
    onSelectDistrict(distId) {
      selectedDistrictId = distId;
      harborMapCtrl?.update({ state, selectedDistrictId });
      updateHarborPanels();
    },
  });
  harborMapCtrl.update({ state, selectedDistrictId });

  tabViewport.querySelector('#mapProjBtn')?.addEventListener('click', (e) => {
    const isNight = harborMapCtrl.toggleProjection();
    e.currentTarget.textContent = isNight ? '🌙 흑야 조명' : '☀️ 도트 원화';
  });
  tabViewport.querySelector('#mapZoomInBtn')?.addEventListener('click', () => harborMapCtrl.zoomBy(1.18));
  tabViewport.querySelector('#mapZoomOutBtn')?.addEventListener('click', () => harborMapCtrl.zoomBy(0.84));
  tabViewport.querySelector('#mapResetBtn')?.addEventListener('click', () => harborMapCtrl.resetView());

  updateHarborPanels();
}

/* ---- 탭 1: 주식판 시세 차트 + 평단가·수익률 계산기 + 백당/홍차/밀크티 공방 ---- */
function renderMarketTab() {
  const me = state.me;
  const m = state.market;
  const history = m.history || [];
  const customsDist = getDistrict(m.customsDistrictId);
  const intel = state.intel;
  const rumors = m.rumors || [];

  const intelHtml = intel
    ? `<div class="intel-callout">
         <strong>🔮 현천정보국 기밀 전보 (제${intel.round}라운드 예고)</strong><br>
         다음 불시검문 구역: <strong>${esc(getDistrict(intel.nextCustomsDistrictId)?.name || '-')}</strong><br>
         시세 예고: ${catalog.commodities.map((c) => `${c.name.split(' ')[0]} <strong>${intel.nextForecast?.[c.id]?.label || '-'}</strong>`).join(' · ')}
       </div>`
    : `<p class="muted-line" style="margin-bottom:10px">현재 불시검문 구역: <strong class="customs-flag">${esc(customsDist?.name || '-')}</strong> · 시세는 45초마다 실시간 출렁입니다. 쌀 때 사서 묵혀뒀다 고점에 매도하세요!</p>`;

  const commRows = catalog.commodities.map((c) => {
    const price = m.prices[c.id] || c.basePrice;
    const delta = m.trends[c.id] || 0;
    const owned = me?.inventory?.[c.id] || 0;
    const avgCost = me?.avgCosts?.[c.id] || 0;
    const histPrices = history.map((h) => h.prices?.[c.id]).filter((v) => Number.isFinite(v));
    const hi = histPrices.length ? Math.max(...histPrices) : c.maxPrice;
    const lo = histPrices.length ? Math.min(...histPrices) : c.minPrice;
    const posRatio = hi > lo ? (price - lo) / (hi - lo) : 0.5;
    const signalHtml = posRatio <= 0.28
      ? '<span class="signal-buy">저점 매집 기회 🟢</span>'
      : posRatio >= 0.75
        ? '<span class="signal-sell">고점 익절 구간 🔴</span>'
        : '<span class="muted-line" style="font-size:11px">중립 구간</span>';

    let pnlHtml = '';
    if (owned > 0 && avgCost > 0) {
      const diff = (price - avgCost) * owned;
      const pct = ((price - avgCost) / avgCost) * 100;
      const cls = diff >= 0 ? 'pnl-pos' : 'pnl-neg';
      pnlHtml = `<span class="sub">내 평단 <strong>${avgCost.toLocaleString()}냥</strong> · 평가손익 <span class="${cls}">${diff >= 0 ? '+' : ''}${diff.toLocaleString()}냥 (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)</span></span>`;
    }

    const deltaHtml = delta > 0
      ? `<span class="delta-up">▲ +${delta}</span>`
      : delta < 0
        ? `<span class="delta-down">▼ ${delta}</span>`
        : `<span class="delta-flat">─ 0</span>`;
    const canSalt = c.id === 'white_sugar' || c.id === 'raw_sugar';
    return `
      <div class="commodity-row">
        <div class="commodity-with-icon">
          <img class="pixel-icon" src="/assets/pixel/icons/${encodeURIComponent(c.id)}.png" alt="${esc(c.name)}" loading="lazy">
          <div class="commodity-info">
            <strong>${esc(c.name)} (${esc(c.hanja)})</strong> ${signalHtml}
            <span class="sub">${esc(c.desc)}</span>
            <span class="sub">현재가 <strong class="price-tag">${price.toLocaleString()}냥</strong> ${deltaHtml} · 저가 ${lo} / 고가 ${hi} · 보유 <strong>${owned}개</strong></span>
            ${pnlHtml}
          </div>
        </div>
        <div class="trade-controls">
          <input type="number" class="qty-input" data-qty="${c.id}" value="1" min="1" max="50" aria-label="${esc(c.name)} 수량">
          <button type="button" class="btn-amber-sm" data-trade="buy" data-cid="${c.id}" ${!me ? 'disabled' : ''}>매입</button>
          <button type="button" class="btn-ghost-sm" data-trade="sell" data-cid="${c.id}" ${!me || owned < 1 ? 'disabled' : ''}>매도</button>
          ${owned >= 2 ? `<button type="button" class="btn-ghost-sm" data-sell-all="${c.id}">전량</button>` : ''}
          ${canSalt ? `<button type="button" class="btn-danger-sm" data-trade="salt" data-cid="${c.id}" ${!me || owned < 1 ? 'disabled' : ''} title="성공 시 +35%, 들키면 흑야판 1면 망신 + 압수">소금 섞기</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  const gearRows = catalog.gear.map((g) => {
    const owned = me?.gear?.[g.id] || 0;
    const maker = getSect(g.makerSect);
    const isMine = me?.sectId === g.makerSect;
    const cost = isMine ? Math.round(g.costSilver * 0.65) : Math.round(g.costSilver * 1.35);
    const usable = g.id === 'hwahu_castella' || g.id === 'baekyak_tonic' || g.id === 'wiretap_report';
    return `
      <div class="commodity-row">
        <div class="commodity-info">
          <strong>${esc(g.name)}</strong> <span class="muted-line">(${esc(maker?.name || '')})</span>
          <span class="sub">${esc(g.desc)}</span>
          <span class="sub">보유 <strong>${owned}개</strong> · ${isMine ? '길드원 제작가' : '중립 주문가'} ${cost}냥</span>
        </div>
        <div class="trade-controls">
          <button type="button" class="btn-ghost-sm" data-craft="${g.id}" ${!me ? 'disabled' : ''}>${isMine ? '제작' : '주문'}</button>
          ${usable ? `<button type="button" class="btn-amber-sm" data-use="${g.id}" ${!me || owned < 1 ? 'disabled' : ''}>사용</button>` : ''}
        </div>
      </div>
    `;
  }).join('');

  tabViewport.innerHTML = `
    ${renderJailBannerHtml()}
    <div class="grid-2">
      <div class="panel">
        <div class="section-head">
          <h2>📈 제0부두 백당·홍차 주식판</h2>
          <span class="muted-line">${me ? `보유 은화 ${me.silver.toLocaleString()}냥 · AP ${me.ap}/${me.maxAp}` : `제${m.tick || 1}틱`}</span>
        </div>
        <div class="stock-chart-box">
          <div id="stockChartMount"></div>
        </div>
        ${rumors.length ? `<div class="rumor-box"><strong>🗣️ 부두 찌라시 (70% 진짜 · 30% 거짓)</strong><br>${esc(rumors[0].text)}</div>` : ''}
        ${intelHtml}
        <div class="commodity-list">${commRows}</div>
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">
          <h3>📊 작전세력 시세조작 (350냥 · 2AP)</h3>
          <p class="muted-line" style="margin-bottom:8px">큰손 자금과 가짜 찌라시를 투입해 원하는 품목 시세를 즉시 ±18~28% 요동치게 만듭니다! (주의도 +18 · 흑야판 속보)</p>
          <form id="marketManipForm" class="chat-form">
            <select name="commodityId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
              ${catalog.commodities.map((c) => `<option value="${c.id}">${esc(c.name)} (현재 ${(m.prices[c.id] || c.basePrice).toLocaleString()}냥)</option>`).join('')}
            </select>
            <button type="submit" name="dir" value="pump" class="btn-amber-sm" ${!me ? 'disabled' : ''}>📈 펌핑 폭등</button>
            <button type="submit" name="dir" value="dump" class="btn-danger-sm" ${!me ? 'disabled' : ''}>📉 투매 폭락</button>
          </form>
        </div>
        <div class="intel-callout" style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <span>
            <strong>🕶️ 주식판 밖 뒷골목이 뜨겁습니다!</strong>
            밀실 의뢰 <strong>${(state.noir?.contracts || []).length}건</strong>${state.noir?.curfewActive ? ' (🌙 심야 통금 +20%!)' : ''} ·
            ${state.noir?.roulette ? `🍵 독배 룰렛 판돈 <strong>${state.noir.roulette.pot.toLocaleString()}냥</strong> 진행 중!` : '협박장·독배 룰렛·보호비 금고 가동 중'}
          </span>
          <button type="button" class="btn-amber-sm" data-goto-tab="syndicate">조직·암투 본부 ↗</button>
        </div>
      </div>

      <div class="panel">
        <h2>중립 4길드 정제소 · 홍차 밀크티 공방</h2>
        <p class="muted-line" style="margin-bottom:12px">싼 값에 원당·홍차를 묵혀뒀다가 가공·세탁하거나, 시세 차트 고점에 팔아 차익을 남기세요.</p>
        <div class="commodity-list" style="margin-bottom:14px">
          <div class="commodity-row">
            <div class="commodity-info">
              <strong>백약곡 정제 (원당 2 → 주어 없는 흰 가루?)</strong>
              <span class="sub">백약곡 무료·2개 / 타 선문 의뢰비 80냥·1개 (AP 1)</span>
            </div>
            <button type="button" class="btn-amber-sm" data-guild="refine_sugar" ${!me ? 'disabled' : ''}>정제 실행</button>
          </div>
          <div class="commodity-row">
            <div class="commodity-info">
              <strong>화후각 각설탕 세탁 (흰 가루 1 → 각설탕함 1)</strong>
              <span class="sub">화후각 무료 / 타 선문 의뢰비 70냥 · 단속 위험 감소 (AP 1)</span>
            </div>
            <button type="button" class="btn-amber-sm" data-guild="make_cube" ${!me ? 'disabled' : ''}>각설탕 포장</button>
          </div>
          <div class="commodity-row">
            <div class="commodity-info">
              <strong>🧋 화후 특제 밀크티 블렌딩 (흰 가루 1 + 기문 홍차 1)</strong>
              <span class="sub">화후각 무료 / 타 선문 80냥 · 단속률 극소 · 초고가 명품 납품! (AP 1)</span>
            </div>
            <button type="button" class="btn-amber-sm" data-guild="blend_milktea" ${!me ? 'disabled' : ''}>밀크티 제조</button>
          </div>
          <div class="commodity-row">
            <div class="commodity-info">
              <strong>💵 세관 감찰반 떡값 뇌물 (주의도 -35%)</strong>
              <span class="sub">현천기문·화후각 125냥 / 타 선문 180냥 · 세관 단속 주의도를 단번에 세탁 (AP 1)</span>
            </div>
            <button type="button" class="btn-amber-sm" data-guild="bribe_customs" ${!me ? 'disabled' : ''}>떡값 세탁</button>
          </div>
          <div class="commodity-row">
            <div class="commodity-info">
              <strong>🧁 화후 양과자점 알리바이 잠복 (주의도 -20%)</strong>
              <span class="sub">무료(0냥) · 조용히 홍차 마시며 수사망 회피 (AP 1 · 5분마다 자동 -2% 냉각)</span>
            </div>
            <button type="button" class="btn-ghost-sm" data-guild="alibi_tea" ${!me ? 'disabled' : ''}>잠복 세탁</button>
          </div>
          ${me?.sectId === 'baekyak' ? `
            <div class="commodity-row">
              <div class="commodity-info"><strong>백약의원 무료 자가 치료</strong><span class="sub">중상 즉시 해제 & 세관 주의도 -10</span></div>
              <button type="button" class="btn-ghost-sm" data-guild="free_heal">치료</button>
            </div>` : ''}
        </div>
        <h3>특수 장비 & 보급품</h3>
        <div class="commodity-list">${gearRows}</div>
        ${renderPawnshopHtml(state, catalog)}
      </div>
    </div>

    <!-- 📉 공매도(숏) & 강제 청산(마진콜) · 🏛️ 항만 4대 상회 지분 51% 경영권 -->
    <div class="grid-equal" style="margin-top:16px">
      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>📉 백당 공매도(숏) & 마진콜</h2>
          <span class="muted-line">증거금 50% · 하락 시 수익 · +35% 폭등 시 강제청산</span>
        </div>
        ${(me?.myShorts || []).length ? `
          <div class="commodity-list" style="margin-bottom:10px">
            ${(me.myShorts || []).map((p) => {
              const pnlCls = p.unrealizedPnl >= 0 ? 'pnl-pos' : 'pnl-neg';
              return `
                <div class="pipe-row">
                  <span>
                    <strong>${esc(p.itemName)} ×${p.qty}</strong>
                    (진입 ${p.entryPrice} → 현재 ${p.curPrice}냥 · 평가 <span class="${pnlCls}">${p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toLocaleString()}냥</span>)
                  </span>
                  <button type="button" class="btn-amber-sm" data-short-close="${p.id}">청산</button>
                </div>
              `;
            }).join('')}
          </div>
        ` : '<p class="muted-line" style="margin-bottom:10px">고점이라고 판단되는 품목에 하락 베팅(공매도)을 걸 수 있습니다! (동시 최대 3건)</p>'}
        <form id="shortOpenForm" class="chat-form">
          <select name="commodityId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
            ${catalog.commodities.map((c) => `<option value="${c.id}">${esc(c.name)} (현재 ${(m.prices[c.id] || c.basePrice).toLocaleString()}냥)</option>`).join('')}
          </select>
          <input type="number" name="qty" value="2" min="1" max="20" style="max-width:74px">
          <button type="submit" class="btn-danger-sm" ${!me ? 'disabled' : ''}>📉 공매도 진입</button>
        </form>
      </section>

      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>🏛️ 항만 4대 상회 지분 & 51% 경영권</h2>
          <span class="muted-line">30% 대주주 매도 +8% · 51% 경영권 독점 배당!</span>
        </div>
        <div class="commodity-list">
          ${(state.noir?.corps || []).map((corp) => {
            const mySh = me?.myCorpShares?.[corp.id] || 0;
            return `
              <div class="commodity-row">
                <div class="commodity-info">
                  <strong>${esc(corp.name)}</strong>
                  ${corp.controllerName ? `<span class="owner-contested">👑 경영권: ${esc(corp.controllerName)}</span>` : '<span class="muted-line">(경영권 공석)</span>'}
                  <span class="sub">${esc(corp.desc)} · 주가 <strong class="price-tag">${corp.sharePrice}냥</strong> · 잔여 ${corp.remainingShares}주 · 내 지분 <strong>${mySh}%</strong></span>
                </div>
                <div class="trade-controls">
                  <button type="button" class="btn-amber-sm" data-corp-buy="${corp.id}" data-corp-qty="5" ${!me || corp.remainingShares < 1 ? 'disabled' : ''}>+5주</button>
                  <button type="button" class="btn-ghost-sm" data-corp-buy="${corp.id}" data-corp-qty="10" ${!me || corp.remainingShares < 1 ? 'disabled' : ''}>+10주</button>
                  <button type="button" class="btn-danger-sm" data-corp-sell="${corp.id}" data-corp-qty="5" ${!me || mySh < 1 ? 'disabled' : ''}>-5주</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>
    </div>
  `;

  bindJailBannerEvents();
  bindPawnshopEvents(tabViewport, { callRpc, toast });
  tabViewport.querySelector('#marketManipForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const commodityId = new FormData(form).get('commodityId');
    const direction = e.submitter?.value === 'dump' ? 'dump' : 'pump';
    const res = await callRpc('market.manipulate', { commodityId, direction });
    if (res.ok) noirSfx.typewriter();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelector('#shortOpenForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('short.open', { commodityId: fd.get('commodityId'), qty: Number(fd.get('qty')) });
    if (res.ok) noirSfx.typewriter();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  tabViewport.querySelectorAll('[data-short-close]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('short.close', { positionId: btn.dataset.shortClose });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelectorAll('[data-corp-buy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('corp.trade', { corpId: btn.dataset.corpBuy, action: 'buy', shares: Number(btn.dataset.corpQty) });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  tabViewport.querySelectorAll('[data-corp-sell]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('corp.trade', { corpId: btn.dataset.corpSell, action: 'sell', shares: Number(btn.dataset.corpQty) });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  // studio-vault seonmun_ui_kit lineChart 마운트
  const chartEl = tabViewport.querySelector('#stockChartMount');
  if (chartEl && history.length) {
    const chartSeries = [
      { id: 'white_sugar', label: '흰 가루(설탕?)', color: '#eab04d', area: true, values: history.map((h) => h.prices?.white_sugar ?? null) },
      { id: 'black_tea', label: '기문 홍차', color: '#e06448', values: history.map((h) => h.prices?.black_tea ?? null) },
      { id: 'milk_tea_set', label: '화후 밀크티', color: '#43c5b7', values: history.map((h) => h.prices?.milk_tea_set ?? null) },
      { id: 'raw_sugar', label: '원당 포대', color: '#59b0e8', hidden: true, values: history.map((h) => h.prices?.raw_sugar ?? null) },
      { id: 'sugar_cube', label: '각설탕함', color: '#a87ae8', hidden: true, values: history.map((h) => h.prices?.sugar_cube ?? null) },
    ];
    stockChartCtrl = mountLineChart(chartEl, {
      title: '제0부두 백당·홍차 시세 추이',
      series: chartSeries,
      xLabels: history.map((h) => h.label || ''),
      width: 560,
      height: 190,
      pad: { l: 44, r: 26, t: 14, b: 28 },
      yMin: 0,
      unit: '냥',
    });
  }

  tabViewport.querySelectorAll('[data-trade]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cid = btn.dataset.cid;
      const qty = Number(tabViewport.querySelector(`[data-qty="${cid}"]`)?.value || 1);
      const act = btn.dataset.trade;
      const res = await callRpc('market.trade', {
        action: act === 'buy' ? 'buy' : 'sell',
        commodityId: cid,
        qty,
        cutWithSalt: act === 'salt',
      });
      toast(res.ok ? res.message : res.error, !res.ok || res.caught);
    });
  });

  tabViewport.querySelectorAll('[data-sell-all]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cid = btn.dataset.sellAll;
      const owned = me?.inventory?.[cid] || 0;
      if (owned < 1) return;
      const res = await callRpc('market.trade', { action: 'sell', commodityId: cid, qty: Math.min(50, owned) });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  tabViewport.querySelectorAll('[data-guild]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('guild.action', { action: btn.dataset.guild });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  tabViewport.querySelectorAll('[data-craft]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('guild.action', { action: 'craft_gear', itemId: btn.dataset.craft });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  tabViewport.querySelectorAll('[data-use]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('item.use', { itemId: btn.dataset.use });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
}

/* ---- 탭 2: 암시장 직매 & 길드 의뢰 ---- */
function renderOrdersTab() {
  const me = state.me;
  const allItems = [
    ...catalog.commodities.map((c) => ({ id: c.id, label: `[물품] ${c.name}` })),
    ...catalog.gear.map((g) => ({ id: g.id, label: `[장비] ${g.name}` })),
  ];

  const rows = (state.orders || []).map((o) => {
    const isMine = me && o.sellerId === me.id;
    const sect = getSect(o.sellerSect);
    return `
      <tr>
        <td><strong>${o.kind === 'sell' ? '직매 판매' : '매입 의뢰'}</strong></td>
        <td>${esc(o.itemName)} ×${o.qty}</td>
        <td>${o.totalPrice.toLocaleString()}냥 <small class="muted-line">(개당 ${o.unitPrice})</small></td>
        <td>${esc(o.sellerName)} <small class="muted-line">(${esc(sect?.name || '')})</small></td>
        <td>
          ${isMine
            ? `<button type="button" class="btn-danger-sm" data-ord-cancel="${o.id}">취소</button>`
            : `<button type="button" class="btn-amber-sm" data-ord-fill="${o.id}" ${!me ? 'disabled' : ''}>${o.kind === 'sell' ? '구매' : '납품'}</button>`}
        </td>
      </tr>
    `;
  }).join('');

  tabViewport.innerHTML = `
    ${renderAuctionCardHtml(state)}
    <div class="grid-2">
      <div class="panel">
        <h2>암시장 직매 · 길드 의뢰판</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>구분</th><th>품목</th><th>총액</th><th>등록자</th><th>체결</th></tr></thead>
            <tbody>${rows || '<tr><td colspan="5">등록된 거래가 없습니다. 첫 거래를 올려 보세요!</td></tr>'}</tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <h2>새 직매 · 의뢰 등록 (에스크로 안전 거래)</h2>
        <form id="orderCreateForm" class="stack-form">
          <label class="field">
            <span>거래 유형</span>
            <select name="kind">
              <option value="sell">내 보유 물품 직매 등록 (판매)</option>
              <option value="request">중립 길드·유저에게 매입 의뢰 (예치)</option>
            </select>
          </label>
          <label class="field">
            <span>품목</span>
            <select name="itemId">
              ${allItems.map((it) => `<option value="${it.id}">${esc(it.label)}</option>`).join('')}
            </select>
          </label>
          <div class="field-row">
            <label class="field"><span>수량 (1~20)</span><input type="number" name="qty" value="1" min="1" max="20"></label>
            <label class="field"><span>개당 가격 (냥)</span><input type="number" name="price" value="280" min="20" max="50000"></label>
          </div>
          <button type="submit" class="btn-amber" ${!me ? 'disabled' : ''}>거래판에 올리기</button>
        </form>
      </div>
    </div>
  `;

  tabViewport.querySelector('#orderCreateForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('order.create', {
      kind: fd.get('kind'),
      itemId: fd.get('itemId'),
      qty: Number(fd.get('qty')),
      price: Number(fd.get('price')),
    });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  bindAuctionEvents(tabViewport, { callRpc, toast });

  tabViewport.querySelectorAll('[data-ord-fill]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('order.fulfill', { orderId: btn.dataset.ordFill });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  tabViewport.querySelectorAll('[data-ord-cancel]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('order.cancel', { orderId: btn.dataset.ordCancel });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
}

/* ---- 탭 3: 《선문야사: 흑야판》 신문 & 특종 ---- */
function renderNewsTab() {
  const me = state.me;
  const news = state.news || [];
  const lead = news[0];
  const rest = news.slice(1);

  tabViewport.innerHTML = `
    <div class="grid-2">
      <div class="panel">
        <div class="section-head">
          <h2>《선문야사: 흑야판》 1면</h2>
          <button type="button" id="openShareCardBtn" class="btn-amber-sm">📰 1면 호외 PNG 공유카드</button>
        </div>
        ${lead ? `
          <article class="newspaper-lead">
            <div class="paper-masthead">
              <strong>선문야사 흑야판</strong>
              <span>제${lead.season}시즌 ${lead.day}일차 · [${esc(lead.category)}]</span>
            </div>
            <h3>${esc(lead.headline)}</h3>
            ${lead.subhead ? `<p class="muted-line" style="margin:0 0 10px">${esc(lead.subhead)}</p>` : ''}
            <p>${esc(lead.body)}</p>
            ${lead.quote ? `<blockquote class="newspaper-quote">“${esc(lead.quote)}” — ${esc(lead.quoteBy || lead.authorName)}</blockquote>` : ''}
          </article>
        ` : '<p class="muted-line">발행된 기사가 없습니다.</p>'}

        <div class="news-feed">
          ${rest.map((n) => `
            <article class="news-item">
              <div class="news-item-head">
                <span>[${esc(n.category)}] 제${n.season}시즌 ${n.day}일차 · ${esc(n.authorName)}</span>
                <button type="button" class="btn-ghost-sm" data-share-art="${n.id}">PNG 카드</button>
              </div>
              <strong style="display:block;margin:4px 0">${esc(n.headline)}</strong>
              <p class="muted-line" style="margin:0">${esc(n.subhead || n.body)}</p>
            </article>
          `).join('')}
        </div>
      </div>

      <div class="panel">
        <h2>특종 폭로 & 여론전 (흑야판 제보)</h2>
        <p class="muted-line" style="margin-bottom:12px">
          비밀 장부 사본 1권 + AP 2로 1면 특종을 발행해 상대 진영 전체 구역 영향력을 -4 깎습니다.
          (<strong>현천기문</strong>은 장부 없이 AP 2만으로 단독 특종 발행!)
        </p>
        <form id="intelPublishForm" class="stack-form">
          <label class="field">
            <span>1면 헤드라인 (4~52자)</span>
            <input type="text" name="headline" required maxlength="52" placeholder="예: 적염부두 비밀장부 유출, 백당 시세 조작 정황 포착!">
          </label>
          <label class="field">
            <span>한 줄 인용 대사 (선택)</span>
            <input type="text" name="quote" maxlength="60" placeholder="예: 오늘 밤 제0부두의 진실을 공개합니다.">
          </label>
          <label class="field">
            <span>여론 타격 대상 진영</span>
            <select name="targetSide">
              <option value="none">단순 특종 보도 (타격 없음)</option>
              <option value="baek">백도 연합 전 구역 -4 타격</option>
              <option value="heuk">흑도 연합 전 구역 -4 타격</option>
            </select>
          </label>
          <button type="submit" class="btn-amber" ${!me ? 'disabled' : ''}>《흑야판》 1면 특종 발행</button>
        </form>
        ${renderPayphoneHtml(state)}
      </div>
    </div>
  `;

  bindPayphoneEvents(tabViewport, { callRpc, toast });

  tabViewport.querySelector('#openShareCardBtn')?.addEventListener('click', () => openShareCard(lead?.id));
  tabViewport.querySelectorAll('[data-share-art]').forEach((btn) => {
    btn.addEventListener('click', () => openShareCard(btn.dataset.shareArt));
  });

  tabViewport.querySelector('#intelPublishForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('intel.publish', {
      headline: fd.get('headline'),
      quote: fd.get('quote'),
      targetSide: fd.get('targetSide'),
    });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
}

/* ---- 탭 4: 부두 무전 · RP 4대 극장(부두전체/현재부두/진영/단체) · 1:1 밀담 ---- */
function filterIncidentRadio(list, filterKind) {
  if (filterKind === 'all') return list;
  return list.filter((m) => {
    const t = String(m.text || '');
    if (filterKind === 'chase') {
      return /추격|다굴|처단|비명횡사|복수|환생|비무|습격|강탈|역관광|항쟁|암살/.test(t);
    }
    if (filterKind === 'crime') {
      return /검문|유치장|탈옥|보석|현상금|협박|밀정|자백|숙청|세관|압수|소금|충원/.test(t);
    }
    if (filterKind === 'rumor') {
      return m.userId === 'anonymous_payphone' || /찌라시|공중전화|속보|경매|시세|리부트|개장|정산|호외/.test(t);
    }
    return true;
  });
}

function renderChatTab() {
  const me = state.me;
  if (chatChannel !== 'sys' && chatChannel !== 'rp' && chatChannel !== 'dm') {
    chatChannel = 'sys';
  }
  const isSys = chatChannel === 'sys';
  const isDm = chatChannel === 'dm';
  const isRp = chatChannel === 'rp';
  const curDist = getDistrict(me?.currentDistrictId || 'hwahu_bakery');
  const mySect = me ? getSect(me.sectId) : null;
  const rawFiltered = isDm ? [] : filterMessagesFor(chatChannel, rpSubChannel);
  const filtered = isSys ? filterIncidentRadio(rawFiltered, radioFilter) : rawFiltered;

  const rpLabelMap = {
    rp_all: '부두전체 RP (항구 공용)',
    rp_dist: `부두 현장 RP (${curDist?.shortName || '현재 위치'})`,
    rp_side: `진영 RP (${mySect?.sideLabel || '소속 진영'})`,
    rp_sect: `단체 RP (${mySect?.name || '소속 선문'})`,
  };

  const renderMessagesInto = (box) => {
    const isNearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
    if (isDm) {
      box.innerHTML = (state.dms || []).map((d) => `
        <div class="chat-msg${d.isGm ? ' is-system' : ''}">
          <div class="chat-meta">
            <strong>${esc(d.fromName)} → ${esc(d.toName)}</strong>
            <span>${fmtHHMM(d.createdAt)}</span>
          </div>
          <div>${esc(d.text)}</div>
        </div>
      `).join('') || '<p class="muted-line">주고받은 1:1 밀담이 없습니다.</p>';
    } else if (isSys) {
      // 사건·추격 무전은 최신 사건이 맨 위에 오도록 역순 또는 최신순 표시 (하단 자동 스크롤 유지)
      box.innerHTML = filtered.map((m) => {
        const t = String(m.text || '');
        const badge = /비명횡사|사망|복수|환생/.test(t)
          ? '🔥 사망·환생'
          : /추격|다굴|역관광|강탈|처단|비무|습격/.test(t)
            ? '🥊 추격·다굴'
            : /검문|유치장|탈옥|현상금|밀정|협박|숙청/.test(t)
              ? '🚨 검문·수배'
              : m.userId === 'anonymous_payphone'
                ? '📞 공중전화'
                : '📻 항만 무전';
        return `
          <div class="chat-msg is-system">
            <div class="chat-meta">
              <span><strong>${badge}</strong> · ${esc(m.name)}</span>
              <span>${fmtHHMM(m.createdAt)}</span>
            </div>
            <div>${formatChatHtml(m.text, false)}</div>
          </div>
        `;
      }).join('') || '<p class="muted-line">아직 수신된 항구 사건 무전이 없습니다. NPC 처단·조직 다굴·불시검문·탈옥·현상금 사건이 발생하면 이곳에 실시간으로 올라옵니다!</p>';
    } else {
      box.innerHTML = filtered.map((m) => {
        const sect = getSect(m.sectId);
        const canReport = me && m.userId !== 'system' && m.userId !== 'anonymous_payphone' && m.userId !== me.id;
        const canManage = Boolean((me && m.userId === me.id) || state.isGm);
        return `
          <div class="chat-msg${m.userId === 'system' || m.userId === 'anonymous_payphone' ? ' is-system' : ''}${m.isDice ? ' is-dice' : ''}">
            <div class="chat-meta">
              <span><strong>${esc(m.name)}</strong> ${sect ? `(${esc(sect.name)})` : ''}</span>
              <span>
                ${fmtHHMM(m.createdAt)}${m.editedAt ? ' (수정됨)' : ''}
                ${canManage && !m.isDice ? ` · <button type="button" class="btn-ghost-sm" style="padding:2px 6px;font-size:11px" data-chat-edit="${m.id}">수정</button>` : ''}
                ${canManage ? ` <button type="button" class="btn-ghost-sm" style="padding:2px 6px;font-size:11px" data-chat-del="${m.id}">삭제</button>` : ''}
                ${canReport ? ` · <button type="button" class="btn-ghost-sm" style="padding:2px 6px;font-size:11px" data-chat-report="${m.id}">신고</button> <button type="button" class="btn-ghost-sm" style="padding:2px 6px;font-size:11px" data-user-block="${m.userId}">차단</button>` : ''}
              </span>
            </div>
            <div>${formatChatHtml(m.text, m.isDice)}</div>
          </div>
        `;
      }).join('') || `<p class="muted-line">[${esc(rpLabelMap[rpSubChannel])}] 아직 RP 장면이 없습니다. *지문* 서식이나 /주사위 판정을 사용해 보세요!</p>`;

      box.querySelectorAll('[data-chat-edit]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const cur = (state.chat || []).find((c) => c.id === btn.dataset.chatEdit);
          if (!cur) return;
          const next = prompt('메시지 수정:', cur.text);
          if (next === null || !next.trim() || next.trim() === cur.text) return;
          const res = await callRpc('chat.edit', { chatId: cur.id, text: next });
          toast(res.ok ? res.message : res.error, !res.ok);
        });
      });
      box.querySelectorAll('[data-chat-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await callRpc('chat.delete', { chatId: btn.dataset.chatDel });
          toast(res.ok ? res.message : res.error, !res.ok);
        });
      });
      box.querySelectorAll('[data-chat-report]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await callRpc('chat.report', { chatId: btn.dataset.chatReport });
          toast(res.ok ? res.message : res.error, !res.ok);
        });
      });
      box.querySelectorAll('[data-user-block]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const res = await callRpc('user.block', { targetUserId: btn.dataset.userBlock });
          toast(res.ok ? res.message : res.error, !res.ok);
        });
      });
    }
    if (isNearBottom) box.scrollTop = box.scrollHeight;
  };

  // 이미 같은 채널 화면이 열려 있으면 입력창(작성 중인 글·포커스)을 절대 건드리지 않고 메시지 목록만 부분 갱신!
  const viewKey = `${chatChannel}:${radioFilter}:${rpSubChannel}:${Boolean(me)}:${curDist?.id || ''}`;
  const existingPanel = tabViewport.querySelector('#chatTabPanel');
  const existingBox = tabViewport.querySelector('#chatScrollBox');
  if (existingPanel && existingBox && existingPanel.dataset.viewKey === viewKey) {
    renderMessagesInto(existingBox);
    const dmBtn = existingPanel.querySelector('[data-ch="dm"]');
    if (dmBtn) dmBtn.textContent = `✉️ 1:1 밀담 (${(state.dms || []).length})`;
    return;
  }

  tabViewport.innerHTML = `
    <div class="panel" id="chatTabPanel" data-view-key="${esc(viewKey)}">
      <div class="section-head">
        <h2>📻 부두 사건 무전 · RP 극장 · 1:1 밀담</h2>
        <div class="trade-controls">
          <div class="segmented" style="margin:0">
            <button type="button" class="seg-btn${isSys ? ' is-active' : ''}" data-ch="sys">🚨 사건·추격 무전</button>
            <button type="button" class="seg-btn${isRp ? ' is-active' : ''}" data-ch="rp">🎭 RP 극장</button>
            <button type="button" class="seg-btn${isDm ? ' is-active' : ''}" data-ch="dm">✉️ 1:1 밀담 (${(state.dms || []).length})</button>
          </div>
          <button type="button" id="openLiveChatFromRadioBtn" class="btn-amber-sm">💬 유저 실시간 채팅</button>
          <button type="button" id="chatTicketBtn" class="btn-ghost-sm">📮 건의·신고함</button>
        </div>
      </div>

      ${isSys ? `
        <p class="muted-line" style="margin:0 0 8px">
          누가 누구한테 쫓기고, 조직 다굴을 맞고, 사망·환생했는지 <strong>항구 실시간 사건 무전</strong>만 모아 수신합니다. 유저끼리 대화는 <strong>[💬 유저 실시간 채팅]</strong>을 이용해 주세요!
        </p>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <button type="button" class="rp-sub-btn${radioFilter === 'all' ? ' is-active' : ''}" data-radio-filter="all">📻 전체 사건</button>
          <button type="button" class="rp-sub-btn${radioFilter === 'chase' ? ' is-active' : ''}" data-radio-filter="chase">🥊 추격·다굴·사망·복수</button>
          <button type="button" class="rp-sub-btn${radioFilter === 'crime' ? ' is-active' : ''}" data-radio-filter="crime">🚨 검문·탈옥·현상금</button>
          <button type="button" class="rp-sub-btn${radioFilter === 'rumor' ? ' is-active' : ''}" data-radio-filter="rumor">📞 공중전화·속보</button>
        </div>
      ` : ''}

      ${isRp ? `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <button type="button" class="rp-sub-btn${rpSubChannel === 'rp_all' ? ' is-active' : ''}" data-rp-sub="rp_all">부두전체 RP</button>
          <button type="button" class="rp-sub-btn${rpSubChannel === 'rp_dist' ? ' is-active' : ''}" data-rp-sub="rp_dist">현재 부두 (${esc(curDist?.shortName || '-')})</button>
          <button type="button" class="rp-sub-btn${rpSubChannel === 'rp_side' ? ' is-active' : ''}" data-rp-sub="rp_side">진영 RP (${esc(mySect?.sideLabel || '-')})</button>
          <button type="button" class="rp-sub-btn${rpSubChannel === 'rp_sect' ? ' is-active' : ''}" data-rp-sub="rp_sect">단체 RP (${esc(mySect?.name || '선문')})</button>
        </div>
      ` : ''}

      <div class="chat-box" id="chatScrollBox"></div>

      ${isDm ? `
        <div id="dmSendForm" class="chat-form" role="group" aria-label="1:1 밀담 입력">
          <textarea id="dmToInput" rows="1" maxlength="40" class="chat-textarea" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" aria-autocomplete="none" placeholder="상대 아이디 (@제외)" style="max-width:170px;flex:0 1 170px"></textarea>
          <textarea id="dmTextInput" rows="1" maxlength="320" class="chat-textarea" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" aria-autocomplete="none" placeholder="당사자에게만 전달되는 1:1 비밀 밀담 입력 (Enter 발송)"></textarea>
          <button type="button" id="dmSendBtn" class="btn-amber-sm" ${!me ? 'disabled' : ''}>밀담 발송</button>
        </div>
      ` : isSys ? '' : `
        <div id="chatSendForm" class="chat-form" role="group" aria-label="RP 극장 입력">
          <textarea id="chatTextInput" rows="1" maxlength="240" class="chat-textarea" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-1p-ignore="true" data-lpignore="true" data-bwignore="true" aria-autocomplete="none" placeholder="${me ? `${rpLabelMap[rpSubChannel]} · *지문* 또는 /주사위 지원… (Enter 전송)` : '로그인 후 참여할 수 있습니다.'}" ${!me ? 'disabled' : ''}></textarea>
          <button type="button" id="chatDiceBtn" class="btn-ghost-sm" title="1~100 서버 주사위 굴리기" ${!me ? 'disabled' : ''}>🎲 주사위</button>
          <button type="button" id="chatSendBtn" class="btn-amber-sm" ${!me ? 'disabled' : ''}>전송</button>
        </div>
      `}
    </div>
  `;

  const box = tabViewport.querySelector('#chatScrollBox');
  if (box) {
    renderMessagesInto(box);
    box.scrollTop = box.scrollHeight;
  }

  tabViewport.querySelector('#openLiveChatFromRadioBtn')?.addEventListener('click', () => {
    const drawer = $('#liveChatDrawer');
    if (drawer?.classList.contains('hidden')) $('#liveChatFab')?.click();
  });

  tabViewport.querySelector('#chatTicketBtn')?.addEventListener('click', () => {
    if (!ticketDialog.open) ticketDialog.showModal();
  });

  tabViewport.querySelectorAll('[data-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      chatChannel = btn.dataset.ch;
      if (chatChannel === 'dm' && state?.me?.unreadDms > 0) callRpc('dm.markRead');
      renderChatTab();
    });
  });

  tabViewport.querySelectorAll('[data-radio-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      radioFilter = btn.dataset.radioFilter;
      renderChatTab();
    });
  });

  tabViewport.querySelectorAll('[data-rp-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      rpSubChannel = btn.dataset.rpSub;
      renderChatTab();
    });
  });

  tabViewport.querySelector('#chatDiceBtn')?.addEventListener('click', async () => {
    const sendCh = chatChannel === 'rp' ? rpSubChannel : chatChannel;
    const res = await callRpc('chat.send', { channel: sendCh, text: '/주사위' });
    if (!res.ok) toast(res.error, true);
  });

  const sendTabChat = async () => {
    const inp = tabViewport.querySelector('#chatTextInput');
    if (!inp) return;
    const text = inp.value.trim();
    if (!text) return;
    const sendCh = chatChannel === 'rp' ? rpSubChannel : chatChannel;
    const res = await callRpc('chat.send', { channel: sendCh, text });
    if (!res.ok) return toast(res.error, true);
    inp.value = '';
  };
  tabViewport.querySelector('#chatSendBtn')?.addEventListener('click', sendTabChat);
  tabViewport.querySelector('#chatTextInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendTabChat();
    }
  });

  const sendDmMsg = async () => {
    const toInp = tabViewport.querySelector('#dmToInput');
    const txtInp = tabViewport.querySelector('#dmTextInput');
    if (!toInp || !txtInp) return;
    const toUsername = toInp.value.trim();
    const text = txtInp.value.trim();
    if (!toUsername || !text) return toast('상대 아이디와 밀담 내용을 모두 입력해 주세요.', true);
    const res = await callRpc('dm.send', { toUsername, text });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) txtInp.value = '';
  };
  tabViewport.querySelector('#dmSendBtn')?.addEventListener('click', sendDmMsg);
  tabViewport.querySelector('#dmTextInput')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendDmMsg();
    }
  });
}

/* ---- 탭 5: 명부 · 시즌 계승 · 명예의 전당 ---- */
function renderHallTab() {
  const me = state.me;
  const lb = state.leaderboard || [];
  const hof = state.hallOfFame || [];
  const canChangeSect = me && (me.needsSectChoice || state.season.day === 1);

  const sectOptions = catalog.sects
    .map((s) => `<option value="${s.id}" ${me?.sectId === s.id ? 'selected' : ''}>[${s.sideLabel}] ${s.name} · ${s.noirName}</option>`)
    .join('');

  tabViewport.innerHTML = `
    <div class="grid-2">
      <div class="panel">
        <h2>내 구성원 명부 & 시즌 계승</h2>
        ${me ? `
          <form id="profileForm" class="stack-form">
            <div class="me-header">
              <div class="avatar-circle">
                ${me.avatarUrl ? `<img src="${esc(me.avatarUrl)}" alt="${esc(me.displayName)}">` : esc(me.displayName[0])}
              </div>
              <div>
                <label class="btn-ghost-sm" style="display:inline-block;cursor:pointer">
                  초상화 업로드 (192px 자동 압축)
                  <input type="file" id="avatarFileInput" accept="image/*" hidden>
                </label>
                <small class="hint" style="display:block;margin-top:4px">누적 참여 ${me.career?.seasonsPlayed || 1}시즌 · 누적 수익 ${(me.career?.totalProfit || 0).toLocaleString()}냥</small>
              </div>
            </div>
            <div class="field-row">
              <label class="field"><span>도호(활동명)</span><input type="text" name="displayName" value="${esc(me.displayName)}" maxlength="18"></label>
              <label class="field">
                <span>이번 시즌 선문 ${canChangeSect ? '(전향 가능!)' : '(차기 시즌 1일차 변경)'}</span>
                <select name="sectId" ${canChangeSect ? '' : 'disabled'}>${sectOptions}</select>
              </label>
            </div>
            <label class="field"><span>한 줄 소개 / 좌우명</span><input type="text" name="bio" value="${esc(me.bio || '')}" maxlength="90" placeholder="뒷골목에 남길 한마디"></label>
            <div class="field-row">
              <label class="field"><span>🏮 선문야사 시즌 1 동문 도호</span><input type="text" name="legacyS1Name" value="${esc(me.legacy?.s1Name || '')}" maxlength="18" placeholder="시즌1 활동명 연동"></label>
              <label class="field">
                <span>시즌 1 출신 선문</span>
                <select name="legacyS1SectId">
                  <option value="">선택 안 함</option>
                  ${catalog.sects.map((s) => `<option value="${s.id}" ${me.legacy?.s1SectId === s.id ? 'selected' : ''}>${s.name}</option>`).join('')}
                </select>
              </label>
            </div>
            <div>
              <strong>영구 계승 훈장 (${me.medalsCount})</strong>
              <p class="muted-line">${(me.medals || []).map((m) => `${m.icon} ${esc(m.label)}`).join(' · ') || '2주 시즌 결산 시 우승·MVP·백당왕 훈장이 영구 기록됩니다.'}</p>
            </div>
            <div class="trade-controls">
              <button type="submit" class="btn-amber-sm">명부 저장 ${me.needsSectChoice ? '· 이번 시즌 출정 확정' : ''}</button>
              <button type="button" id="logoutBtn" class="btn-danger-sm">로그아웃</button>
            </div>
          </form>
        ` : `
          <p class="muted-line">로그인하면 영구 계정·훈장·선문야사 시즌 1 동문 인장을 관리할 수 있습니다.</p>
          <button type="button" id="hallLoginBtn" class="btn-amber-sm" style="margin-top:8px">로그인 / 가입</button>
        `}
      </div>

      <div class="panel">
        <h2>제${state.season.number}시즌 서열표 (명성 TOP 20)</h2>
        <div class="table-wrap" style="margin-bottom:16px">
          <table class="data-table">
            <thead><tr><th>#</th><th>도호</th><th>선문</th><th>서열</th><th>명성</th></tr></thead>
            <tbody>
              ${lb.map((u, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(u.displayName)}</strong>${u.legacyS1Name ? ' 🏮' : ''}</td>
                  <td>${esc(u.sectName)}</td>
                  <td>${esc(u.rankTitle)}</td>
                  <td><strong>${u.fame.toLocaleString()}</strong></td>
                </tr>
              `).join('') || '<tr><td colspan="5">아직 참여자가 없습니다.</td></tr>'}
            </tbody>
          </table>
        </div>

        <h3>🏆 역대 2주 시즌 명예의 전당</h3>
        <div class="news-feed">
          ${hof.map((h) => `
            <div class="news-item">
              <strong>제${h.season}시즌 「${esc(h.scenarioName)}」 — ${esc(h.winnerLabel)} 승리 (${h.baekDistricts}:${h.heukDistricts})</strong>
              <p class="muted-line" style="margin:4px 0 0">👑 MVP: ${esc(h.mvpName)} (${h.mvpFame}) · 🍬 백당왕: ${esc(h.tycoonName)} (${h.tycoonProfit.toLocaleString()}냥)</p>
            </div>
          `).join('') || '<p class="muted-line">제1시즌이 진행 중입니다. 14일차 청산의 밤에 첫 전당 기록이 새겨집니다.</p>'}
        </div>
      </div>
    </div>
  `;

  tabViewport.querySelector('#hallLoginBtn')?.addEventListener('click', () => openAuthModal('login'));

  tabViewport.querySelector('#profileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('profile.update', {
      displayName: fd.get('displayName'),
      bio: fd.get('bio'),
      sectId: fd.get('sectId') || me.sectId,
      confirmSeasonSect: true,
      legacyS1Name: fd.get('legacyS1Name'),
      legacyS1SectId: fd.get('legacyS1SectId'),
    });
    toast(res.ok ? res.message : res.error, !res.ok);
  });

  tabViewport.querySelector('#avatarFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressAvatarFile(file);
      const token = localStorage.getItem(STORAGE_TOKEN_KEY) || '';
      const resp = await fetch('/api/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, dataUrl }),
      });
      const json = await resp.json();
      toast(json.ok ? '초상화를 갱신했습니다!' : json.error, !json.ok);
    } catch (err) {
      toast(err.message, true);
    }
  });

  tabViewport.querySelector('#logoutBtn')?.addEventListener('click', async () => {
    const token = localStorage.getItem(STORAGE_TOKEN_KEY) || '';
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    await callRpc('auth.logout', { token });
    toast('로그아웃했습니다.');
  });
}

/* ---------------- 초기화 ---------------- */
$$('[data-tab]').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

initDialogs();
initThemeAndWorkMode();
initSecretGmTriggers();
initAuthForms();
initLiveChatDrawer();
startClock();
connectWs();
