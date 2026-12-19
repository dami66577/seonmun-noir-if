/**
 * 선문야사: 흑야 IF — 서버 권위형 게임 엔진
 * - 12선문 동아시아 백당(설탕) 밀수 느와르 · 2주(14일) 시즌 리셋 상시 운영
 * - 시즌 1 동문 연동 & 영구 계정/훈장/명예의 전당 계승
 * - 공용 스냅샷 베이스 1회 계산으로 CPU/Egress 절감
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import {
  GAME_META,
  SEASON_SCENARIOS,
  SECTS,
  SECT_MAP,
  DISTRICTS,
  DISTRICT_MAP,
  NIGHT_WEATHERS,
  COMMODITIES,
  COMMODITY_MAP,
  GEAR_ITEMS,
  GEAR_MAP,
  getRankForFame,
  getSeasonPhase,
} from './catalog.js';
import {
  hashPassword,
  verifyPassword,
  issueSessionToken,
  revokeUserSessions,
  generateInviteCode,
  normalizeInviteCode,
  isInviteRequired,
  validateAndConsumeInvite,
} from './auth.js';
import {
  normalizeS1Url,
  resolveS1AuthUrl,
  isS1OnlyMode,
  mapSeason1Sect,
  authenticateWithSeason1,
  extractUsersFromS1Backup,
} from './s1Bridge.js';
import {
  createInitialNoirState,
  ensureNoirState,
  resetNoirForNewSeason,
  enlistAsSpy,
  performSpySabotage,
  accuseSpy,
  claimBoss,
  setBossRally,
  signCoup,
  postBounty,
  huntBounty,
  proposeBloodOath,
  acceptBloodOath,
  betrayBloodOath,
  placeBlindBid,
  settleBlindAuction,
  sendAnonymousPayphone,
  pledgePawnLoan,
  redeemPawnLoan,
  expirePawnLoans,
  robPlayerCargo,
  saveDuelLoadout,
  healClinicPatient,
  declareTurfWar,
  startPurgeTrial,
  votePurgeTrial,
  settleExpiredNoirEvents,
  pushKillFeed,
  buildPublicNoirSnapshot,
} from './noirOps.js';
import {
  ensureNoirV2State,
  addAutoBounty,
  sendExtortion,
  respondExtortion,
  collectRacketVault,
  attemptJailBreakout,
  ambushConvoyRescue,
  visitDetainee,
  executeUnderworldContract,
  manipulateMarket,
  startSaltRoulette,
  pullSaltRoulette,
  settleExpiredNoirV2,
  buildPublicNoirV2Snapshot,
} from './noirOpsV2.js';
import {
  ensureNpcs,
  refreshNpcsDaily,
  ensureUserVitalState,
  isUserDead,
  maybeTravelSectAmbush,
  reincarnateUser,
  clinicPatchUpHp,
  duelNpc,
  assassinateNpc,
  interrogateNpc,
  recruitNpcSpy,
  buildPublicNpcSnapshot,
} from './noirNpcs.js';
import {
  HARBOR_CORPS,
  ensureVaultV3State,
  generateRadioStations,
  startCustomsShift,
  judgeCustomsVisitor,
  tuneRadioFrequency,
  serveBarDrink,
  startVaultBreach,
  pickVaultBreachCell,
  runFixerOrConvoy,
  buyOrUpgradeFront,
  launderViaFront,
  payDailyFrontIncome,
  playPrisonersDilemma,
  openShortPosition,
  closeShortPosition,
  checkShortMarginCalls,
  tradeCorpShare,
  payDailyCorpDividends,
  buildPublicVaultV3Snapshot,
  buildPersonalVaultV3Snapshot,
} from './noirVaultV3.js';

const MAX_CHAT_MESSAGES = 240;
const MAX_NEWS_ARTICLES = 36;
const MAX_MARKET_ORDERS = 60;
const MAX_HALL_OF_FAME = 30;
const MAX_DMS_PER_USER = 60;
const MAX_TICKETS = 120;

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function makeId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function cleanText(raw, maxLen = 200) {
  return String(raw ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function cleanMultilineText(raw, maxLen = 4000) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

function normalizeUsernameKey(raw) {
  return cleanText(raw, 40).normalize('NFC').toLowerCase();
}

export function getKstDateKey(ts = Date.now()) {
  return new Date(ts + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function createInitialDistricts() {
  const out = {};
  for (const d of DISTRICTS) {
    out[d.id] = {
      id: d.id,
      owner: d.defaultOwner, // 'baek' | 'heuk' | 'contested'
      baekScore: d.defaultOwner === 'baek' ? 60 : d.defaultOwner === 'contested' ? 50 : 20,
      heukScore: d.defaultOwner === 'heuk' ? 60 : d.defaultOwner === 'contested' ? 50 : 20,
      customsAlert: false,
      lastActor: null,
      updatedAt: Date.now(),
    };
  }
  return out;
}

const MAX_MARKET_HISTORY = 24;
const ONE_HOUR_MS = 60 * 60 * 1000;

function calcBailAmount(user) {
  const sect = SECT_MAP[user.season?.sectId] || SECTS[0];
  const base = 450 + Math.round((user.season?.heat || 0) * 5);
  return sect.id === 'cheonggeom' ? Math.round(base * 0.6) : base; // 청검법무 변호사 할인 40%
}

function makeRumor(prices, nextForecast) {
  const target = COMMODITIES[randInt(0, COMMODITIES.length - 1)];
  const realDir = nextForecast?.[target.id]?.dir ?? 0;
  const isTruth = Math.random() < 0.7; // 70% 진짜, 30% 가짜 찌라시
  const claimedDir = isTruth ? (realDir || 1) : (realDir >= 0 ? -1 : 1);
  const upLines = [
    `제0부두 하역반 소문: ${target.name} 입항선이 해무로 연착돼 시세가 뛸 거라더라.`,
    `혈련가 요정 마담이 ${target.name} 물량을 대거 매집 중이라는 찌라시가 돌고 있다.`,
    `화후 양과자점 백율석 사장이 ${target.name} 재고가 바닥났다고 탄식했대.`,
  ];
  const downLines = [
    `운무부두에 ${target.name} 밀수선 두 척이 한꺼번에 들어와 값이 쏟아질 거라더라.`,
    `세관이 ${target.name} 창고를 급습한다는 소문에 큰손들이 물량을 던지고 있대.`,
    `부두 상인들이 ${target.name} 시세가 고점이라며 슬슬 손을 털고 있다는 풍문이다.`,
  ];
  const pool = claimedDir > 0 ? upLines : downLines;
  return {
    id: makeId('rmr'),
    commodityId: target.id,
    text: pool[randInt(0, pool.length - 1)],
    claimedDir,
    createdAt: Date.now(),
  };
}

function rollMarketPrices(prevMarket, scenario, day, { keepCustoms = false } = {}) {
  const prices = {};
  const trends = {};
  const nextForecast = {};
  const vol = scenario?.priceVolatility || 1.0;

  for (const item of COMMODITIES) {
    const prev = prevMarket?.prices?.[item.id] ?? item.basePrice;
    const hintedDir = prevMarket?.nextForecast?.[item.id]?.dir ?? 0;
    const swing = (Math.random() * 0.24 - 0.12 + hintedDir * 0.12) * vol;
    let nextPrice = Math.round(prev * (1 + swing));
    // 펀더멘털 평균 회귀 보정
    if (nextPrice > item.maxPrice * 0.88) nextPrice -= Math.round((nextPrice - item.basePrice) * 0.26);
    if (nextPrice < item.minPrice * 1.12) nextPrice += Math.round((item.basePrice - nextPrice) * 0.26);
    if (scenario?.id === 'chairmans_will' && item.id === 'secret_ledger') nextPrice = Math.round(nextPrice * 1.08);
    if (scenario?.id === 'winter_nightmarket' && (item.id === 'sugar_cube' || item.id === 'black_tea' || item.id === 'milk_tea_set')) {
      nextPrice = Math.round(nextPrice * 1.08);
    }
    nextPrice = clamp(nextPrice, item.minPrice, item.maxPrice);
    prices[item.id] = nextPrice;
    trends[item.id] = nextPrice - prev;

    const dir = Math.random() < 0.36 ? 1 : Math.random() < 0.72 ? -1 : 0;
    nextForecast[item.id] = {
      dir,
      label: dir > 0 ? '강세 예고 ▲' : dir < 0 ? '약세 예고 ▼' : '보합세 ─',
    };
  }

  const combatDistricts = DISTRICTS.filter((d) => !d.isSanctuary).map((d) => d.id);
  const customsDistrictId = keepCustoms && prevMarket?.customsDistrictId
    ? prevMarket.customsDistrictId
    : (prevMarket?.nextCustomsDistrictId || combatDistricts[randInt(0, combatDistricts.length - 1)]);
  const nextCustomsDistrictId = keepCustoms && prevMarket?.nextCustomsDistrictId
    ? prevMarket.nextCustomsDistrictId
    : combatDistricts[randInt(0, combatDistricts.length - 1)];

  const tick = (prevMarket?.tick || 0) + 1;
  const round = keepCustoms ? (prevMarket?.round || 1) : (prevMarket?.round || 0) + 1;
  const prevHist = Array.isArray(prevMarket?.history) ? prevMarket.history : [];
  const label = `D${day}·T${tick}`;
  const history = [...prevHist, { tick, day, label, prices: { ...prices }, at: Date.now() }].slice(-MAX_MARKET_HISTORY);

  const prevRumors = Array.isArray(prevMarket?.rumors) ? prevMarket.rumors : [];
  const rumors = [makeRumor(prices, nextForecast), ...prevRumors].slice(0, 6);

  return {
    round,
    tick,
    day,
    prices,
    trends,
    nextForecast,
    customsDistrictId,
    nextCustomsDistrictId,
    history,
    rumors,
    updatedAt: Date.now(),
  };
}

function createWarmedMarket(scenario, day) {
  let m = null;
  for (let i = 0; i < 14; i += 1) {
    m = rollMarketPrices(m, scenario, day, { keepCustoms: i > 0 });
  }
  m.round = 1;
  return m;
}

export function tickMarketPrices(state) {
  const scenario = getCurrentScenario(state);
  state.market = rollMarketPrices(state.market, scenario, state.season.day || 1, { keepCustoms: true });
  checkShortMarginCalls(state, { addNews, addSystemChat, pushDm });
  return state.market;
}

function createFreshSeasonData(sectId = 'hwayang', keepChoice = false) {
  const validSect = SECT_MAP[sectId] ? sectId : 'hwayang';
  const startDist = SECT_MAP[validSect]?.homeDistrictId || 'hwahu_bakery';
  return {
    sectId: validSect,
    needsSectChoice: !keepChoice,
    currentDistrictId: startDist,
    travel: null, // { fromId, toId, startedAt, arriveAt, line }
    lastDmReadAt: 0,
    silver: 600,
    fame: 0,
    ap: GAME_META.maxAp,
    lastApAt: Date.now(),
    inventory: {
      raw_sugar: 2,
      white_sugar: 0,
      sugar_cube: 0,
      black_tea: 1,
      milk_tea_set: 0,
      yunnan_tea: 1,
      secret_ledger: 0,
      antique_watch: 0,
    },
    avgCosts: {
      raw_sugar: 120,
      black_tea: 230,
      yunnan_tea: 260,
    },
    gear: {
      forged_pass: 1,
      bodyguard_kit: 0,
      hwahu_castella: 1,
      baekyak_tonic: 0,
      wiretap_report: 0,
    },
    heat: 0, // 세관 주의도 (0~100)
    hospitalUntil: 0, // 중상(입원) 종료 시각
    detainedUntil: 0, // 불시검문 세관 유치장 1시간 수감 종료 시각
    detainReason: '',
    bailAmount: 0,
    isSpy: false,
    spyForSide: null,
    spySuspicion: 0,
    bloodBrotherId: null,
    betrayerMark: false,
    customsImmunityUntil: 0,
    castellaUsedDay: 0,
    castellaCountToday: 0,
    intelUnlockedRound: 0,
    seasonProfit: 0,
    districtOps: 0,
    articlesPublished: 0,
    saltScamsSuccess: 0,
    saltScamsCaught: 0,
  };
}

export function createInitialState(env = process.env) {
  const scenario = SEASON_SCENARIOS[0];
  const now = Date.now();
  const state = {
    version: 1,
    config: {
      inviteOnly: isInviteRequired({ config: {} }, env),
      s1Only: isS1OnlyMode({ config: {} }, env),
      s1AuthUrl: normalizeS1Url(env.S1_AUTH_URL || ''),
      hwahugakOpen: true,
      bannerNotice: '',
      bannerAt: 0,
    },
    season: {
      number: 1,
      day: 1,
      totalDays: GAME_META.seasonDays,
      scenarioId: scenario.id,
      startedAt: now,
      endsAt: now + GAME_META.seasonDays * 24 * 60 * 60 * 1000,
      baekPoints: 0,
      heukPoints: 0,
      neutralTrades: 0,
      round: 1,
      lastRolloverKstDate: getKstDateKey(now),
    },
    districts: createInitialDistricts(),
    market: createWarmedMarket(scenario, 1),
    noir: createInitialNoirState(),
    users: {},
    usernames: {}, // lowercase username -> userId
    sessions: {},
    invites: {},
    orders: [], // 유저 간 암시장 직매 / 중립 길드 의뢰
    news: [
      {
        id: makeId('news'),
        season: 1,
        day: 1,
        category: '호외',
        headline: '장마 속 제0부두에 순도 99% 백당선 입항 — 백도·흑도 전면 경계령',
        subhead: '백약곡 정제소 밤샘 가동 · 화후 양과자점 "각설탕 물량 비상"',
        body: '새벽 안개를 뚫고 한빙보세창고에 대형 사탕수수·백당 화물선이 닻을 내렸다. 백도 5대 상회와 흑도 3대 방파는 즉각 부두로 연락원을 급파했으며, 중립 4길드(백약곡·현천기문·천공각·자칭 화후각)에도 의뢰가 폭주하고 있다.',
        quote: '설탕과 불을 다스리는 자가 이 도시를 먹입니다!',
        quoteBy: '백율석 (화후각)',
        authorName: '현천정보국 편집부',
        authorSect: 'hyeoncheon',
        createdAt: now,
      },
    ],
    chat: [
      {
        id: makeId('chat'),
        channel: 'all',
        userId: 'system',
        name: '흑야판 속보',
        sectId: 'hyeoncheon',
        text: '《선문야사: 흑야 IF》 제1시즌이 개막했습니다! 제0부두 백당 시세를 확인하고 소속 선문의 세력을 넓혀 보세요.',
        createdAt: now,
        reports: [],
        hidden: false,
      },
    ],
    dms: {}, // userId -> Array<dm>
    tickets: [],
    hallOfFame: [],
    stats: {
      totalTrades: 0,
      totalSaltScams: 0,
    },
  };

  // 기본 운영자용/초기 테스트 초대 코드 1개 자동 시드
  const seedCode = normalizeInviteCode(env.INITIAL_INVITE_CODE || 'NOIR-S1-OPEN');
  state.invites[seedCode] = {
    code: seedCode,
    label: '선문야사 시즌1 동문 오픈 코드',
    maxUses: 500,
    usedCount: 0,
    usedBy: [],
    revoked: false,
    createdAt: now,
  };
  state.legacyDirectory = {};
  state.rebootVersion = 4;
  ensureNpcs(state);
  ensureVaultV3State(state);

  return state;
}

/** v3 느와르 대격변 리부트 초기화: 계정·비밀번호·아바타·시즌1 연동·초대코드는 보존하고 제1시즌 1일차로 깔끔하게 초기화! */
export function rebootToSeason1V3(state, reason = '느와르 대격변 시즌 1 리부트 초기화') {
  const now = Date.now();
  const scenario = SEASON_SCENARIOS[0];
  state.rebootVersion = 4;
  state.season = {
    number: 1,
    day: 1,
    totalDays: GAME_META.seasonDays,
    scenarioId: scenario.id,
    startedAt: now,
    endsAt: now + GAME_META.seasonDays * 24 * 60 * 60 * 1000,
    baekPoints: 0,
    heukPoints: 0,
    neutralTrades: 0,
    round: 1,
    lastRolloverKstDate: getKstDateKey(now),
  };
  state.districts = createInitialDistricts();
  state.market = createWarmedMarket(scenario, 1);
  state.orders = [];
  state.dms = {};
  state.hallOfFame = [];
  state.stats = { totalTrades: 0, totalSaltScams: 0 };
  resetNoirForNewSeason(state);
  ensureNpcs(state);
  ensureVaultV3State(state);
  state.noir.radioStations = generateRadioStations(state);

  for (const user of Object.values(state.users || {})) {
    const keepSect = user.season?.sectId || user.lastSectId || 'hwayang';
    user.lastSectId = keepSect;
    user.season = createFreshSeasonData(keepSect, true);
    user.season.fronts = {};
    user.season.epithets = [];
    user.season.activeEpithet = '';
    user.career = { seasonsPlayed: 1, totalProfit: 0, totalDistrictOps: 0, totalArticles: 0, medals: [] };
  }

  state.news = [
    {
      id: makeId('news'),
      season: 1,
      day: 1,
      category: '대격변',
      headline: '《선문야사: 흑야 IF》 도트 대격변 리부트 — 제0부두 100인 암흑가 전면 개막!',
      subhead: '고퀄 도트 지도 · 100인 NPC 다굴 & 복수귀 환생 · 세관 검문 · FM 도청 · 바텐딩 · 약국/국수집/다방 세탁',
      body: `${reason} 완료! 10개 부두에 살아있는 100명의 NPC와 비밀 밀정들이 배치되었으며, 매일 한국시간 00:00(자정) 정산 체계로 새 2주 시즌이 막을 올렸습니다.`,
      quote: '주식판만 보던 시대는 끝났다. 오늘 밤 제0부두의 진짜 주인을 가린다.',
      quoteBy: '제선웅 (현천기문)',
      authorName: '흑야판 편집국',
      authorSect: 'hyeoncheon',
      createdAt: now,
    },
  ];
  state.chat = [
    {
      id: makeId('chat'),
      channel: 'all',
      userId: 'system',
      name: '흑야판 속보',
      sectId: 'hyeoncheon',
      text: '🔥 [느와르 대격변 리부트 완료!] 제1시즌 1일차로 깔끔하게 초기화되었습니다! (도트 지도 · 살아있는 NPC 100명 · 조직 다굴 사망/복수귀 환생 · 암흑 공작소 오픈)',
      createdAt: now,
      reports: [],
      hidden: false,
    },
  ];
  return { ok: true, season: 1, day: 1 };
}

/** v4 완전 백지 초기화: 서버 설정·초대코드·시즌1 동문 연동부만 남기고 모든 유저/체류자/세션/채팅/뉴스/시세를 싹 밀어 처음부터 재개장! */
export function fullWipeToFreshStartV4(state, reason = '도트 대격변 · 100인 암흑가 전면 백지 초기화') {
  const now = Date.now();
  const scenario = SEASON_SCENARIOS[0];
  state.rebootVersion = 4;
  state.users = {};
  state.usernames = {};
  state.sessions = {};
  state.orders = [];
  state.dms = {};
  state.tickets = [];
  state.hallOfFame = [];
  state.stats = { totalTrades: 0, totalSaltScams: 0 };
  if (state.invites && typeof state.invites === 'object') {
    for (const inv of Object.values(state.invites)) {
      if (!inv || inv.revoked) continue;
      inv.usedCount = 0;
      inv.usedBy = [];
    }
  }
  state.season = {
    number: 1,
    day: 1,
    totalDays: GAME_META.seasonDays,
    scenarioId: scenario.id,
    startedAt: now,
    endsAt: now + GAME_META.seasonDays * 24 * 60 * 60 * 1000,
    baekPoints: 0,
    heukPoints: 0,
    neutralTrades: 0,
    round: 1,
    lastRolloverKstDate: getKstDateKey(now),
  };
  state.districts = createInitialDistricts();
  state.market = createWarmedMarket(scenario, 1);
  resetNoirForNewSeason(state);
  ensureNpcs(state);
  ensureVaultV3State(state);
  state.noir.radioStations = generateRadioStations(state);
  userScanCache.delete(state);

  state.news = [
    {
      id: makeId('news'),
      season: 1,
      day: 1,
      category: '개장',
      headline: '《선문야사: 흑야 IF》 그랜드 리부트 — 제0부두 백지 개장!',
      subhead: '고퀄 도트 항구 지도 · 100인 NPC 조직 다굴 & 복수귀 환생 · 암흑 공작소 · 위장업소 세탁 전면 오픈',
      body: `${reason} 완료! 기존 체류자와 잔류 기록을 모두 정리하고 제1시즌 1일차로 완전히 새롭게 출발합니다. 시즌 1 동문은 기존 아이디·비밀번호로 바로 입장할 수 있으며, 상단 [📜 패치노트]에서 전체 변경 사항을 확인하세요.`,
      quote: '모든 빚과 기록은 바닷속에 가라앉혔다. 오늘 밤, 제0부두는 처음부터 다시 시작한다.',
      quoteBy: '제선웅 (현천기문)',
      authorName: '흑야판 편집국',
      authorSect: 'hyeoncheon',
      createdAt: now,
    },
  ];
  state.chat = [
    {
      id: makeId('chat'),
      channel: 'all',
      userId: 'system',
      name: '흑야판 속보',
      sectId: 'hyeoncheon',
      text: '🔥 [서버 전면 초기화 · 제1시즌 1일차 백지 개장!] 기존 체류자·기록을 모두 정리하고 고퀄 도트 지도 + 100인 NPC 다굴 사망/복수귀 환생 + 암흑 공작소 체제로 새롭게 시작합니다! 상단 [📜 패치노트]를 확인해 주세요.',
      createdAt: now,
      reports: [],
      hidden: false,
    },
  ];
  return { ok: true, season: 1, day: 1, fullWipe: true };
}

export function ensureStateIntegrity(state, env = process.env) {
  if (!state || typeof state !== 'object') return createInitialState(env);
  if (!state.config) {
    state.config = {
      inviteOnly: isInviteRequired({ config: {} }, env),
      s1Only: isS1OnlyMode({ config: {} }, env),
      s1AuthUrl: normalizeS1Url(env.S1_AUTH_URL || ''),
      hwahugakOpen: true,
      bannerNotice: '',
      bannerAt: 0,
    };
  }
  if (typeof state.config.s1Only !== 'boolean') {
    state.config.s1Only = isS1OnlyMode({ config: {} }, env);
  }
  if (typeof state.config.s1AuthUrl !== 'string') {
    state.config.s1AuthUrl = normalizeS1Url(env.S1_AUTH_URL || '');
  } else if (!state.config.s1AuthUrl && env.S1_AUTH_URL) {
    state.config.s1AuthUrl = normalizeS1Url(env.S1_AUTH_URL);
  }
  if (!state.season) state.season = createInitialState(env).season;
  if (!state.season.lastRolloverKstDate) {
    state.season.lastRolloverKstDate = getKstDateKey(Date.now());
  }
  if (!state.districts) state.districts = createInitialDistricts();
  if (!state.market || !Array.isArray(state.market.history) || state.market.history.length < 3) {
    state.market = createWarmedMarket(getCurrentScenario(state), state.season.day || 1);
  }
  for (const c of COMMODITIES) {
    if (!state.market.prices[c.id]) state.market.prices[c.id] = c.basePrice;
    if (state.market.trends[c.id] === undefined) state.market.trends[c.id] = 0;
  }
  if (!state.users) state.users = {};
  if (!state.usernames) state.usernames = {};
  if (!state.sessions) state.sessions = {};
  if (!state.invites) state.invites = {};
  if (!Array.isArray(state.orders)) state.orders = [];
  if (!Array.isArray(state.news)) state.news = [];
  if (!Array.isArray(state.chat)) state.chat = [];
  if (!state.dms) state.dms = {};
  if (!Array.isArray(state.tickets)) state.tickets = [];
  if (!Array.isArray(state.hallOfFame)) state.hallOfFame = [];
  if (!state.stats) state.stats = { totalTrades: 0, totalSaltScams: 0 };
  if (!state.legacyDirectory) state.legacyDirectory = {};
  // 기존 저장된 키도 NFC·소문자 기준으로 재인덱싱 (iOS/macOS 한글 자소 분리 로그인 실패 방지)
  for (const [k, v] of Object.entries(state.legacyDirectory)) {
    const nk = normalizeUsernameKey(v?.username || k);
    if (nk && nk !== k) {
      state.legacyDirectory[nk] = { ...v, username: nk };
      delete state.legacyDirectory[k];
    }
  }
  for (const [k, uid] of Object.entries(state.usernames)) {
    const nk = normalizeUsernameKey(k);
    if (nk && nk !== k) {
      state.usernames[nk] = uid;
      delete state.usernames[k];
    }
  }
  ensureNoirState(state);

  // 구버전(/data/state.json, rebootVersion < 4) 최초 부팅 시 1회 자동 완전 백지 초기화! (체류자·구기록 일괄 정리)
  if ((state.rebootVersion || 0) < 4) {
    if (
      env.SKIP_V4_WIPE !== '1' &&
      (Object.keys(state.users).length > 0 || state.chat.length > 0 || (state.season?.day || 1) > 1 || (state.season?.number || 1) > 1)
    ) {
      fullWipeToFreshStartV4(state, '도트 대격변 · 100인 암흑가 전면 백지 초기화');
    } else {
      state.rebootVersion = 4;
    }
  }
  ensureNpcs(state);
  ensureVaultV3State(state);

  // 기존 유저 필수 필드 보정
  for (const user of Object.values(state.users)) {
    if (!user.season) user.season = createFreshSeasonData(user.lastSectId || 'hwayang', true);
    if (!user.season.currentDistrictId) {
      user.season.currentDistrictId = SECT_MAP[user.season.sectId]?.homeDistrictId || 'hwahu_bakery';
    }
    if (!user.season.avgCosts) user.season.avgCosts = {};
    if (user.season.black_tea === undefined && user.season.inventory.black_tea === undefined) {
      user.season.inventory.black_tea = 0;
      user.season.inventory.milk_tea_set = 0;
    }
    if (user.season.detainedUntil === undefined) {
      user.season.detainedUntil = 0;
      user.season.detainReason = '';
      user.season.bailAmount = 0;
    }
    if (!user.career) {
      user.career = { seasonsPlayed: 1, totalProfit: 0, totalDistrictOps: 0, totalArticles: 0, medals: [] };
    }
    if (!user.legacy) user.legacy = { s1Name: '', s1SectId: '', verifiedAt: 0 };
    if (!Array.isArray(user.blockedIds)) user.blockedIds = [];
  }
  for (const d of DISTRICTS) {
    if (!state.districts[d.id]) {
      state.districts[d.id] = {
        id: d.id,
        owner: d.defaultOwner,
        baekScore: d.defaultOwner === 'baek' ? 60 : d.defaultOwner === 'contested' ? 50 : 20,
        heukScore: d.defaultOwner === 'heuk' ? 60 : d.defaultOwner === 'contested' ? 50 : 20,
        customsAlert: false,
        lastActor: null,
        updatedAt: Date.now(),
      };
    }
  }
  return state;
}

export function getCurrentScenario(state) {
  return SEASON_SCENARIOS.find((s) => s.id === state.season.scenarioId) || SEASON_SCENARIOS[0];
}

export function syncUserAp(user) {
  const s = user.season;
  const now = Date.now();
  const intervalMs = GAME_META.apRegenMinutes * 60 * 1000;
  if (!s.lastApAt) s.lastApAt = now;
  if (s.ap >= GAME_META.maxAp) {
    // 풀 AP 상태에서는 기준 시각을 최신으로 유지해, 소모 직후부터 정확히 회복 카운트다운 시작
    s.lastApAt = now;
  } else {
    const elapsed = now - s.lastApAt;
    if (elapsed >= intervalMs) {
      const gained = Math.floor(elapsed / intervalMs);
      s.ap = Math.min(GAME_META.maxAp, s.ap + gained);
      s.lastApAt = s.ap >= GAME_META.maxAp ? now : s.lastApAt + gained * intervalMs;
    }
  }
  // 주의도(heat) 자연 냉각: 5분마다 자동으로 -2%씩 서서히 식음
  if (!s.lastHeatCoolAt) s.lastHeatCoolAt = now;
  if ((s.heat || 0) > 0) {
    const coolSteps = Math.floor((now - s.lastHeatCoolAt) / intervalMs);
    if (coolSteps > 0) {
      s.heat = Math.max(0, s.heat - coolSteps * 2);
      s.lastHeatCoolAt = s.heat === 0 ? now : s.lastHeatCoolAt + coolSteps * intervalMs;
    }
  } else {
    s.lastHeatCoolAt = now;
  }
  if (s.hospitalUntil && now >= s.hospitalUntil) {
    s.hospitalUntil = 0;
  }
  if (s.detainedUntil && now >= s.detainedUntil) {
    s.detainedUntil = 0;
    s.detainReason = '';
    s.bailAmount = 0;
  }
  if (s.travel && now >= s.travel.arriveAt) {
    s.currentDistrictId = s.travel.toId;
    s.travel = null;
  }
  return s.ap;
}

function detainUserOneHour(state, user, reason, headlineText) {
  const sect = SECT_MAP[user.season.sectId] || SECTS[0];
  const bail = calcBailAmount(user);
  user.season.detainedUntil = Date.now() + ONE_HOUR_MS;
  user.season.detainReason = reason;
  user.season.bailAmount = bail;
  user.season.travel = null;
  addNews(state, {
    category: '불시검문',
    headline: headlineText,
    subhead: `${sect.noirName} ${user.displayName}, 실제 시간 1시간 세관 유치장 수감 (보석금 ${bail.toLocaleString()}냥)`,
    body: `${reason} 보석금을 납부하거나 동료가 보석 구출을 해 주면 즉시 석방됩니다.`,
    quote: '진짜 카스텔라 구울 설탕이라니까요! 저 좀 꺼내 주세요!',
    quoteBy: user.displayName,
    authorName: '항만 특별검문반',
    authorSect: 'cheonggeom',
  });
  pushKillFeed(state, {
    kind: 'jail',
    text: `🚔 [유치장] ${user.displayName}, "설탕입니다!" 우기다 1시간 연행 (보석금 ${bail.toLocaleString()}냥)`,
  });
  return bail;
}

export function payBail(state, user) {
  syncUserAp(user);
  if (!user.season.detainedUntil || user.season.detainedUntil <= Date.now()) {
    return { ok: false, error: '현재 수감 상태가 아닙니다.' };
  }
  const bail = user.season.bailAmount || calcBailAmount(user);
  if (user.season.silver < bail) {
    return { ok: false, error: `보석금 ${bail.toLocaleString()}냥이 부족합니다. 부두 무전으로 동문에게 보석 구출을 요청해 보세요!` };
  }
  user.season.silver -= bail;
  user.season.detainedUntil = 0;
  user.season.detainReason = '';
  user.season.bailAmount = 0;
  user.season.heat = Math.max(0, user.season.heat - 20);
  return { ok: true, message: `보석금 ${bail.toLocaleString()}냥을 납부하고 세관 유치장에서 즉시 석방되었습니다!` };
}

export function rescueDetainee(state, rescuer, { targetUserId }) {
  syncUserAp(rescuer);
  if (rescuer.season.detainedUntil > Date.now()) {
    return { ok: false, error: '본인이 수감 중일 때는 타인을 구출할 수 없습니다.' };
  }
  const target = state.users[targetUserId];
  if (!target) return { ok: false, error: '구출할 대상을 찾을 수 없습니다.' };
  syncUserAp(target);
  if (!target.season.detainedUntil || target.season.detainedUntil <= Date.now()) {
    return { ok: false, error: '이미 석방된 구성원입니다.' };
  }
  const isBrother = rescuer.season.bloodBrotherId === target.id;
  const rawBail = target.season.bailAmount || calcBailAmount(target);
  const bail = isBrother ? Math.round(rawBail * 0.7) : rawBail;
  if (rescuer.season.silver < bail) {
    return { ok: false, error: `대납 보석금 ${bail.toLocaleString()}냥이 부족합니다.` };
  }
  rescuer.season.silver -= bail;
  rescuer.season.fame += 35;
  target.season.detainedUntil = 0;
  target.season.detainReason = '';
  target.season.bailAmount = 0;
  target.season.heat = Math.max(0, target.season.heat - 20);

  pushDm(state, target.id, {
    fromId: rescuer.id,
    fromName: rescuer.displayName,
    fromSect: rescuer.season.sectId,
    toName: target.displayName,
    text: `보석금 ${bail.toLocaleString()}냥을 대신 내고 유치장에서 꺼내 주었습니다! 빚은 잊지 마십시오.`,
  });
  addNews(state, {
    category: '보석',
    headline: formatKr('{rescuer}, 보석금 {bail}냥 쾌척해 {target} 전격 구출!', {
      rescuer: rescuer.displayName,
      bail: bail.toLocaleString(),
      target: target.displayName,
    }),
    subhead: '뒷골목 의리 빛났다… 세관 유치장 앞 검은 세단 대기',
    body: formatKr('{rescuer|이/가} 1시간 수감 중이던 {target|을/를} 위해 보석금을 대납했다.', {
      rescuer: rescuer.displayName,
      target: target.displayName,
    }),
    quote: '우리 식구를 차가운 유치장에 둘 순 없지요.',
    quoteBy: rescuer.displayName,
    authorName: '흑야판 사회부',
    authorSect: rescuer.season.sectId,
  });
  return { ok: true, targetUserId: target.id, message: `${target.displayName}님의 보석금 ${bail.toLocaleString()}냥을 대납해 구출했습니다! (+명성 35)` };
}

export function ensureDailyMissions(state, user) {
  const curDay = state.season?.day || 1;
  const dm = user.season.dailyMissions;
  if (!dm || dm.day !== curDay) {
    user.season.dailyMissions = {
      day: curDay,
      trade: false,
      op: false,
      chat: false,
      claimed: { trade: false, op: false, chat: false },
      allBonusClaimed: false,
    };
  }
  return user.season.dailyMissions;
}

export function markDailyMission(state, user, kind) {
  if (!user || !['trade', 'op', 'chat'].includes(kind)) return false;
  const dm = ensureDailyMissions(state, user);
  if (dm[kind]) return false;
  dm[kind] = true;
  return true;
}

const DAILY_MISSION_REWARDS = Object.freeze({
  trade: { label: '백당·홍차 첫 거래', silver: 150, fame: 10, ap: 0 },
  op: { label: '부두 이동·구역 작전', silver: 150, fame: 15, ap: 0 },
  chat: { label: '부두 무전·RP 첫 인사', silver: 120, fame: 8, ap: 1 },
});

export function claimDailyMission(state, user, kind) {
  if (!DAILY_MISSION_REWARDS[kind]) return { ok: false, error: '알 수 없는 일일 지령입니다.' };
  const dm = ensureDailyMissions(state, user);
  if (!dm[kind]) return { ok: false, error: '아직 달성하지 못한 지령입니다.' };
  if (dm.claimed[kind]) return { ok: false, error: '이미 수령한 지령 보상입니다.' };

  const rw = DAILY_MISSION_REWARDS[kind];
  dm.claimed[kind] = true;
  user.season.silver += rw.silver;
  user.season.fame += rw.fame;
  if (rw.ap > 0) user.season.ap = Math.min(GAME_META.maxAp + 4, (user.season.ap || 0) + rw.ap);

  let bonusNote = '';
  if (dm.claimed.trade && dm.claimed.op && dm.claimed.chat && !dm.allBonusClaimed) {
    dm.allBonusClaimed = true;
    user.season.silver += 200;
    bonusNote = ' · 🎉 오늘의 3종 지령 올클리어 보너스 +200냥!';
  }
  return {
    ok: true,
    message: `📋 [${rw.label}] 수령 완료! 은화 +${rw.silver}냥${rw.fame ? ` · 명성 +${rw.fame}` : ''}${rw.ap ? ` · AP +${rw.ap}` : ''}${bonusNote}`,
  };
}

export function startTravel(state, user, { districtId }) {
  syncUserAp(user);
  if (isUserDead(user)) {
    return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
  }
  if (user.season.detainedUntil > Date.now()) {
    return { ok: false, error: '세관 유치장에 수감 중입니다. 1시간을 버티거나 보석금을 내고 석방되어야 이동할 수 있습니다.' };
  }
  const target = DISTRICT_MAP[districtId];
  if (!target) return { ok: false, error: '존재하지 않는 장소입니다.' };
  const s = user.season;
  const fromId = s.travel ? s.travel.toId : (s.currentDistrictId || 'hwahu_bakery');
  if (!s.travel && fromId === districtId) {
    return { ok: true, alreadyHere: true, message: `이미 ${target.shortName || target.name}에 머물고 있습니다.` };
  }

  // 불시검문 체크 (단속 구역 진입 + 흰 가루 보유 또는 주의도 높음)
  const isCustomsZone = state.market.customsDistrictId === districtId;
  const holdingWhite = (s.inventory.white_sugar || 0) > 0;
  const checkChance = isCustomsZone
    ? (holdingWhite ? 0.34 : 0.16)
    : (holdingWhite && s.heat >= 35 ? 0.12 : 0);
  const sect = SECT_MAP[s.sectId] || SECTS[0];
  const hasImmunity = (s.customsImmunityUntil || 0) > Date.now();
  const finalCheck = hasImmunity ? 0 : Math.max(0, checkChance - (sect.evadeBonus || 0) * 0.5);

  if (finalCheck > 0 && Math.random() < finalCheck) {
    if ((s.gear.forged_pass || 0) > 0) {
      s.gear.forged_pass -= 1;
      const now = Date.now();
      const lines = target.travelLines || ['젖은 골목을 걷고 있다.'];
      s.travel = { fromId, toId: districtId, startedAt: now, arriveAt: now + 15_000, line: lines[0] };
      return {
        ok: true,
        travel: s.travel,
        message: `🚨 ${target.shortName} 입구 불시검문 발생! 천공각 위조 통행증을 내밀어 무사히 통과했습니다.`,
      };
    }
    const bail = detainUserOneHour(
      state,
      user,
      `${target.name} 진입 중 불시검문에 적발되었습니다. "설탕이라니까요!" 끝까지 우겼으나 세관 유치장에 1시간 수감되었습니다.`,
      formatKr('{name}, {dist} 불시검문 적발 — "설탕입니다!" 우기다 1시간 유치장행', {
        name: user.displayName,
        dist: target.shortName,
      })
    );
    return {
      ok: true,
      detained: true,
      message: `🚨 불시검문 적발! "설탕이라니까요!" 우기다 실제 시간 1시간 세관 유치장에 갇혔습니다. (보석금 ${bail.toLocaleString()}냥)`,
    };
  }

  // 조직 현상수배 상태라면 이동 중 골목 포위 다굴 매복 발동 가능!
  const ambush = maybeTravelSectAmbush(state, user, districtId, { addNews, addSystemChat, pushDm, detainUserOneHour });
  if (ambush.died) {
    return {
      ok: true,
      died: true,
      ambush,
      message: ambush.ambushText,
    };
  }

  const now = Date.now();
  const durationMs = 15_000;
  const lines = target.travelLines || ['젖은 골목을 걷고 있다. 네온 불빛이 빗물에 번진다.'];
  const line = lines[Math.floor(Math.random() * lines.length)];
  markDailyMission(state, user, 'op');
  s.travel = {
    fromId,
    toId: districtId,
    startedAt: now,
    arriveAt: now + durationMs,
    line,
  };
  return {
    ok: true,
    travel: s.travel,
    ambush: ambush.triggered ? ambush : undefined,
    message: ambush.triggered
      ? `${ambush.ambushText}\n피를 닦으며 ${target.shortName || target.name}(으)로 이동합니다. (약 15초 소요)`
      : `${target.shortName || target.name}(으)로 이동을 시작했습니다. (약 15초 소요)`,
  };
}

function addNews(state, article) {
  const entry = {
    id: makeId('news'),
    season: state.season.number,
    day: state.season.day,
    category: article.category || '속보',
    headline: cleanText(article.headline, 60),
    subhead: cleanText(article.subhead || '', 90),
    body: cleanText(article.body || '', 420),
    quote: cleanText(article.quote || '', 70),
    quoteBy: cleanText(article.quoteBy || '', 24),
    authorName: cleanText(article.authorName || '흑야판 편집부', 24),
    authorSect: article.authorSect || 'hyeoncheon',
    createdAt: Date.now(),
  };
  state.news.unshift(entry);
  if (state.news.length > MAX_NEWS_ARTICLES) state.news.length = MAX_NEWS_ARTICLES;
  return entry;
}

export function pruneChatHistory(state) {
  if (!Array.isArray(state.chat)) return;
  // 시스템 입항·알림(sys)은 최신 40건만 유지하고, 유저 광장/진영/4종 RP 대화는 최대 800건 넉넉히 보존!
  const sysMsgs = [];
  const userMsgs = [];
  for (const m of state.chat) {
    if (m.channel === 'sys' || (m.channel === 'all' && m.userId === 'system')) sysMsgs.push(m);
    else userMsgs.push(m);
  }
  const keptSys = sysMsgs.slice(-40);
  const keptUser = userMsgs.slice(-800);
  state.chat = [...keptSys, ...keptUser].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

function addSystemChat(state, channel, text, sectId = 'hyeoncheon') {
  state.chat.push({
    id: makeId('chat'),
    channel,
    userId: 'system',
    name: '흑야판 전보',
    sectId,
    text: cleanText(text, 260),
    createdAt: Date.now(),
    reports: [],
    hidden: false,
  });
  pruneChatHistory(state);
}

export function pushDm(state, targetUserId, dm) {
  if (!state.dms[targetUserId]) state.dms[targetUserId] = [];
  const entry = {
    id: makeId('dm'),
    fromId: dm.fromId,
    fromName: cleanText(dm.fromName, 24),
    fromSect: dm.fromSect || 'hyeoncheon',
    toId: targetUserId,
    toName: cleanText(dm.toName || '', 24),
    text: cleanText(dm.text, 400),
    isGm: Boolean(dm.isGm),
    createdAt: Date.now(),
  };
  state.dms[targetUserId].push(entry);
  if (state.dms[targetUserId].length > MAX_DMS_PER_USER) {
    state.dms[targetUserId].splice(0, state.dms[targetUserId].length - MAX_DMS_PER_USER);
  }
  return entry;
}

function userPublicSummary(u) {
  const sect = SECT_MAP[u.season?.sectId] || SECTS[0];
  const rank = getRankForFame(u.season?.fame || 0);
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio || '',
    sectId: sect.id,
    sectName: sect.name,
    noirName: sect.noirName,
    side: sect.side,
    rankTitle: rank.title,
    fame: u.season?.fame || 0,
    silver: u.season?.silver || 0,
    seasonProfit: u.season?.seasonProfit || 0,
    heat: u.season?.heat || 0,
    hospitalUntil: u.season?.hospitalUntil || 0,
    avatarUrl: u.avatarVersion ? `/api/avatar/${u.id}?v=${u.avatarVersion}` : null,
    legacyS1Name: u.legacy?.s1Name || '',
    legacyS1SectId: u.legacy?.s1SectId || '',
    medalsCount: u.career?.medals?.length || 0,
    medals: (u.career?.medals || []).slice(-6),
    banned: Boolean(u.banned),
  };
}

export function registerAccount(state, payload, env = process.env) {
  if (isS1OnlyMode(state, env)) {
    return {
      ok: false,
      error: '현재 선문야사 시즌 1 동문 전용 모드입니다. 별도 가입 없이 시즌 1 아이디·비밀번호로 바로 로그인해 주세요.',
    };
  }
  const username = cleanText(payload?.username, 20).toLowerCase();
  const displayName = cleanText(payload?.displayName || payload?.username, 18);
  const password = String(payload?.password || '');
  const sectId = SECT_MAP[payload?.sectId] ? payload.sectId : 'hwayang';
  const s1Name = cleanText(payload?.legacyS1Name || '', 18);
  const s1SectId = SECT_MAP[payload?.legacyS1SectId] ? payload.legacyS1SectId : '';
  const inviteCode = payload?.inviteCode || '';

  if (!/^[a-z0-9_]{3,20}$/.test(username)) {
    return { ok: false, error: '아이디는 영문 소문자·숫자·밑줄 3~20자로 입력해 주세요.' };
  }
  if (displayName.length < 2) {
    return { ok: false, error: '도호(활동명)는 2~18자로 입력해 주세요.' };
  }
  if (password.length < 4 || password.length > 64) {
    return { ok: false, error: '비밀번호는 4자 이상 입력해 주세요.' };
  }
  if (state.usernames[username]) {
    return { ok: false, error: '이미 사용 중인 아이디입니다.' };
  }
  if (isInviteRequired(state, env)) {
    const check = validateAndConsumeInvite(state, inviteCode, username);
    if (!check.ok) return check;
  }

  const userId = makeId('usr');
  const now = Date.now();
  const user = {
    id: userId,
    username,
    displayName,
    bio: '',
    passwordHash: hashPassword(password),
    createdAt: now,
    lastLoginAt: now,
    lastSectId: sectId,
    avatarVersion: 0,
    banned: false,
    blockedIds: [],
    legacy: {
      s1Name,
      s1SectId,
      verifiedAt: s1Name ? now : 0,
    },
    career: {
      seasonsPlayed: 1,
      totalProfit: 0,
      totalDistrictOps: 0,
      totalArticles: 0,
      medals: s1Name
        ? [{ season: 0, label: '선문야사 시즌1 동문', icon: '🏮' }]
        : [],
    },
    season: createFreshSeasonData(sectId, true),
  };

  state.users[userId] = user;
  state.usernames[username] = userId;
  const token = issueSessionToken(state, userId);

  const sect = SECT_MAP[sectId];
  addSystemChat(
    state,
    'sys',
    formatKr('{name|이/가} {noir}({sect}) 소속으로 제{season}시즌 백당전선에 합류했습니다.', {
      name: displayName,
      noir: sect.noirName,
      sect: sect.name,
      season: state.season.number,
    }),
    sectId
  );

  return { ok: true, user, token };
}

export function importLegacyDirectory(state, entries = []) {
  if (!state.legacyDirectory) state.legacyDirectory = {};
  let imported = 0;
  for (const row of entries) {
    const username = normalizeUsernameKey(row?.username || row?.id);
    const passwordHash = String(row?.passwordHash || row?.password_hash || '').trim();
    if (!username || !passwordHash) continue;
    const displayName = cleanText(row?.displayName || row?.daoName || row?.dao_name || username, 18).normalize('NFC');
    const sectId = SECT_MAP[row?.sectId || row?.sect_id] ? (row.sectId || row.sect_id) : 'hwayang';
    state.legacyDirectory[username] = {
      username,
      displayName,
      passwordHash,
      sectId,
      tier: row?.tier === 'cbt' ? 'cbt' : 'obt',
    };
    imported += 1;
  }
  return { ok: true, imported, total: Object.keys(state.legacyDirectory).length };
}

function autoProvisionLegacyUser(state, { username, displayName, passwordHash, sectId, s1Name }) {
  const userId = makeId('usr');
  const now = Date.now();
  const validSect = SECT_MAP[sectId] ? sectId : 'hwayang';
  const cleanName = cleanText(displayName || username, 18) || username;
  const user = {
    id: userId,
    username,
    displayName: cleanName,
    bio: '선문야사 시즌 1에서 건너온 동문',
    passwordHash: passwordHash || hashPassword(crypto.randomBytes(16).toString('hex')),
    createdAt: now,
    lastLoginAt: now,
    lastSectId: validSect,
    avatarVersion: 0,
    banned: false,
    blockedIds: [],
    legacy: {
      s1Name: cleanText(s1Name || cleanName, 18),
      s1SectId: validSect,
      verifiedAt: now,
    },
    career: {
      seasonsPlayed: 1,
      totalProfit: 0,
      totalDistrictOps: 0,
      totalArticles: 0,
      medals: [{ season: 0, label: '선문야사 시즌1 동문', icon: '🏮' }],
    },
    season: createFreshSeasonData(validSect, true),
  };
  state.users[userId] = user;
  state.usernames[username] = userId;
  const sect = SECT_MAP[validSect];
  addSystemChat(
    state,
    'sys',
    formatKr('🏮 선문야사 시즌1 동문 {name|이/가} 가입 절차 없이 {noir}({sect}) 소속으로 즉시 합류했습니다!', {
      name: cleanName,
      noir: sect.noirName,
      sect: sect.name,
    }),
    validSect
  );
  return user;
}

export function loginAccount(state, payload) {
  const rawUsername = cleanText(payload?.username, 40).normalize('NFC');
  const username = normalizeUsernameKey(rawUsername);
  const password = String(payload?.password || '');
  const userId = state.usernames[username];

  if ((!userId || !state.users[userId]) && state.legacyDirectory?.[username]) {
    const leg = state.legacyDirectory[username];
    if (!verifyPassword(password, leg.passwordHash)) {
      return { ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' };
    }
    const provisioned = autoProvisionLegacyUser(state, {
      username: leg.username,
      displayName: leg.displayName,
      passwordHash: leg.passwordHash,
      sectId: leg.sectId,
      s1Name: leg.displayName,
    });
    const token = issueSessionToken(state, provisioned.id);
    return { ok: true, user: provisioned, token, provisionedFromS1: true };
  }

  if (!userId || !state.users[userId]) {
    return { ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  const user = state.users[userId];
  if (user.banned) {
    return { ok: false, error: '이용이 제한된 계정입니다. 운영자에게 문의해 주세요.' };
  }
  if (!verifyPassword(password, user.passwordHash)) {
    return { ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }
  user.lastLoginAt = Date.now();
  syncUserAp(user);
  const token = issueSessionToken(state, user.id);
  return { ok: true, user, token };
}

/**
 * 실시간 선문야사 시즌 1 서버 연동 로그인 지원 (비동기)
 * 1) 기존 로컬 계정 확인 (비번 불일치 + 시즌1 연동 계정이면 시즌1 서버 재검증 후 로컬 해시 갱신)
 * 2) 백업 명부(legacyDirectory) 무가입 자동 입장
 * 3) 실시간 시즌 1 서버(S1_AUTH_URL) POST /api/login + GET /api/save/main으로 도호·선문 자동 동기화 후 즉시 입장
 */
export async function loginAccountAsync(state, payload, env = process.env) {
  const rawUsername = cleanText(payload?.username, 40).normalize('NFC');
  const username = normalizeUsernameKey(rawUsername);
  const password = String(payload?.password || '');
  if (!rawUsername || !password) {
    return { ok: false, error: '아이디와 비밀번호를 모두 입력해 주세요.' };
  }

  const s1Url = resolveS1AuthUrl(state, env);
  const hasLegacyDir = Object.keys(state.legacyDirectory || {}).length > 0;
  const existingId = state.usernames[username];
  const existingUser = existingId ? state.users[existingId] : null;

  // 1) 이미 흑야 IF에 등록된 계정
  if (existingUser) {
    if (existingUser.banned) {
      return { ok: false, error: '이용이 제한된 계정입니다. 운영자에게 문의해 주세요.' };
    }
    if (verifyPassword(password, existingUser.passwordHash)) {
      existingUser.lastLoginAt = Date.now();
      syncUserAp(existingUser);
      const token = issueSessionToken(state, existingUser.id);
      return { ok: true, user: existingUser, token };
    }
    // 시즌 1에서 비밀번호를 변경한 경우 실시간 재검증 후 로컬 해시 동기화
    if (s1Url && existingUser.legacy?.verifiedAt) {
      const s1Check = await authenticateWithSeason1(s1Url, existingUser.legacy.s1Username || rawUsername, password);
      if (s1Check.ok) {
        existingUser.passwordHash = hashPassword(password);
        existingUser.lastLoginAt = Date.now();
        syncUserAp(existingUser);
        const token = issueSessionToken(state, existingUser.id);
        return { ok: true, user: existingUser, token, syncedPasswordFromS1: true };
      }
      if (s1Check.unreachable && !hasLegacyDir) return { ok: false, error: s1Check.error };
    }
    return { ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' };
  }

  // 2) GM 백업 JSON 명부(legacyDirectory)에 등록된 시즌 1 계정
  if (state.legacyDirectory?.[username]) {
    return loginAccount(state, payload);
  }

  // 3) 실시간 시즌 1 서버(S1_AUTH_URL) 본인 인증 + 도호/선문 자동 동기화
  if (s1Url) {
    const s1 = await authenticateWithSeason1(s1Url, rawUsername, password);
    if (!s1.ok) {
      // 이미 시즌 1 백업 명부가 동기화되어 있는데 시즌 1 서버가 점검(503) 응답을 준 경우:
      // 없는 아이디(오타)를 쳐서 점검 문구가 뜨는 오해 방지!
      if (s1.unreachable && hasLegacyDir) {
        return { ok: false, error: '일치하는 선문야사 시즌 1 아이디를 찾을 수 없습니다. 아이디 철자와 공백을 확인해 주세요.' };
      }
      return { ok: false, error: s1.error || '선문야사 시즌 1 로그인에 실패했습니다.' };
    }
    const provisioned = autoProvisionLegacyUser(state, {
      username,
      displayName: s1.displayName || rawUsername,
      passwordHash: hashPassword(password),
      sectId: mapSeason1Sect(s1.sectId),
      s1Name: s1.displayName || rawUsername,
    });
    provisioned.legacy.s1Username = s1.username || rawUsername;
    provisioned.legacy.syncedViaApi = true;
    const token = issueSessionToken(state, provisioned.id);
    return { ok: true, user: provisioned, token, provisionedFromS1: true };
  }

  if (isS1OnlyMode(state, env)) {
    return {
      ok: false,
      error: '일치하는 계정이 없습니다. (운영자가 아직 시즌 1 서버 주소 또는 시즌 1 계정 명부를 연동하지 않았습니다.)',
    };
  }
  return { ok: false, error: '아이디 또는 비밀번호가 올바르지 않습니다.' };
}

export function loginViaSsoPayload(state, ssoPayload) {
  const username = cleanText(ssoPayload?.username, 20).toLowerCase();
  if (!/^[a-z0-9_]{2,20}$/.test(username)) {
    return { ok: false, error: 'SSO 계정 아이디가 올바르지 않습니다.' };
  }
  const userId = state.usernames[username];
  let user = userId ? state.users[userId] : null;
  if (!user) {
    user = autoProvisionLegacyUser(state, {
      username,
      displayName: ssoPayload.displayName || ssoPayload.daoName || username,
      sectId: ssoPayload.sectId || 'hwayang',
      s1Name: ssoPayload.displayName || ssoPayload.daoName || username,
    });
  } else if (user.banned) {
    return { ok: false, error: '이용이 제한된 계정입니다.' };
  }
  user.lastLoginAt = Date.now();
  syncUserAp(user);
  const token = issueSessionToken(state, user.id);
  return { ok: true, user, token };
}

export function performMarketTrade(state, user, { action, commodityId, qty, cutWithSalt }) {
  syncUserAp(user);
  if (user.season.detainedUntil > Date.now()) {
    const mins = Math.ceil((user.season.detainedUntil - Date.now()) / 60000);
    return { ok: false, error: `세관 유치장에 수감 중입니다 (${mins}분 남음). 보석금을 내고 석방되면 거래할 수 있습니다.` };
  }
  if (user.season.hospitalUntil > Date.now()) {
    return { ok: false, error: '백약의원 입원 중에는 부두 거래를 할 수 없습니다. 백약 청심탕으로 즉시 복귀할 수 있습니다.' };
  }
  const item = COMMODITY_MAP[commodityId];
  if (!item) return { ok: false, error: '알 수 없는 품목입니다.' };
  const amount = Math.floor(Number(qty));
  if (!Number.isFinite(amount) || amount < 1 || amount > 50) {
    return { ok: false, error: '수량은 1~50 사이로 입력해 주세요.' };
  }
  const price = state.market.prices[commodityId] || item.basePrice;
  const sect = SECT_MAP[user.season.sectId] || SECTS[0];

  if (action === 'buy') {
    const totalCost = price * amount;
    if (user.season.silver < totalCost) {
      return { ok: false, error: `은화가 부족합니다. (필요: ${totalCost.toLocaleString()}냥)` };
    }
    const prevQty = user.season.inventory[commodityId] || 0;
    const prevAvg = user.season.avgCosts?.[commodityId] || price;
    if (!user.season.avgCosts) user.season.avgCosts = {};
    user.season.avgCosts[commodityId] = Math.round((prevQty * prevAvg + amount * price) / (prevQty + amount));

    user.season.silver -= totalCost;
    user.season.inventory[commodityId] = prevQty + amount;
    state.stats.totalTrades += 1;
    markDailyMission(state, user, 'trade');
    state.market.prices[commodityId] = clamp(price + Math.min(8, Math.ceil(amount / 4)), item.minPrice, item.maxPrice);
    return {
      ok: true,
      message: `${item.name} ${amount}개를 ${totalCost.toLocaleString()}냥에 매입했습니다 (내 평단가 ${user.season.avgCosts[commodityId].toLocaleString()}냥).`,
    };
  }

  if (action === 'sell') {
    const owned = user.season.inventory[commodityId] || 0;
    if (owned < amount) {
      return { ok: false, error: `보유한 ${item.name} 수량이 부족합니다.` };
    }

    let mult = sect.tradeMult || 1.0;
    const scenario = getCurrentScenario(state);
    if (scenario.id === 'winter_nightmarket' && (commodityId === 'sugar_cube' || commodityId === 'yunnan_tea')) {
      mult *= 1.15;
    }

    // 백당에 소금 섞기(도박적 느와르 밈!)
    let saltNote = '';
    const isSaltAttempt = Boolean(cutWithSalt) && (commodityId === 'white_sugar' || commodityId === 'raw_sugar');
    if (isSaltAttempt) {
      state.stats.totalSaltScams += 1;
      const caughtChance = sect.id === 'baekyak' ? 0.22 : 0.38;
      if (Math.random() < caughtChance) {
        user.season.inventory[commodityId] -= amount;
        const fine = Math.min(user.season.silver, Math.round(price * amount * 0.45));
        user.season.silver -= fine;
        user.season.heat = clamp(user.season.heat + 22, 0, 100);
        user.season.saltScamsCaught += 1;
        addNews(state, {
          category: '망신',
          headline: formatKr('{name}, 백당에 소금 섞다 부두에서 현장 적발!', { name: user.displayName }),
          subhead: `${sect.noirName} 체면 구겨져… 거래처 "짜서 커피를 못 마시겠다"`,
          body: formatKr(
            '{name|이/가} {item} {qty}포대에 굵은 소금을 섞어 넘기려다 화후 양과자점 검수관에게 덜미를 잡혔다. 몰수 및 합의금 {fine}냥을 물고 쫓겨났다.',
            { name: user.displayName, item: item.name, qty: amount, fine: fine.toLocaleString() }
          ),
          quote: '이건 설탕(?)도 아니고 김장 소금이잖소!',
          quoteBy: '백율석 (화후각)',
          authorName: '부두 감찰반',
          authorSect: 'hwahugak',
        });
        addAutoBounty(
          state,
          user,
          250,
          '백당에 김장 소금 섞다 현장 적발',
          '화후 양과자점',
          { addNews, addSystemChat, pushDm, detainUserOneHour }
        );
        return {
          ok: true,
          caught: true,
          message: `소금 섞기가 들통났습니다! 화물 압수 + 합의금 ${fine.toLocaleString()}냥 차감 + 화후 양과자점 현상수배 250냥 등록! (흑야판 1면 보도)`,
        };
      }
      mult *= 1.35;
      user.season.heat = clamp(user.season.heat + 10, 0, 100);
      user.season.saltScamsSuccess += 1;
      saltNote = ' (소금 배합 성공 +35%!)';
    }

    // 세관 단속 체크 (세관장 친필 면죄부 보유 시 단속 0%)
    const baseRisk = item.risk + (user.season.heat / 400) + (scenario.id === 'curfew_harbor' ? 0.08 : 0);
    const hasImmunity = (user.season.customsImmunityUntil || 0) > Date.now();
    const finalRisk = hasImmunity ? 0 : Math.max(0.03, baseRisk - (sect.evadeBonus || 0));
    let customsNote = '';
    // 의형제 같은 구역 보너스 +15%
    const brother = user.season.bloodBrotherId ? state.users[user.season.bloodBrotherId] : null;
    if (brother && brother.season?.currentDistrictId === user.season.currentDistrictId) {
      mult *= 1.15;
    }
    let revenue = Math.round(price * amount * mult);

    // 항만 4대 상회 30%+ 대주주 매도 우대 (+8%)
    const matchingCorp = HARBOR_CORPS.find((c) => c.commodityId === commodityId);
    if (matchingCorp && (state.noir?.corpHoldings?.[matchingCorp.id]?.[user.id] || 0) >= 30) {
      revenue = Math.round(revenue * 1.08);
    }

    // 점령 구역 보호비(자릿세) 4% 징수 (타 진영 점령 부두에서 거래 시 해당 진영 금고에 적립)
    let racketNote = '';
    const curDistId = user.season.currentDistrictId || 'hwahu_bakery';
    const curDistMeta = DISTRICT_MAP[curDistId];
    const curDistState = state.districts?.[curDistId];
    if (
      curDistMeta &&
      !curDistMeta.isSanctuary &&
      curDistState &&
      (curDistState.owner === 'baek' || curDistState.owner === 'heuk') &&
      curDistState.owner !== sect.side
    ) {
      const racketFee = Math.max(5, Math.round(revenue * 0.04));
      if (revenue > racketFee + 10) {
        revenue -= racketFee;
        const nv2 = ensureNoirV2State(state);
        nv2.racketVault[curDistState.owner] = (nv2.racketVault[curDistState.owner] || 0) + racketFee;
        const ownerLabel = curDistState.owner === 'baek' ? '백도' : '흑도';
        racketNote = ` · ${ownerLabel} 보호비 -${racketFee.toLocaleString()}냥`;
      }
    }

    if (Math.random() < finalRisk) {
      if ((user.season.gear.forged_pass || 0) > 0) {
        user.season.gear.forged_pass -= 1;
        customsNote = ' · 천공각 위조 통행증으로 세관 단속 회피!';
      } else {
        const fineRate = 0.25 * (sect.fineMult || 1.0);
        const fine = Math.round(revenue * fineRate);
        revenue = Math.max(10, revenue - fine);
        user.season.heat = clamp(user.season.heat + 12, 0, 100);
        if (commodityId === 'white_sugar') {
          const arrested = amount >= 4 || user.season.heat >= 40;
          if (arrested) {
            const bail = detainUserOneHour(
              state,
              user,
              `부두 불시검문에서 주어 없는 흰 가루(설탕?) ${amount}포대가 적발되었습니다. "카스텔라용 설탕입니다!" 끝까지 우겼으나 과태료 ${fine.toLocaleString()}냥 + 실제 시간 1시간 세관 유치장 수감!`,
              formatKr('{name}, "설탕이라니까요!" 끝까지 우기다 1시간 유치장 연행', { name: user.displayName })
            );
            customsNote = ` · 🚨 불시검문 적발! "설탕입니다!" 우겼으나 실제 시간 1시간 유치장 수감 (보석금 ${bail.toLocaleString()}냥)`;
          } else {
            customsNote = ` · 세관 검문에서 "제과용 설탕입니다!" 우겨 풀려났으나 과태료 ${fine.toLocaleString()}냥 차감`;
          }
        } else {
          customsNote = ` · 세관 검문에 걸려 과태료 ${fine.toLocaleString()}냥 차감`;
        }
      }
    }

    const buyAvg = user.season.avgCosts?.[commodityId] || item.basePrice;
    const realProfit = revenue - buyAvg * amount;
    user.season.inventory[commodityId] -= amount;
    if (user.season.inventory[commodityId] <= 0 && user.season.avgCosts) {
      delete user.season.avgCosts[commodityId];
    }
    user.season.silver += revenue;
    user.season.seasonProfit += Math.max(0, realProfit);
    user.career.totalProfit += Math.max(0, realProfit);
    const fameGain = Math.max(4, Math.round(amount * 3 * (sect.fameMult || 1)));
    user.season.fame += fameGain;
    if (sect.side === 'neutral') state.season.neutralTrades += 1;
    state.stats.totalTrades += 1;
    markDailyMission(state, user, 'trade');
    state.market.prices[commodityId] = clamp(price - Math.min(8, Math.ceil(amount / 4)), item.minPrice, item.maxPrice);

    const profitTxt = realProfit >= 0 ? `순이익 +${realProfit.toLocaleString()}냥` : `손실 ${realProfit.toLocaleString()}냥`;

    if (amount >= 10 && (commodityId === 'white_sugar' || commodityId === 'sugar_cube')) {
      addNews(state, {
        category: '시세',
        headline: formatKr('{noir} {name}, {item} {qty}상자 대량 출하', {
          noir: sect.noirName,
          name: user.displayName,
          item: item.name,
          qty: amount,
        }),
        subhead: `항구 백당 시세 출렁… 거래액 ${revenue.toLocaleString()}냥 기록`,
        body: formatKr('{name|이/가} 대규모 물량을 암시장에 풀면서 제0부두 거래판이 술렁였다.', {
          name: user.displayName,
        }),
        authorName: '현천정보국 시황부',
        authorSect: 'hyeoncheon',
      });
    }

    return {
      ok: true,
      message: `${item.name} ${amount}개 매도 완료 (${revenue.toLocaleString()}냥 · ${profitTxt} · 명성 +${fameGain})${saltNote}${racketNote}${customsNote}`,
    };
  }

  return { ok: false, error: '지원하지 않는 거래 유형입니다.' };
}

export function performGuildAction(state, user, { action, itemId }) {
  syncUserAp(user);
  const sect = SECT_MAP[user.season.sectId] || SECTS[0];

  if (action === 'refine_sugar') {
    const rawOwned = user.season.inventory.raw_sugar || 0;
    if (rawOwned < 2) return { ok: false, error: '원당 포대가 최소 2개 필요합니다.' };
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 부족합니다.' };
    const fee = sect.id === 'baekyak' ? 0 : 80;
    if (user.season.silver < fee) return { ok: false, error: `백약곡 정제 의뢰비 ${fee}냥이 부족합니다.` };
    user.season.ap -= 1;
    user.season.silver -= fee;
    user.season.inventory.raw_sugar -= 2;
    const yieldQty = sect.id === 'baekyak' ? 2 : 1;
    user.season.inventory.white_sugar = (user.season.inventory.white_sugar || 0) + yieldQty;
    user.season.fame += sect.id === 'baekyak' ? 18 : 10;
    return {
      ok: true,
      message:
        sect.id === 'baekyak'
          ? '백약곡 비법 정제 완료! 원당 2포대 → 특급 백당 2포대 획득 (+명성 18)'
          : `백약곡 정제소에 의뢰해 특급 백당 1포대를 받았습니다 (수수료 ${fee}냥).`,
    };
  }

  if (action === 'make_cube') {
    const whiteOwned = user.season.inventory.white_sugar || 0;
    if (whiteOwned < 1) return { ok: false, error: '특급 백당이 최소 1포대 필요합니다.' };
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 부족합니다.' };
    const fee = sect.id === 'hwahugak' ? 0 : 70;
    if (user.season.silver < fee) return { ok: false, error: `화후각 포장 의뢰비 ${fee}냥이 부족합니다.` };
    user.season.ap -= 1;
    user.season.silver -= fee;
    user.season.inventory.white_sugar -= 1;
    user.season.inventory.sugar_cube = (user.season.inventory.sugar_cube || 0) + 1;
    user.season.fame += sect.id === 'hwahugak' ? 20 : 12;
    return {
      ok: true,
      message:
        sect.id === 'hwahugak'
          ? '화후 양과자점 정품 각설탕함 1개를 완성했습니다! (+명성 20)'
          : `화후각에 백당을 맡겨 고급 각설탕함으로 세탁 포장했습니다 (수수료 ${fee}냥).`,
    };
  }

  if (action === 'blend_milktea') {
    const whiteOwned = user.season.inventory.white_sugar || 0;
    const teaOwned = user.season.inventory.black_tea || 0;
    if (whiteOwned < 1 || teaOwned < 1) {
      return { ok: false, error: '주어 없는 흰 가루(설탕?) 1개와 기문 밀수 홍차 1개가 모두 필요합니다.' };
    }
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 부족합니다.' };
    const fee = sect.id === 'hwahugak' ? 0 : 80;
    if (user.season.silver < fee) return { ok: false, error: `화후 다방 블렌딩 의뢰비 ${fee}냥이 부족합니다.` };
    user.season.ap -= 1;
    user.season.silver -= fee;
    user.season.inventory.white_sugar -= 1;
    user.season.inventory.black_tea -= 1;
    const prevQty = user.season.inventory.milk_tea_set || 0;
    const unitCost = (user.season.avgCosts?.white_sugar || 310) + (user.season.avgCosts?.black_tea || 230) + fee;
    if (!user.season.avgCosts) user.season.avgCosts = {};
    user.season.avgCosts.milk_tea_set = Math.round((prevQty * (user.season.avgCosts.milk_tea_set || unitCost) + unitCost) / (prevQty + 1));
    user.season.inventory.milk_tea_set = prevQty + 1;
    user.season.fame += sect.id === 'hwahugak' ? 24 : 14;
    return {
      ok: true,
      message: `화후 특제 밀크티 상자 1개 완성! (단속률 극소 · 원가 약 ${unitCost.toLocaleString()}냥 · 명성 +${sect.id === 'hwahugak' ? 24 : 14})`,
    };
  }

  if (action === 'craft_gear') {
    const gear = GEAR_MAP[itemId];
    if (!gear) return { ok: false, error: '알 수 없는 제작품입니다.' };
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 부족합니다.' };
    const isNativeMaker = sect.id === gear.makerSect;
    const cost = isNativeMaker ? Math.round(gear.costSilver * 0.65) : Math.round(gear.costSilver * 1.35);
    if (user.season.silver < cost) {
      return { ok: false, error: `은화가 부족합니다. (${isNativeMaker ? '길드원 할인가' : '타 세력 주문가'}: ${cost}냥)` };
    }
    user.season.ap -= 1;
    user.season.silver -= cost;
    user.season.gear[gear.id] = (user.season.gear[gear.id] || 0) + 1;
    user.season.fame += isNativeMaker ? 16 : 8;
    if (sect.side === 'neutral') state.season.neutralTrades += 1;
    return {
      ok: true,
      message: `${gear.name} 1개를 ${isNativeMaker ? '직접 제작' : '중립 길드에 주문'}했습니다 (${cost}냥).`,
    };
  }

  if (action === 'free_heal') {
    if (sect.id !== 'baekyak') return { ok: false, error: '백약곡 소속만 무료 자가 치료를 사용할 수 있습니다.' };
    user.season.hospitalUntil = 0;
    user.season.heat = Math.max(0, user.season.heat - 10);
    return { ok: true, message: '백약의원 비방으로 중상과 세관 주의도를 말끔히 가라앉혔습니다.' };
  }

  if (action === 'bribe_customs') {
    if ((user.season.heat || 0) <= 0) return { ok: false, error: '이미 세관 주의도가 0%입니다. 떡값을 낭비할 필요가 없습니다!' };
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 1 이상 필요합니다.' };
    const isDiscount = sect.id === 'hyeoncheon' || sect.id === 'hwahugak';
    const cost = isDiscount ? 125 : 180;
    if (user.season.silver < cost) return { ok: false, error: `세관 떡값(${cost}냥)이 부족합니다. 무료 알리바이 잠복을 이용해 보세요!` };
    user.season.ap -= 1;
    user.season.silver -= cost;
    const before = user.season.heat;
    user.season.heat = Math.max(0, before - 35);
    return {
      ok: true,
      message: `💵 항만 세관 감찰반에 떡값 ${cost}냥을 찔러 주의도를 낮췄습니다! (${before}% → ${user.season.heat}%)`,
    };
  }

  if (action === 'alibi_tea') {
    if ((user.season.heat || 0) <= 0) return { ok: false, error: '이미 세관 주의도가 0%입니다.' };
    if (user.season.ap < 1) return { ok: false, error: '행동력(AP)이 1 이상 필요합니다.' };
    user.season.ap -= 1;
    const before = user.season.heat;
    user.season.heat = Math.max(0, before - 20);
    return {
      ok: true,
      message: `🧁 화후 양과자점에서 조용히 홍차를 마시며 알리바이를 만들었습니다! 주의도 ${before}% → ${user.season.heat}%`,
    };
  }

  return { ok: false, error: '알 수 없는 길드 행동입니다.' };
}

export function useGearItem(state, user, { itemId }) {
  syncUserAp(user);
  const gear = GEAR_MAP[itemId];
  if (!gear) return { ok: false, error: '알 수 없는 아이템입니다.' };
  if ((user.season.gear[itemId] || 0) < 1) {
    return { ok: false, error: `보유한 ${gear.name} 수량이 없습니다.` };
  }

  if (itemId === 'hwahu_castella') {
    if (isUserDead(user)) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
    if (user.season.castellaUsedDay !== state.season.day) {
      user.season.castellaUsedDay = state.season.day;
      user.season.castellaCountToday = 0;
    }
    if (user.season.castellaCountToday >= 3) {
      return { ok: false, error: '카스텔라는 하루 최대 3회까지 섭취할 수 있습니다.' };
    }
    const vs = ensureUserVitalState(user);
    user.season.gear[itemId] -= 1;
    user.season.castellaCountToday += 1;
    user.season.ap = Math.min(GAME_META.maxAp + 4, user.season.ap + 4);
    vs.hp = Math.min(vs.maxHp, vs.hp + 35);
    const lines = [
      '화후 특제 카스텔라를 먹었다. 단맛에 피로가 싹 가시는 것 같다… 정말 당분 때문일까? (AP +4 · 체력 +35)',
      '흰 가루(?)가 솔솔 뿌려진 카스텔라 한 조각에 눈이 번쩍 뜨인다. …요즘 설탕이 원래 이렇게 독했나? (AP +4 · 체력 +35)',
      '입안에서 녹는 수상한 단맛에 기운이 확 돈다. 백율석 사장이 빙긋 웃으며 고개를 끄덕인다. (AP +4 · 체력 +35)',
    ];
    return { ok: true, message: lines[Math.floor(Math.random() * lines.length)] };
  }

  if (itemId === 'baekyak_tonic') {
    if (isUserDead(user)) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
    const vs = ensureUserVitalState(user);
    user.season.gear[itemId] -= 1;
    user.season.hospitalUntil = 0;
    user.season.ap = Math.min(GAME_META.maxAp + 2, user.season.ap + 2);
    user.season.heat = Math.max(0, user.season.heat - 15);
    vs.hp = Math.min(vs.maxHp, vs.hp + 65);
    return { ok: true, message: `백약 청심탕 복용 완료! 중상 해제 · 체력 ${vs.hp}/${vs.maxHp} · AP +2 · 세관 주의도 -15` };
  }

  if (itemId === 'wiretap_report') {
    user.season.gear[itemId] -= 1;
    user.season.intelUnlockedRound = state.market.round;
    return { ok: true, message: '도청 보고서를 해독했습니다! 백당 주식판에서 다음 라운드 시세 예고와 세관 단속 구역을 바로 확인하세요.' };
  }

  return { ok: false, error: `${gear.name} 아이템은 거래나 구역 항쟁 시 자동으로 사용됩니다.` };
}

export function performDistrictAction(state, user, { districtId, action }) {
  syncUserAp(user);
  if (user.season.detainedUntil > Date.now()) {
    const mins = Math.ceil((user.season.detainedUntil - Date.now()) / 60000);
    return { ok: false, error: `세관 유치장에 수감 중입니다 (${mins}분 남음). 보석 석방 후 출동할 수 있습니다.` };
  }
  if (user.season.hospitalUntil > Date.now()) {
    return { ok: false, error: '중상(입원) 중입니다. 백약 청심탕으로 치료하거나 회복을 기다려 주세요.' };
  }
  const distMeta = DISTRICT_MAP[districtId];
  const dist = state.districts[districtId];
  if (!distMeta || !dist) return { ok: false, error: '존재하지 않는 구역입니다.' };
  if (distMeta.isSanctuary && (action === 'attack' || action === 'defend')) {
    return { ok: false, error: '중립 성지(화후 양과자점·백약의원 거리)는 불가침 구역입니다. 누구도 총을 뽑을 수 없습니다.' };
  }
  if (user.season.ap < 2) return { ok: false, error: '구역 작전에는 행동력(AP) 2가 필요합니다.' };

  const sect = SECT_MAP[user.season.sectId] || SECTS[0];
  const phaseMult = state.season.day >= 10 ? 1.35 : 1.0;
  const scenario = getCurrentScenario(state);
  user.season.ap -= 2;
  user.season.districtOps += 1;
  user.career.totalDistrictOps += 1;

  if (action === 'search') {
    markDailyMission(state, user, 'op');
    // 비밀 장부 / 원당 수색 (중립 길드도 자유롭게 수행 가능)
    const intelChance = 0.28 + (sect.intelBonus || 0) + (scenario.id === 'chairmans_will' ? 0.1 : 0);
    if (Math.random() < intelChance) {
      user.season.inventory.secret_ledger = (user.season.inventory.secret_ledger || 0) + 1;
      user.season.fame += 24;
      return { ok: true, message: `${distMeta.name} 뒷골목에서 비밀 장부 사본 1권을 확보했습니다! (+명성 24)` };
    }
    const foundSilver = randInt(90, 190);
    user.season.silver += foundSilver;
    user.season.fame += 12;
    return { ok: true, message: `${distMeta.name} 수색으로 누락된 화물 수수료 ${foundSilver}냥을 챙겼습니다 (+명성 12).` };
  }

  if (action === 'tipoff') {
    markDailyMission(state, user, 'op');
    // 세관 밀고 — 해당 구역에 단속 경보 발령 + 적 점령도 약화
    dist.customsAlert = true;
    const hit = Math.round(10 * phaseMult * (1 + (sect.intelBonus || 0)));
    if (dist.owner === 'baek') dist.baekScore = Math.max(10, dist.baekScore - hit);
    else if (dist.owner === 'heuk') dist.heukScore = Math.max(10, dist.heukScore - hit);
    user.season.fame += 16;
    user.season.heat = clamp(user.season.heat + 8, 0, 100);
    addSystemChat(
      state,
      'all',
      `[세관 경보] 익명의 밀고로 ${distMeta.name}에 특별 검문이 발령되었습니다!`,
      'hyeoncheon'
    );
    return { ok: true, message: `${distMeta.name}에 익명 세관 밀고를 넣었습니다! 해당 구역 경계도가 급상승했습니다.` };
  }

  // 세력 확장(attack) / 구역 방어(defend)
  markDailyMission(state, user, 'op');
  const targetSide = sect.side === 'neutral' ? (dist.baekScore <= dist.heukScore ? 'baek' : 'heuk') : sect.side;
  let power = randInt(10, 16) * phaseMult * (sect.influenceMult || 1);
  if (action === 'attack') power *= (sect.attackMult || 1);
  if (action === 'defend') power *= (sect.defendMult || 1);
  if (districtId === 'hanbing') power *= (scenario.raidBonus || 1);
  // 보스 집결령 보너스 ×1.35 + 의형제 같은 구역 보너스 ×1.15
  if (state.noir?.rallyDistrict?.[targetSide] === districtId) power *= 1.35;
  const brother = user.season.bloodBrotherId ? state.users[user.season.bloodBrotherId] : null;
  if (brother && brother.season?.currentDistrictId === districtId) power *= 1.15;

  let kitUsed = false;
  if ((user.season.gear.bodyguard_kit || 0) > 0) {
    user.season.gear.bodyguard_kit -= 1;
    power *= 1.45;
    kitUsed = true;
  }
  const delta = Math.round(power);

  if (targetSide === 'baek') {
    dist.baekScore = clamp(dist.baekScore + delta, 0, 100);
    dist.heukScore = clamp(dist.heukScore - Math.round(delta * 0.7), 0, 100);
    state.season.baekPoints += delta;
  } else {
    dist.heukScore = clamp(dist.heukScore + delta, 0, 100);
    dist.baekScore = clamp(dist.baekScore - Math.round(delta * 0.7), 0, 100);
    state.season.heukPoints += delta;
  }
  dist.lastActor = `${user.displayName}(${sect.name})`;
  dist.updatedAt = Date.now();

  const prevOwner = dist.owner;
  if (dist.baekScore - dist.heukScore >= 12) dist.owner = 'baek';
  else if (dist.heukScore - dist.baekScore >= 12) dist.owner = 'heuk';
  else dist.owner = 'contested';

  const silverReward = randInt(80, 150) + (sect.side === 'neutral' ? 60 : 0);
  const fameGain = Math.round((20 + delta) * (sect.fameMult || 1));
  user.season.silver += silverReward;
  user.season.fame += fameGain;
  user.season.heat = clamp(user.season.heat + 6, 0, 100);

  let injuryNote = '';
  if (!kitUsed && action === 'attack' && Math.random() < 0.14) {
    user.season.hospitalUntil = Date.now() + 1000 * 60 * 10; // 10분 입원
    injuryNote = ' · 항쟁 중 경상을 입어 백약의원에 10분간 입원했습니다.';
  }

  if (prevOwner !== dist.owner && dist.owner !== 'contested') {
    const winLabel = dist.owner === 'baek' ? '백도 연합' : '흑도 연합';
    addNews(state, {
      category: '항쟁',
      headline: formatKr('{win}, {dist} 전격 장악!', { win: winLabel, dist: distMeta.name }),
      subhead: `${sect.noirName} ${user.displayName} 선봉 활약… 도시 판도 요동`,
      body: formatKr(
        '{name|이/가} 주도한 야간 작전 끝에 {dist}의 주도권이 {win|으로/로} 넘어갔다. 해당 구역의 일일 배당금과 백당 물류 권한이 새 주인에게 돌아간다.',
        { name: user.displayName, dist: distMeta.name, win: winLabel }
      ),
      quote: '오늘 밤부터 이 부두의 장부는 우리가 씁니다.',
      quoteBy: user.displayName,
      authorName: '현천정보국 현장반',
      authorSect: sect.id,
    });
  }

  return {
    ok: true,
    message: `${distMeta.name} ${action === 'defend' ? '수성' : '세력 확장'} 성공! 영향력 +${delta}${kitUsed ? ' (호신구 적용)' : ''} · 보수 ${silverReward}냥 · 명성 +${fameGain}${injuryNote}`,
  };
}

export function publishIntelArticle(state, user, { headline, quote, targetSide }) {
  syncUserAp(user);
  const sect = SECT_MAP[user.season.sectId] || SECTS[0];
  const needLedger = sect.id === 'hyeoncheon' ? 0 : 1;
  if (needLedger > 0 && (user.season.inventory.secret_ledger || 0) < 1) {
    return { ok: false, error: '특종 발행에는 비밀 장부 사본 1권이 필요합니다. (현천기문은 AP 2로 단독 발행 가능)' };
  }
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP) 2가 필요합니다.' };
  const cleanHead = cleanText(headline, 52);
  if (cleanHead.length < 4) return { ok: false, error: '기사 헤드라인을 4자 이상 입력해 주세요.' };

  if (needLedger > 0) user.season.inventory.secret_ledger -= 1;
  user.season.ap -= 2;
  user.season.fame += 40;
  user.season.articlesPublished += 1;
  user.career.totalArticles += 1;

  // 상대 진영 여론 타격
  let impactText = '도시 전체의 여론이 들썩였습니다.';
  if (targetSide === 'baek' || targetSide === 'heuk') {
    for (const d of Object.values(state.districts)) {
      if (targetSide === 'baek') d.baekScore = Math.max(10, d.baekScore - 4);
      else d.heukScore = Math.max(10, d.heukScore - 4);
    }
    impactText = `${targetSide === 'baek' ? '백도 연합' : '흑도 연합'} 전 구역 영향력이 여론 타격으로 -4 감소했습니다!`;
  }

  const art = addNews(state, {
    category: '특종',
    headline: cleanHead,
    subhead: `${sect.noirName} ${user.displayName} 단독 제보 — ${impactText}`,
    body: formatKr(
      '{name|이/가} 입수한 기밀 문건이 《선문야사: 흑야판》 1면에 전격 공개되었다. 항구 상회와 뒷골목 방파 모두 긴급 대책 회의에 들어갔다.',
      { name: user.displayName }
    ),
    quote: cleanText(quote, 60) || '진실은 언제나 밤안개 속에서 드러나는 법이지요.',
    quoteBy: user.displayName,
    authorName: user.displayName,
    authorSect: sect.id,
  });

  return { ok: true, article: art, message: `《흑야판》 1면 특종 발행 완료! (+명성 40 · ${impactText})` };
}

export function createMarketOrder(state, user, { kind, itemId, qty, price }) {
  const amount = Math.floor(Number(qty));
  const unitPrice = Math.floor(Number(price));
  if (!Number.isFinite(amount) || amount < 1 || amount > 20) {
    return { ok: false, error: '수량은 1~20 사이로 입력해 주세요.' };
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 20 || unitPrice > 50000) {
    return { ok: false, error: '가격은 20~50,000냥 사이로 입력해 주세요.' };
  }
  if (state.orders.length >= MAX_MARKET_ORDERS) {
    return { ok: false, error: '암시장 거래판이 가득 찼습니다. 기존 거래 체결 후 등록해 주세요.' };
  }

  const isGear = Boolean(GEAR_MAP[itemId]);
  const isComm = Boolean(COMMODITY_MAP[itemId]);
  if (!isGear && !isComm) return { ok: false, error: '거래할 수 없는 품목입니다.' };
  const itemName = isGear ? GEAR_MAP[itemId].name : COMMODITY_MAP[itemId].name;

  if (kind === 'sell') {
    const bag = isGear ? user.season.gear : user.season.inventory;
    if ((bag[itemId] || 0) < amount) {
      return { ok: false, error: `보유한 ${itemName} 수량이 부족합니다.` };
    }
    bag[itemId] -= amount; // 에스크로 차감
  } else if (kind === 'request') {
    const totalEscrow = unitPrice * amount;
    if (user.season.silver < totalEscrow) {
      return { ok: false, error: `의뢰 예치금 ${totalEscrow.toLocaleString()}냥이 부족합니다.` };
    }
    user.season.silver -= totalEscrow; // 에스크로 예치
  } else {
    return { ok: false, error: '잘못된 주문 유형입니다.' };
  }

  const order = {
    id: makeId('ord'),
    kind, // 'sell' (직매 판매) | 'request' (길드/유저 매입 의뢰)
    itemId,
    itemName,
    isGear,
    qty: amount,
    unitPrice,
    totalPrice: unitPrice * amount,
    sellerId: user.id,
    sellerName: user.displayName,
    sellerSect: user.season.sectId,
    createdAt: Date.now(),
  };
  state.orders.unshift(order);
  return { ok: true, order, message: `${itemName} ${amount}개 ${kind === 'sell' ? '암시장 직매 등록' : '매입 의뢰 등록'} 완료!` };
}

export function fulfillMarketOrder(state, user, { orderId }) {
  const idx = state.orders.findIndex((o) => o.id === orderId);
  if (idx === -1) return { ok: false, error: '이미 체결되었거나 취소된 거래입니다.' };
  const order = state.orders[idx];
  if (order.sellerId === user.id) return { ok: false, error: '본인이 등록한 거래는 체결할 수 없습니다.' };
  const owner = state.users[order.sellerId];
  if (!owner) {
    state.orders.splice(idx, 1);
    return { ok: false, error: '등록자를 찾을 수 없어 거래가 정리되었습니다.' };
  }

  if (order.kind === 'sell') {
    if (user.season.silver < order.totalPrice) {
      return { ok: false, error: `은화가 부족합니다. (필요: ${order.totalPrice.toLocaleString()}냥)` };
    }
    user.season.silver -= order.totalPrice;
    const fee = Math.round(order.totalPrice * 0.05);
    owner.season.silver += order.totalPrice - fee;
    const buyerBag = order.isGear ? user.season.gear : user.season.inventory;
    buyerBag[order.itemId] = (buyerBag[order.itemId] || 0) + order.qty;
    user.season.fame += 8;
    owner.season.fame += 10;
    state.orders.splice(idx, 1);
    pushDm(state, owner.id, {
      fromId: 'system',
      fromName: '암시장 중개인',
      fromSect: 'jaryeon',
      toName: owner.displayName,
      text: `${user.displayName}님이 [${order.itemName} ×${order.qty}]를 구매했습니다. 정산금 ${(order.totalPrice - fee).toLocaleString()}냥이 입금되었습니다.`,
    });
    return { ok: true, message: `${order.itemName} ×${order.qty} 구매 완료! (${order.totalPrice.toLocaleString()}냥)` };
  }

  // kind === 'request' (의뢰 납품)
  const myBag = order.isGear ? user.season.gear : user.season.inventory;
  if ((myBag[order.itemId] || 0) < order.qty) {
    return { ok: false, error: `납품할 ${order.itemName} 수량이 부족합니다.` };
  }
  myBag[order.itemId] -= order.qty;
  const ownerBag = order.isGear ? owner.season.gear : owner.season.inventory;
  ownerBag[order.itemId] = (ownerBag[order.itemId] || 0) + order.qty;
  user.season.silver += order.totalPrice;
  user.season.fame += 15;
  state.orders.splice(idx, 1);
  pushDm(state, owner.id, {
    fromId: 'system',
    fromName: '암시장 중개인',
    fromSect: 'hwahugak',
    toName: owner.displayName,
    text: `${user.displayName}님이 의뢰하신 [${order.itemName} ×${order.qty}]를 납품 완료했습니다.`,
  });
  return { ok: true, message: `의뢰 납품 완료! 보수 ${order.totalPrice.toLocaleString()}냥 + 명성 15 획득` };
}

export function cancelMarketOrder(state, user, { orderId }) {
  const idx = state.orders.findIndex((o) => o.id === orderId);
  if (idx === -1) return { ok: false, error: '주문을 찾을 수 없습니다.' };
  const order = state.orders[idx];
  if (order.sellerId !== user.id) return { ok: false, error: '본인의 주문만 취소할 수 있습니다.' };
  if (order.kind === 'sell') {
    const bag = order.isGear ? user.season.gear : user.season.inventory;
    bag[order.itemId] = (bag[order.itemId] || 0) + order.qty;
  } else {
    user.season.silver += order.totalPrice;
  }
  state.orders.splice(idx, 1);
  return { ok: true, message: '주문을 취소하고 예치 물품/은화를 돌려받았습니다.' };
}

export function advanceRound(state, reason = '일일 정산', now = Date.now()) {
  const scenario = getCurrentScenario(state);
  const nextDay = (state.season.day || 1) + 1;

  // 14일 초과 시 2주 시즌 자동 결산 및 차기 시즌 오픈!
  if (nextDay > state.season.totalDays) {
    return startNextSeason(state, '14일 시즌 자동 결산', now);
  }

  state.season.day = nextDay;
  state.season.round = (state.season.round || 1) + 1;
  state.season.lastRolloverKstDate = getKstDateKey(now);
  state.market = rollMarketPrices(state.market, scenario, nextDay);
  settleBlindAuction(state, { addNews, pushDm, addSystemChat });
  const expiredLoans = expirePawnLoans(state);
  for (const loan of expiredLoans) {
    const debtor = state.users[loan.userId];
    if (debtor && !debtor.banned) {
      addAutoBounty(
        state,
        debtor,
        Math.max(300, Math.round((loan.principal || 300) * 0.5)),
        `유명골목 전당포 사채 연체 (${loan.itemName} 유찰)`,
        '유명골목 전당포',
        { addNews, addSystemChat, pushDm, detainUserOneHour }
      );
    }
  }

  // 세관 경보 구역 갱신 + 구역 보유 배당금 계산
  let baekTax = 0;
  let heukTax = 0;
  for (const d of Object.values(state.districts)) {
    d.customsAlert = d.id === state.market.customsDistrictId;
    const meta = DISTRICT_MAP[d.id];
    if (d.owner === 'baek') baekTax += meta?.taxBonus || 100;
    else if (d.owner === 'heuk') heukTax += meta?.taxBonus || 100;
  }

  for (const u of Object.values(state.users)) {
    if (u.banned) continue;
    const sect = SECT_MAP[u.season.sectId] || SECTS[0];
    u.season.ap = GAME_META.maxAp;
    u.season.lastApAt = Date.now();
    u.season.heat = Math.max(0, (u.season.heat || 0) - 12);
    let dividend = 120;
    if (sect.side === 'baek') dividend += Math.round(baekTax * 0.25);
    else if (sect.side === 'heuk') dividend += Math.round(heukTax * 0.25);
    else dividend += 180; // 중립 4길드 기본 수임료 배당
    u.season.silver += dividend;
    payDailyFrontIncome(u);
  }
  payDailyCorpDividends(state);
  refreshNpcsDaily(state);
  ensureVaultV3State(state).radioStations = generateRadioStations(state);

  const customsDist = DISTRICT_MAP[state.market.customsDistrictId];
  const sugarPrice = state.market.prices.white_sugar;
  const sugarDelta = state.market.trends.white_sugar;
  addNews(state, {
    category: nextDay >= 10 ? '청산' : '시황',
    headline: `제${state.season.number}시즌 ${nextDay}일차 — 백당 시세 ${sugarPrice}냥 (${sugarDelta >= 0 ? `+${sugarDelta}` : sugarDelta})`,
    subhead: `${customsDist?.name || '제0부두'} 세관 특별검문 발령 · 전 조직 일일 배당 정산 완료`,
    body: `${reason}이 완료되어 모든 구성원의 행동력(AP)이 완충되고 구역 배당금이 지급되었습니다. 현재 백도 구역 세수 ${baekTax}냥 vs 흑도 구역 세수 ${heukTax}냥으로 치열한 접전이 이어지고 있습니다.`,
    quote: nextDay >= 10 ? '청산 주간입니다. 지금부터는 뒤통수를 조심하십시오.' : '오늘 밤 제0부두 물량이 심상치 않습니다.',
    quoteBy: '제선웅 (현천기문)',
    authorName: '흑야판 편집부',
    authorSect: 'hyeoncheon',
  });

  addSystemChat(
    state,
    'all',
    `[제${state.season.number}시즌 ${nextDay}일차 개시] 백당 ${sugarPrice}냥 · 세관 단속: ${customsDist?.name || '부두'} · 전원 AP 완충 & 배당금 지급!`
  );

  return { ok: true, seasonReset: false, day: nextDay };
}

/** 한국시간(KST) 00:00 자정 기준 하루 1회 자동 일차 정산 (재배포·재시작 시 밀림/중복 방지) */
export function checkKstMidnightRollover(state, now = Date.now()) {
  if (!state?.season) return { rolled: false };
  const today = getKstDateKey(now);
  if (!state.season.lastRolloverKstDate) {
    state.season.lastRolloverKstDate = today;
    return { rolled: false };
  }
  if (today > state.season.lastRolloverKstDate) {
    const res = advanceRound(state, '매일 자정(00:00 KST) 자동 일차 정산', now);
    state.season.lastRolloverKstDate = today;
    return { rolled: true, ...res };
  }
  return { rolled: false };
}

export function startNextSeason(state, reason = '시즌 결산', now = Date.now()) {
  const prevSeason = state.season.number || 1;
  const prevScenario = getCurrentScenario(state);

  // 구역 점령 집계
  let baekDist = 0;
  let heukDist = 0;
  for (const d of Object.values(state.districts)) {
    if (d.owner === 'baek') baekDist += 1;
    else if (d.owner === 'heuk') heukDist += 1;
  }
  const winnerSide =
    baekDist > heukDist || (baekDist === heukDist && state.season.baekPoints >= state.season.heukPoints)
      ? 'baek'
      : 'heuk';
  const winnerLabel = winnerSide === 'baek' ? '백도 연합' : '흑도 연합';

  const activeUsers = Object.values(state.users).filter((u) => !u.banned);
  const byFame = [...activeUsers].sort((a, b) => (b.season.fame || 0) - (a.season.fame || 0));
  const byProfit = [...activeUsers].sort((a, b) => (b.season.seasonProfit || 0) - (a.season.seasonProfit || 0));
  const mvp = byFame[0] || null;
  const tycoon = byProfit[0] || null;

  // 영구 훈장 지급
  if (mvp) {
    mvp.career.medals.push({ season: prevSeason, label: `S${prevSeason} 흑야의 대부(MVP)`, icon: '👑' });
  }
  if (tycoon && tycoon.id !== mvp?.id) {
    tycoon.career.medals.push({ season: prevSeason, label: `S${prevSeason} 백당 재벌왕`, icon: '🍬' });
  }
  for (const u of activeUsers) {
    const sect = SECT_MAP[u.season.sectId];
    if (sect && sect.side === winnerSide && (u.season.fame || 0) > 0) {
      u.career.medals.push({ season: prevSeason, label: `S${prevSeason} ${winnerLabel} 승리`, icon: '🏆' });
    }
    // 훈장 상한 유지 (최근 20개)
    if (u.career.medals.length > 20) u.career.medals = u.career.medals.slice(-20);
  }

  // 명예의 전당 아카이브 기록
  const hofEntry = {
    season: prevSeason,
    scenarioName: prevScenario.name,
    winnerSide,
    winnerLabel,
    baekDistricts: baekDist,
    heukDistricts: heukDist,
    mvpName: mvp ? `${mvp.displayName} (${SECT_MAP[mvp.season.sectId]?.name || ''})` : '없음',
    mvpFame: mvp?.season.fame || 0,
    tycoonName: tycoon ? `${tycoon.displayName} (${SECT_MAP[tycoon.season.sectId]?.name || ''})` : '없음',
    tycoonProfit: tycoon?.season.seasonProfit || 0,
    endedAt: now,
    reason,
  };
  state.hallOfFame.unshift(hofEntry);
  if (state.hallOfFame.length > MAX_HALL_OF_FAME) state.hallOfFame.length = MAX_HALL_OF_FAME;

  // 차기 2주 시즌 초기화 (계정·명예의 전당·훈장·시즌1 동문 인장은 100% 영구 계승!)
  const nextSeasonNum = prevSeason + 1;
  const nextScenario = SEASON_SCENARIOS[(nextSeasonNum - 1) % SEASON_SCENARIOS.length];
  state.season = {
    number: nextSeasonNum,
    day: 1,
    totalDays: GAME_META.seasonDays,
    scenarioId: nextScenario.id,
    startedAt: now,
    endsAt: now + GAME_META.seasonDays * 24 * 60 * 60 * 1000,
    baekPoints: 0,
    heukPoints: 0,
    neutralTrades: 0,
    round: 1,
    lastRolloverKstDate: getKstDateKey(now),
  };
  state.districts = createInitialDistricts();
  state.market = createWarmedMarket(nextScenario, 1);
  state.orders = [];
  resetNoirForNewSeason(state);

  for (const u of Object.values(state.users)) {
    u.lastSectId = u.season?.sectId || u.lastSectId || 'hwayang';
    u.career.seasonsPlayed = (u.career.seasonsPlayed || 1) + 1;
    // 새 시즌 출정 시 이전 선문 유지 또는 다른 선문으로 전향(IF) 선택 가능하도록 플래그 ON
    u.season = createFreshSeasonData(u.lastSectId, false);
  }

  addNews(state, {
    category: '호외',
    headline: `제${prevSeason}시즌 ${winnerLabel} 최종 승리! — 제${nextSeasonNum}시즌 「${nextScenario.name}」 개막`,
    subhead: `MVP ${hofEntry.mvpName} · 백당왕 ${hofEntry.tycoonName} 명예의 전당 영구 등재`,
    body: `2주간의 치열한 백당전선이 막을 내리고 새로운 IF 평행세계 「${nextScenario.name}」가 열렸습니다. 기존 계정의 훈장·별호·동문 인장은 모두 계승되며, 이번 시즌에는 기존 선문을 이어가거나 새 선문으로 전향할 수 있습니다.`,
    quote: nextScenario.subtitle,
    quoteBy: '흑야판 총편집국',
    authorName: '현천정보국',
    authorSect: 'hyeoncheon',
  });
  addSystemChat(
    state,
    'all',
    `🏆 제${prevSeason}시즌 결산 완료 (${winnerLabel} 승)! 제${nextSeasonNum}시즌 「${nextScenario.name}」가 시작되었습니다. 전당 탭에서 이전 선문을 유지하거나 새 선문으로 전향할 수 있습니다.`
  );

  return { ok: true, seasonReset: true, season: nextSeasonNum, hofEntry };
}

/** 10만 유저 환경에서 매 요청 O(N log N) 정렬을 제거하는 2.5초 WeakMap 스캔 캐시 */
const userScanCache = new WeakMap();

function computeUserAggregates(state, now) {
  const usersObj = state.users || {};
  const cached = userScanCache.get(state);
  if (cached && cached.ttlMs > 0 && now - cached.at < cached.ttlMs) {
    return cached.data;
  }
  const userIds = Object.keys(usersObj);
  const totalCount = userIds.length;
  // 500명 초과 대규모 서버에서만 2.5초 캐시 적용 (소규모·테스트는 즉시 반영)
  const ttlMs = totalCount > 500 ? 2500 : 0;

  // O(N) 1패스 스캔으로 Top-20 리더보드, 수감자(최대 30), 입원자(최대 30), 최근 활동 명부(최대 36) 동시 추출!
  const top20 = []; // [{ fame, user }] 오름차순 유지 (최소값 top20[0])
  const recentRoster = []; // [{ ts, user }] 최근 접속 36명
  const detainees = [];
  const patients = [];
  let activePlayers = 0;

  for (let i = 0; i < totalCount; i += 1) {
    const u = usersObj[userIds[i]];
    if (!u || u.banned) continue;
    activePlayers += 1;

    const fame = u.season?.fame || 0;
    if (top20.length < 20) {
      top20.push({ fame, u });
      if (top20.length === 20) top20.sort((a, b) => a.fame - b.fame);
    } else if (fame > top20[0].fame) {
      top20[0] = { fame, u };
      // 20개 삽입 정렬 (O(20) = 상수 시간!)
      let k = 0;
      while (k < 19 && top20[k].fame > top20[k + 1].fame) {
        const tmp = top20[k]; top20[k] = top20[k + 1]; top20[k + 1] = tmp;
        k += 1;
      }
    }

    const lastTs = u.lastLoginAt || u.createdAt || 0;
    if (recentRoster.length < 36) {
      recentRoster.push({ ts: lastTs, u });
      if (recentRoster.length === 36) recentRoster.sort((a, b) => a.ts - b.ts);
    } else if (lastTs > recentRoster[0].ts) {
      recentRoster[0] = { ts: lastTs, u };
      let k = 0;
      while (k < 35 && recentRoster[k].ts > recentRoster[k + 1].ts) {
        const tmp = recentRoster[k]; recentRoster[k] = recentRoster[k + 1]; recentRoster[k + 1] = tmp;
        k += 1;
      }
    }

    if (detainees.length < 30 && (u.season?.detainedUntil || 0) > now) {
      detainees.push({
        userId: u.id,
        displayName: u.displayName,
        sectId: u.season.sectId,
        sectName: SECT_MAP[u.season.sectId]?.name || '',
        detainedUntil: u.season.detainedUntil,
        bailAmount: u.season.bailAmount || calcBailAmount(u),
        reason: u.season.detainReason || '불시검문 적발',
      });
    }

    if (patients.length < 30 && (u.season?.hospitalUntil || 0) > now) {
      patients.push({
        userId: u.id,
        displayName: u.displayName,
        sectId: u.season.sectId,
        sectName: SECT_MAP[u.season.sectId]?.name || '',
        hospitalUntil: u.season.hospitalUntil,
        reason: u.season.hospitalReason || '비무 부상 입원',
      });
    }
  }

  top20.sort((a, b) => b.fame - a.fame);
  const leaderboard = top20.map((x) => userPublicSummary(x.u));

  recentRoster.sort((a, b) => b.ts - a.ts);
  const roster = recentRoster.map(({ u }) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    sectId: u.season.sectId,
    sectName: SECT_MAP[u.season.sectId]?.name || '',
    side: SECT_MAP[u.season.sectId]?.side || 'neutral',
    currentDistrictId: u.season.currentDistrictId || 'hwahu_bakery',
    betrayerMark: Boolean(u.season.betrayerMark),
  }));

  const data = { leaderboard, detainees, patients, roster, totalPlayers: activePlayers };
  if (ttlMs > 0) userScanCache.set(state, { at: now, ttlMs, totalCount, data });
  return data;
}

/**
 * 공용 스냅샷 베이스 1회 계산 (N명 브로드캐스트 시 CPU/메모리 절감)
 */
export function buildPublicSnapshotBase(state, onlineCount = 0, env = process.env) {
  const scenario = getCurrentScenario(state);
  const phase = getSeasonPhase(state.season.day || 1);
  const now = Date.now();
  const { leaderboard, detainees, patients, roster, totalPlayers } = computeUserAggregates(state, now);

  const baekDistricts = Object.values(state.districts).filter((d) => !DISTRICT_MAP[d.id]?.isSanctuary && d.owner === 'baek').length;
  const heukDistricts = Object.values(state.districts).filter((d) => !DISTRICT_MAP[d.id]?.isSanctuary && d.owner === 'heuk').length;
  const weather = NIGHT_WEATHERS[((state.season.number || 1) + (state.season.day || 1) + (state.market.round || 1)) % NIGHT_WEATHERS.length];

  return {
    online: onlineCount,
    serverNow: now,
    weather,
    detainees,
    patients,
    noir: {
      ...buildPublicNoirSnapshot(state),
      ...buildPublicNoirV2Snapshot(state),
      ...buildPublicVaultV3Snapshot(state),
      npcs: buildPublicNpcSnapshot(state),
    },
    roster,
    config: {
      inviteOnly: Boolean(state.config.inviteOnly),
      s1Only: isS1OnlyMode(state, env),
      s1Linked: Boolean(resolveS1AuthUrl(state, env) || Object.keys(state.legacyDirectory || {}).length > 0),
      hwahugakOpen: state.config.hwahugakOpen !== false,
      bannerNotice: state.config.bannerNotice || '',
      bannerAt: state.config.bannerAt || 0,
      latestPopupAnnouncementId: state.config.latestPopupAnnouncementId || '',
    },
    announcements: (state.announcements || []).slice(0, 20),
    season: {
      ...state.season,
      scenario,
      phase,
      baekDistricts,
      heukDistricts,
      totalPlayers,
    },
    districts: state.districts,
    market: {
      round: state.market.round,
      tick: state.market.tick || 1,
      day: state.market.day,
      prices: state.market.prices,
      trends: state.market.trends,
      customsDistrictId: state.market.customsDistrictId,
      history: (state.market.history || []).slice(-MAX_MARKET_HISTORY),
      rumors: (state.market.rumors || []).slice(0, 6),
      updatedAt: state.market.updatedAt,
    },
    orders: state.orders.slice(0, 40),
    news: state.news.slice(0, 20),
    chat: state.chat.filter((m) => !m.hidden),
    leaderboard,
    hallOfFame: state.hallOfFame.slice(0, 15),
  };
}

/** 개인 오버레이 (1인 전송용) */
export function buildPersonalSnapshot(state, publicBase, user, isGm = false, storageStatus = null) {
  let me = null;
  let intel = null;
  let dms = [];
  if (user) {
    syncUserAp(user);
    const vs = ensureUserVitalState(user);
    const sect = SECT_MAP[user.season.sectId] || SECTS[0];
    const rank = getRankForFame(user.season.fame || 0);
    me = {
      ...userPublicSummary(user),
      ap: user.season.ap,
      maxAp: GAME_META.maxAp,
      apRegenMinutes: GAME_META.apRegenMinutes,
      nextApAt: user.season.ap < GAME_META.maxAp
        ? (user.season.lastApAt || Date.now()) + GAME_META.apRegenMinutes * 60 * 1000
        : 0,
      hp: vs.hp,
      maxHp: vs.maxHp,
      dead: vs.dead || null,
      reincarnations: vs.reincarnations || 0,
      deathCount: vs.deathCount || 0,
      revengeBuffUntil: vs.revengeBuffUntil || 0,
      sectWanted: Object.values(vs.sectWanted || {}),
      nemesisNpcIds: vs.nemesisNpcIds || [],
      currentDistrictId: user.season.currentDistrictId || 'hwahu_bakery',
      travel: user.season.travel || null,
      detainedUntil: user.season.detainedUntil || 0,
      detainReason: user.season.detainReason || '',
      bailAmount: user.season.bailAmount || 0,
      hospitalReason: user.season.hospitalReason || '',
      isSpy: Boolean(user.season.isSpy),
      spyForSide: user.season.spyForSide || null,
      spySuspicion: user.season.spySuspicion || 0,
      bloodBrotherId: user.season.bloodBrotherId || null,
      bloodBrotherName: user.season.bloodBrotherId ? (state.users[user.season.bloodBrotherId]?.displayName || '') : '',
      betrayerMark: Boolean(user.season.betrayerMark),
      customsImmunityUntil: user.season.customsImmunityUntil || 0,
      bloodDebts: Object.entries(user.season.bloodDebts || {})
        .filter(([, v]) => v && v.expiresAt > Date.now())
        .map(([attackerId, v]) => ({ attackerId, attackerName: v.attackerName, expiresAt: v.expiresAt })),
      dailyMissions: ensureDailyMissions(state, user),
      myBid: state.noir?.auction?.bids?.[user.id]?.amount || 0,
      myPawnLoans: (state.noir?.pawnLoans || []).filter((l) => l.userId === user.id),
      incomingOaths: (state.noir?.oathRequests || []).filter((r) => r.toId === user.id),
      incomingExtortions: (state.noir?.extortions || []).filter((e) => e.toId === user.id && e.expiresAt > Date.now()),
      completedContractIds: (state.noir?.contracts || []).filter((c) => c.completedBy?.includes(user.id)).map((c) => c.id),
      ...buildPersonalVaultV3Snapshot(state, user),
      duelLoadout: user.season.duelLoadout || { tactic: 'rush', slots: ['strike', 'sig', 'guard'] },
      inventory: user.season.inventory,
      avgCosts: user.season.avgCosts || {},
      gear: user.season.gear,
      needsSectChoice: Boolean(user.season.needsSectChoice),
      lastSectId: user.lastSectId || sect.id,
      career: user.career,
      legacy: user.legacy,
      blockedIds: user.blockedIds || [],
      castellaCountToday: user.season.castellaUsedDay === state.season.day ? user.season.castellaCountToday : 0,
      rankLevel: rank.level,
      unreadDms: (state.dms[user.id] || []).filter((d) => d.toId === user.id && d.fromId !== user.id && (d.createdAt || 0) > (user.season.lastDmReadAt || 0)).length,
    };
    const canSeeIntel = sect.id === 'hyeoncheon' || user.season.intelUnlockedRound === state.market.round;
    if (canSeeIntel) {
      intel = {
        round: state.market.round,
        nextForecast: state.market.nextForecast,
        nextCustomsDistrictId: state.market.nextCustomsDistrictId,
      };
    }
    dms = (state.dms[user.id] || []).slice(-40);
  }

  // 채팅 차단/진영/선문/구역별 RP 4채널 필터링
  const mySide = me?.side || 'all';
  const mySectId = me?.sectId || '';
  const myDistId = me?.currentDistrictId || 'hwahu_bakery';
  const blocked = new Set(me?.blockedIds || []);
  const filteredChat = publicBase.chat.filter((m) => {
    if (blocked.has(m.userId)) return false;
    if (m.channel === 'baek' || m.channel === 'heuk' || m.channel === 'neutral') {
      return isGm || m.channel === mySide;
    }
    if (m.channel.startsWith('rp_side:')) {
      return isGm || m.channel === `rp_side:${mySide}`;
    }
    if (m.channel.startsWith('rp_sect:')) {
      return isGm || m.channel === `rp_sect:${mySectId}`;
    }
    if (m.channel.startsWith('rp_dist:')) {
      return isGm || m.channel === `rp_dist:${myDistId}`;
    }
    return true;
  });

  const payload = {
    ...publicBase,
    chat: filteredChat.slice(-260),
    me,
    intel,
    dms,
    isGm,
    unreadTickets: isGm ? state.tickets.filter((t) => t.status === 'open').length : 0,
  };

  if (isGm) {
    payload.gmSummary = {
      storage: storageStatus,
      totalAccounts: Object.keys(state.users).length,
      openTickets: state.tickets.filter((t) => t.status === 'open').length,
      activeInvites: Object.values(state.invites).filter((i) => !i.revoked).length,
      totalTrades: state.stats.totalTrades || 0,
      totalSaltScams: state.stats.totalSaltScams || 0,
    };
  }
  return payload;
}

/** 온디맨드 공유 카드 데이터 (card.get RPC 전용 — 호외 / 유치장 머그샷 / 백약의원 입원 / 비무 승전보) */
export function buildShareCardData(state, user, rawOpts = null) {
  const opts = typeof rawOpts === 'string' ? { articleId: rawOpts, mode: 'news' } : (rawOpts || {});
  const mode = opts.mode || 'news';
  const scenario = getCurrentScenario(state);
  const mySect = user ? SECT_MAP[user.season.sectId] : null;
  const userName = user?.displayName || '제0부두 밀수꾼';
  const photo = user?.avatarVersion ? `/api/avatar/${user.id}?v=${user.avatarVersion}` : null;
  const baseDate = `제${state.season.number}시즌 ${state.season.day}일차 · ${scenario.name}`;
  const sidebar = state.news.slice(0, 2).map((n) => ({
    title: n.headline.slice(0, 20),
    text: (n.subhead || n.body || '').slice(0, 56),
  }));

  if (mode === 'mugshot') {
    const bail = Number(user?.season?.bailAmount || 350).toLocaleString();
    const headline = `${userName}, "제과용 설탕입니다!" 우기다 1시간 유치장 수감`;
    return {
      templateId: 'newspaper',
      tweetText: `🚨 [선문야사: 흑야 IF] "${headline}"\n보석금 ${bail}냥만 누가 좀 보태주세요... #선문야사IF #백당전선`,
      data: {
        paper: '제0부두 세관 머그샷',
        edition: '拘禁',
        date: baseDate,
        issue: `수감번호 S${state.season.number}-${state.season.day}`,
        headline,
        subhead: `소속: ${mySect ? `${mySect.noirName} (${mySect.name})` : '미확인'} · 보석금 ${bail}냥 책정`,
        body: user?.season?.detainReason || '부두 불시검문에서 주어 없는 흰 가루(설탕?)를 소지한 채 "카스텔라용 설탕입니다!"라고 끝까지 주장하다 실제 시간 1시간 세관 유치장에 연행되었다.',
        quote: '단맛에 기분이 좋아지는 것 같은데… 정말 단맛 때문일까요? 일단 풀어주세요!',
        quoteBy: `${userName} (세관 유치장 3번방)`,
        photo,
        photoName: `${userName} · 수감 중`,
        photoCaption: `보석금 ${bail}냥 · 동문 구출 대기`,
        sidebar,
        footer: '#선문야사IF #백당전선 #설탕유치장',
      },
    };
  }

  if (mode === 'hospital') {
    const headline = `${userName}, 부두 1:1 비무서 피떡 되어 백약의원 긴급 후송`;
    return {
      templateId: 'newspaper',
      tweetText: `🏥 [선문야사: 흑야 IF] "${headline}"\n백약곡 의원님 살려주세요... #선문야사IF #백당전선`,
      data: {
        paper: '백약의원 응급진단서',
        edition: '重傷',
        date: baseDate,
        issue: `병상 S${state.season.number}-${state.season.day}`,
        headline,
        subhead: `담당: 백약곡 뒷골목 약사 · 절대 안정 및 청심탕 투여 권고`,
        body: user?.season?.hospitalReason || '심야 부두 1:1 3합 비무에서 처참히 패배하여 만신창이가 된 채 백약의원 응급실로 실려 왔다. 회복까지 상당한 시간이 소요될 전망이다.',
        quote: '크흑… 다음엔 꼭 3합 초식 맞춰서 두 배로 갚아주마…',
        quoteBy: `${userName} (백약의원 입원실)`,
        photo,
        photoName: `${userName} · 입원 중`,
        photoCaption: `${mySect ? `${mySect.noirName} · ` : ''}백약곡 치료 대기`,
        sidebar,
        footer: '#선문야사IF #백당전선 #백약의원',
      },
    };
  }

  if (mode === 'duel') {
    const summary = opts.summary || {};
    const won = Boolean(summary.won);
    const opponent = cleanText(summary.opponentName || '상대 조직원', 20);
    const headline = won
      ? `${userName}, 부두 1:1 비무서 ${opponent} 피떡 제압 — 백약의원 직행!`
      : `${userName}, ${opponent}과의 1:1 비무 혈투 끝 백약의원 후송`;
    const body = cleanText(summary.message || '심야 부두 한복판에서 3합 무공 비무가 벌어지며 일대가 아수라장이 되었다.', 180);
    return {
      templateId: 'newspaper',
      tweetText: `⚔️ [선문야사: 흑야 IF] ${headline}\n#선문야사IF #백당전선`,
      data: {
        paper: '선문야사 흑야판 · 비무속보',
        edition: won ? '完勝' : '血鬪',
        date: baseDate,
        issue: `비무록 S${state.season.number}-${state.season.day}`,
        headline,
        subhead: `${userName} (${mySect?.name || '강호'}) VS ${opponent} · 1:1 3합 결투`,
        body,
        quote: won ? '제0부두에서 설탕(?)을 들려면 이 정도 무공은 갖춰야지.' : '오늘 진 빚은 백약의원 퇴원하자마자 이자 쳐서 갚는다.',
        quoteBy: userName,
        photo,
        photoName: userName,
        photoCaption: `${mySect ? `${mySect.noirName} · ` : ''}${won ? '비무 승전보' : '설욕 예고'}`,
        sidebar,
        footer: '#선문야사IF #백당전선 #부두비무',
      },
    };
  }

  const articleId = opts.articleId || null;
  const art =
    (articleId && state.news.find((n) => n.id === articleId)) ||
    state.news[0] || {
      headline: `제${state.season.number}시즌 백당전선 개막`,
      subhead: '백도와 흑도, 그리고 중립 4길드의 은밀한 거래',
      body: '제0부두에 순도 99% 특급 백당 화물선이 입항하며 도시 전역이 술렁이고 있다.',
      quote: '설탕과 불을 다스리는 자가 천하를 먹입니다!',
      quoteBy: '백율석 (화후각)',
    };

  return {
    templateId: 'newspaper',
    tweetText: `📰 [선문야사: 흑야판] "${art.headline}"\n#선문야사IF #백당전선`,
    data: {
      paper: '선문야사 흑야판',
      edition: art.category === '특종' ? '特種' : '號外',
      date: baseDate,
      issue: `제${state.season.number}-${state.season.day}호`,
      headline: art.headline,
      subhead: art.subhead,
      body: art.body,
      quote: art.quote || '오늘 밤 제0부두에 안개가 짙습니다.',
      quoteBy: art.quoteBy || art.authorName || '편집국',
      photo,
      photoName: user?.displayName || art.authorName || '흑야판',
      photoCaption: user
        ? `${mySect?.noirName || ''} · ${user.displayName}`
        : '《선문야사: 흑야 IF》 공식 호외',
      sidebar,
      footer: '#선문야사IF #백당전선',
    },
  };
}

export function handleNoirOp(state, user, op, payload) {
  syncUserAp(user);
  if (op !== 'npc.reincarnate' && isUserDead(user)) {
    return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 새 몸으로 부활하세요!' };
  }
  const helpers = { addNews, addSystemChat, pushDm, detainUserOneHour };
  switch (op) {
    case 'spy.enlist': return enlistAsSpy(state, user);
    case 'spy.sabotage': return performSpySabotage(state, user, payload, helpers);
    case 'spy.accuse': return accuseSpy(state, user, payload, helpers);
    case 'boss.claim': return claimBoss(state, user, helpers);
    case 'boss.rally': return setBossRally(state, user, payload, helpers);
    case 'boss.coup': return signCoup(state, user, helpers);
    case 'bounty.post': return postBounty(state, user, payload, helpers);
    case 'bounty.hunt': return huntBounty(state, user, payload, helpers);
    case 'oath.propose': return proposeBloodOath(state, user, payload, helpers);
    case 'oath.accept': return acceptBloodOath(state, user, payload, helpers);
    case 'oath.betray': return betrayBloodOath(state, user, helpers);
    case 'auction.bid': return placeBlindBid(state, user, payload);
    case 'phone.rumor': return sendAnonymousPayphone(state, user, payload, helpers);
    case 'pawn.pledge': return pledgePawnLoan(state, user, payload);
    case 'pawn.redeem': return redeemPawnLoan(state, user, payload);
    case 'rob.player': return robPlayerCargo(state, user, payload, helpers);
    case 'duel.loadout': return saveDuelLoadout(state, user, payload);
    case 'clinic.heal': return healClinicPatient(state, user, payload, helpers);
    case 'turf.declare': return declareTurfWar(state, user, payload, helpers);
    case 'purge.start': return startPurgeTrial(state, user, payload, helpers);
    case 'purge.vote': return votePurgeTrial(state, user, payload, helpers);
    case 'extort.send': return sendExtortion(state, user, payload, helpers);
    case 'extort.respond': return respondExtortion(state, user, payload, helpers);
    case 'racket.collect': return collectRacketVault(state, user, helpers);
    case 'jail.breakout': return attemptJailBreakout(state, user, helpers);
    case 'jail.ambush': return ambushConvoyRescue(state, user, payload, helpers);
    case 'jail.visit': return visitDetainee(state, user, payload, helpers);
    case 'contract.execute': return executeUnderworldContract(state, user, payload, helpers);
    case 'market.manipulate': return manipulateMarket(state, user, payload, helpers);
    case 'roulette.start': return startSaltRoulette(state, user, payload, helpers);
    case 'roulette.pull': return pullSaltRoulette(state, user, helpers);
    case 'npc.duel': return duelNpc(state, user, payload, helpers);
    case 'npc.assassinate': return assassinateNpc(state, user, payload, helpers);
    case 'npc.interrogate': return interrogateNpc(state, user, payload, helpers);
    case 'npc.recruit_spy': return recruitNpcSpy(state, user, payload, helpers);
    case 'npc.reincarnate': return reincarnateUser(state, user, helpers);
    case 'npc.clinic_rest': return clinicPatchUpHp(state, user);
    case 'customs.next': return startCustomsShift(state, user);
    case 'customs.judge': return judgeCustomsVisitor(state, user, payload, helpers);
    case 'radio.tune': return tuneRadioFrequency(state, user, payload);
    case 'bar.serve': return serveBarDrink(state, user, payload);
    case 'breach.start': return startVaultBreach(state, user);
    case 'breach.pick': return pickVaultBreachCell(state, user, payload, helpers);
    case 'fixer.run': return runFixerOrConvoy(state, user, payload, helpers);
    case 'front.buy': return buyOrUpgradeFront(state, user, payload);
    case 'front.launder': return launderViaFront(state, user, payload, helpers);
    case 'dilemma.play': return playPrisonersDilemma(state, user, payload, helpers);
    case 'short.open': return openShortPosition(state, user, payload);
    case 'short.close': return closeShortPosition(state, user, payload);
    case 'corp.trade': return tradeCorpShare(state, user, payload, helpers);
    default: return { ok: false, error: '알 수 없는 조직 작전입니다.' };
  }
}

export function tickExpiredNoirEvents(state) {
  const helpers = { addNews, addSystemChat, pushDm, detainUserOneHour };
  const c1 = settleExpiredNoirEvents(state, helpers);
  const c2 = settleExpiredNoirV2(state, helpers);
  return Boolean(c1 || c2);
}

/** 운영자(GM) 5탭 통합 관제 액션 */
export function handleGmAction(state, storage, { action, params = {} }, env = process.env) {
  switch (action) {
    case 'dashboard': {
      return {
        ok: true,
        data: {
          storage: storage.getStatus(),
          config: {
            ...state.config,
            s1Only: isS1OnlyMode(state, env),
            s1AuthUrl: resolveS1AuthUrl(state, env),
            envS1AuthUrl: normalizeS1Url(env.S1_AUTH_URL || ''),
            legacyDirectoryCount: Object.keys(state.legacyDirectory || {}).length,
          },
          season: state.season,
          announcements: (state.announcements || []).slice(0, 30),
          invites: Object.values(state.invites).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
          tickets: state.tickets.slice(0, 80),
          users: Object.values(state.users)
            .sort((a, b) => (b.lastLoginAt || 0) - (a.lastLoginAt || 0))
            .slice(0, 150)
            .map((u) => ({
              ...userPublicSummary(u),
              createdAt: u.createdAt,
              lastLoginAt: u.lastLoginAt,
              seasonsPlayed: u.career?.seasonsPlayed || 1,
            })),
        },
      };
    }

    case 'set_notice': {
      state.config.bannerNotice = cleanText(params.text || '', 160);
      state.config.bannerAt = Date.now();
      return { ok: true, message: state.config.bannerNotice ? '긴급 공지를 게시했습니다.' : '긴급 공지를 내렸습니다.', saveNow: true };
    }

    case 'publish_announcement': {
      const title = cleanText(params.title || '', 120);
      const body = cleanMultilineText(params.body || '', 4000);
      if (!title || !body) {
        return { ok: false, error: '공지 제목과 본문을 모두 입력해 주세요.' };
      }
      if (!Array.isArray(state.announcements)) state.announcements = [];
      const now = Date.now();
      const popup = params.popup !== false && params.popup !== '0';
      const pinned = Boolean(params.pinned && params.pinned !== '0');
      const entry = {
        id: makeId('ann'),
        title,
        body,
        popup,
        pinned,
        authorName: cleanText(params.authorName || '운영진', 30) || '운영진',
        createdAt: now,
        updatedAt: now,
      };
      state.announcements.unshift(entry);
      // 고정 공지 우선 정렬 후 최근 30건 유지
      state.announcements.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));
      if (state.announcements.length > 30) state.announcements.length = 30;
      if (popup) {
        state.config.latestPopupAnnouncementId = entry.id;
      }
      addSystemChat(state, 'all', `📢 [전체 공지사항] ${title} — 상단 [📢 공지] 버튼에서 전문을 확인하세요!`);
      return {
        ok: true,
        announcement: entry,
        message: popup
          ? '📢 큰 전체 공지사항을 게시하고 전 유저 화면에 팝업을 띄웠습니다!'
          : '📢 전체 공지사항을 게시했습니다!',
        saveNow: true,
      };
    }

    case 'edit_announcement': {
      if (!Array.isArray(state.announcements)) state.announcements = [];
      const target = state.announcements.find((a) => a.id === params.id);
      if (!target) return { ok: false, error: '수정할 공지사항을 찾을 수 없습니다.' };
      const title = cleanText(params.title || '', 120);
      const body = cleanMultilineText(params.body || '', 4000);
      if (!title || !body) return { ok: false, error: '공지 제목과 본문을 모두 입력해 주세요.' };
      target.title = title;
      target.body = body;
      target.pinned = Boolean(params.pinned && params.pinned !== '0');
      target.popup = params.popup !== false && params.popup !== '0';
      target.updatedAt = Date.now();
      state.announcements.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.createdAt || 0) - (a.createdAt || 0));
      if (target.popup) {
        state.config.latestPopupAnnouncementId = `${target.id}:${target.updatedAt}`;
      }
      return { ok: true, announcement: target, message: '공지사항을 수정했습니다.', saveNow: true };
    }

    case 'delete_announcement': {
      if (!Array.isArray(state.announcements)) state.announcements = [];
      const idx = state.announcements.findIndex((a) => a.id === params.id);
      if (idx === -1) return { ok: false, error: '삭제할 공지사항을 찾을 수 없습니다.' };
      const [removed] = state.announcements.splice(idx, 1);
      if (String(state.config.latestPopupAnnouncementId || '').startsWith(removed.id)) {
        const nextPopup = state.announcements.find((a) => a.popup);
        state.config.latestPopupAnnouncementId = nextPopup ? nextPopup.id : '';
      }
      return { ok: true, message: '공지사항을 삭제했습니다.', saveNow: true };
    }

    case 'reward_all': {
      const silver = clamp(Math.floor(Number(params.silver || 0)), 0, 100000);
      const ap = clamp(Math.floor(Number(params.ap || 0)), 0, 20);
      const reason = cleanText(params.reason || '운영진 전서버 특별 보급', 60);
      let count = 0;
      for (const u of Object.values(state.users)) {
        if (u.banned) continue;
        u.season.silver += silver;
        u.season.ap = Math.min(GAME_META.maxAp + 8, u.season.ap + ap);
        count += 1;
      }
      addSystemChat(state, 'all', `[전서버 보급] ${reason} — 은화 +${silver.toLocaleString()}냥 · AP +${ap} (${count}명 지급)`);
      return { ok: true, message: `전체 ${count}명에게 보상 지급 완료!`, saveNow: true };
    }

    case 'advance_round': {
      const res = advanceRound(state, cleanText(params.reason || '운영진 수동 일차 정산', 40));
      return { ok: true, message: res.seasonReset ? `시즌 결산 및 제${res.season}시즌 개막 완료!` : `${res.day}일차 정산 완료!`, saveNow: true };
    }

    case 'reset_season': {
      const res = startNextSeason(state, cleanText(params.reason || '운영진 시즌 전환', 40));
      return { ok: true, message: `제${res.season}시즌을 시작하고 명예의 전당에 기록했습니다!`, saveNow: true };
    }

    case 'reboot_season1': {
      rebootToSeason1V3(state, cleanText(params.reason || '운영진 시즌 1 전체 리부트 초기화', 40));
      return { ok: true, message: '🔄 계정·연동 정보를 보존하고 제1시즌 1일차 + 100인 NPC로 깔끔하게 초기화했습니다!', saveNow: true };
    }

    case 'full_wipe_server': {
      fullWipeToFreshStartV4(state, cleanText(params.reason || '운영진 서버 전면 백지 초기화', 40));
      return { ok: true, message: '🧹 기존 체류자·유저·세션·기록을 모두 싹 밀고 제1시즌 1일차로 완전 백지 개장했습니다! (시즌1 연동·초대코드 유지)', saveNow: true };
    }

    case 'settle_auction': {
      const win = settleBlindAuction(state, { addNews, pushDm, addSystemChat });
      return {
        ok: true,
        message: win ? `낙하가 경매 마감! ${win.winnerName}님께 ${win.amount.toLocaleString()}냥 낙찰 + 신규 경매 오픈` : '입찰자가 없어 신규 경매로 전환했습니다.',
        saveNow: true,
      };
    }

    case 'import_legacy_users': {
      let rows = params.users;
      if (typeof rows === 'string') {
        try { rows = JSON.parse(rows); } catch { return { ok: false, error: 'JSON 형식이 올바르지 않습니다.' }; }
      }
      if (rows && !Array.isArray(rows) && Array.isArray(rows.users)) {
        // seonmun-backup-*.json 원본 포맷도 그대로 지원!
        rows = extractUsersFromS1Backup(rows);
      }
      if (!Array.isArray(rows)) return { ok: false, error: '유저 배열 JSON 또는 seonmun-backup JSON을 입력해 주세요.' };
      const res = importLegacyDirectory(state, rows);
      return {
        ok: true,
        message: `선문야사 시즌1 계정 ${res.imported}건 등록 완료! (누적 ${res.total}명 무가입 로그인 가능)`,
        saveNow: true,
      };
    }

    case 'toggle_s1_only': {
      state.config.s1Only = !isS1OnlyMode(state, env);
      return {
        ok: true,
        message: state.config.s1Only
          ? '시즌 1 동문 전용 모드를 켰습니다. (일반 회원가입 숨김 · 시즌 1 아이디/비번 즉시 입장)'
          : '시즌 1 동문 전용 모드를 껐습니다. (신규 회원가입 허용)',
        saveNow: true,
      };
    }

    case 'set_s1_url': {
      const raw = String(params.s1AuthUrl || '').trim();
      if (!raw) {
        state.config.s1AuthUrl = '';
        return { ok: true, message: '시즌 1 실시간 연동 주소를 비웠습니다.', saveNow: true, s1AuthUrl: '' };
      }
      const normalized = normalizeS1Url(raw);
      if (!normalized) {
        return { ok: false, error: '올바른 http:// 또는 https:// 형식의 시즌 1 서버 주소를 입력해 주세요.' };
      }
      state.config.s1AuthUrl = normalized;
      return {
        ok: true,
        message: `시즌 1 실시간 연동 주소를 저장했습니다: ${normalized}`,
        saveNow: true,
        s1AuthUrl: normalized,
      };
    }

    case 'toggle_invite_only': {
      state.config.inviteOnly = !state.config.inviteOnly;
      return {
        ok: true,
        message: `코드배포제를 ${state.config.inviteOnly ? 'ON (초대 코드 필수)' : 'OFF (자유 가입)'}로 전환했습니다.`,
        saveNow: true,
      };
    }

    case 'create_invites': {
      const count = clamp(Math.floor(Number(params.count || 1)), 1, 50);
      const maxUses = clamp(Math.floor(Number(params.maxUses || 1)), 1, 10000);
      const customCode = normalizeInviteCode(params.customCode || '');
      const label = cleanText(params.label || 'GM 발급 초대 코드', 40);
      const created = [];

      if (customCode) {
        if (customCode.length < 3 || customCode.length > 32) {
          return { ok: false, error: '커스텀 코드는 3~32자로 입력해 주세요.' };
        }
        if (state.invites[customCode] && !state.invites[customCode].revoked) {
          return { ok: false, error: '이미 존재하는 초대 코드입니다.' };
        }
        state.invites[customCode] = {
          code: customCode,
          label,
          maxUses,
          usedCount: 0,
          usedBy: [],
          revoked: false,
          createdAt: Date.now(),
        };
        created.push(customCode);
      } else {
        for (let i = 0; i < count; i += 1) {
          let code = generateInviteCode(params.prefix || 'NOIR');
          while (state.invites[code]) code = generateInviteCode(params.prefix || 'NOIR');
          state.invites[code] = {
            code,
            label,
            maxUses,
            usedCount: 0,
            usedBy: [],
            revoked: false,
            createdAt: Date.now(),
          };
          created.push(code);
        }
      }
      return { ok: true, created, message: `초대 코드 ${created.length}건 (각 최대 ${maxUses.toLocaleString()}명) 발급 완료!`, saveNow: true };
    }

    case 'revoke_invite': {
      const code = normalizeInviteCode(params.code);
      if (!state.invites[code]) return { ok: false, error: '코드를 찾을 수 없습니다.' };
      state.invites[code].revoked = true;
      return { ok: true, message: `초대 코드 ${code} 폐기 완료.`, saveNow: true };
    }

    case 'reply_ticket': {
      const ticket = state.tickets.find((t) => t.id === params.ticketId);
      if (!ticket) return { ok: false, error: '접수 건을 찾을 수 없습니다.' };
      const reply = cleanText(params.reply || '', 300);
      if (!reply) return { ok: false, error: '답변 내용을 입력해 주세요.' };
      ticket.status = 'resolved';
      ticket.reply = reply;
      ticket.repliedAt = Date.now();
      let dmTargetId = null;
      if (ticket.userId && state.users[ticket.userId]) {
        pushDm(state, ticket.userId, {
          fromId: 'gm',
          fromName: '운영 관제센터',
          fromSect: 'hyeoncheon',
          toName: ticket.displayName,
          text: `[${ticket.category} 답변] ${reply}`,
          isGm: true,
        });
        dmTargetId = ticket.userId;
      }
      return { ok: true, message: '답변 등록 및 작성자 1:1 밀담(DM) 자동 발송 완료!', dmTargetId, saveNow: true };
    }

    case 'user_reward': {
      const u = state.users[params.userId];
      if (!u) return { ok: false, error: '유저를 찾을 수 없습니다.' };
      const silver = clamp(Math.floor(Number(params.silver || 0)), -100000, 100000);
      const fame = clamp(Math.floor(Number(params.fame || 0)), -5000, 5000);
      u.season.silver = Math.max(0, u.season.silver + silver);
      u.season.fame = Math.max(0, u.season.fame + fame);
      return { ok: true, message: `${u.displayName}님에게 은화 ${silver >= 0 ? `+${silver}` : silver} / 명성 ${fame >= 0 ? `+${fame}` : fame} 반영 완료.`, saveNow: true };
    }

    case 'user_reset_pw': {
      const u = state.users[params.userId];
      if (!u) return { ok: false, error: '유저를 찾을 수 없습니다.' };
      const tempPw = cleanText(params.newPassword || 'noir1234', 32);
      if (tempPw.length < 4) return { ok: false, error: '새 비밀번호는 4자 이상이어야 합니다.' };
      u.passwordHash = hashPassword(tempPw);
      revokeUserSessions(state, u.id);
      return { ok: true, message: `${u.displayName}님의 비밀번호를 초기화했습니다 (임시 비번: ${tempPw}).`, saveNow: true };
    }

    case 'user_toggle_ban': {
      const u = state.users[params.userId];
      if (!u) return { ok: false, error: '유저를 찾을 수 없습니다.' };
      u.banned = !u.banned;
      if (u.banned) revokeUserSessions(state, u.id);
      return { ok: true, message: `${u.displayName}님을 ${u.banned ? '차단' : '차단 해제'}했습니다.`, saveNow: true };
    }

    case 'purge_content': {
      const target = params.target;
      if (target === 'chat') {
        state.chat = [];
        addSystemChat(state, 'all', '운영진에 의해 담소 기록이 정리되었습니다.');
        return { ok: true, message: '전체 담소 채팅을 청소했습니다.', saveNow: true };
      }
      if (target === 'news') {
        state.news = state.news.slice(0, 1);
        return { ok: true, message: '최신 호외 1건을 남기고 이전 흑야판 기사를 청소했습니다.', saveNow: true };
      }
      if (target === 'orders') {
        // 에스크로 반환 후 정리
        for (const ord of state.orders) {
          const owner = state.users[ord.sellerId];
          if (!owner) continue;
          if (ord.kind === 'sell') {
            const bag = ord.isGear ? owner.season.gear : owner.season.inventory;
            bag[ord.itemId] = (bag[ord.itemId] || 0) + ord.qty;
          } else {
            owner.season.silver += ord.totalPrice;
          }
        }
        state.orders = [];
        return { ok: true, message: '암시장 거래판을 안전 환불 후 청소했습니다.', saveNow: true };
      }
      return { ok: false, error: '청소 대상을 선택해 주세요.' };
    }

    default:
      return { ok: false, error: '알 수 없는 운영 명령입니다.' };
  }
}

export function submitTicket(state, user, { category, title, body }) {
  const cleanTitle = cleanText(title, 60);
  const cleanBody = cleanText(body, 400);
  if (cleanTitle.length < 2 || cleanBody.length < 4) {
    return { ok: false, error: '제목과 내용을 구체적으로 입력해 주세요.' };
  }
  const ticket = {
    id: makeId('tkt'),
    userId: user?.id || null,
    displayName: user?.displayName || '미로그인 방문자',
    category: ['건의', '버그', '신고'].includes(category) ? category : '건의',
    title: cleanTitle,
    body: cleanBody,
    status: 'open',
    reply: '',
    createdAt: Date.now(),
    repliedAt: 0,
  };
  state.tickets.unshift(ticket);
  if (state.tickets.length > MAX_TICKETS) state.tickets.length = MAX_TICKETS;
  return { ok: true, ticket, message: '접수가 완료되었습니다. 운영진 답변 시 1:1 밀담으로 자동 안내됩니다.' };
}
