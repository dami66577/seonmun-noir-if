/**
 * 선문야사: 흑야 IF — 보물상자 1·2티어 + 위장업소 세탁 통합 엔진 (v3)
 * - 🛂 부두 세관 검문소 서류 심사 (vault_web_mystery_horror / inspectionDesk)
 * - 📻 심야 FM 주파수 도청 튜너 (vault_web_comms_surveillance / radioTuner)
 * - 🍸 심야 밀실 주점 바텐딩 첩보 (vault_web_cyberpunk_noir / fixerAndNeonBar)
 * - 🔐 5×5 세관 금고 암호 격자 해독 (vault_web_cyberpunk_noir / netrunBreach)
 * - 🔪 픽서 의뢰 · 표국 호송 · 의뢰인 이중배신 (vault_web_cyberpunk_noir + wuxia_jianghu)
 * - 💊🍜 위장업소(약국·음식점·심야 다방) 인수·업그레이드·자금 세탁
 * - 🎲 밀실 죄수의 딜레마 심리전 (vault_web_deathgame_social)
 * - 📉 공매도(숏) & 마진콜 · 🏛️ 항만 4대 상회 지분 51% 경영권 (vault_web_exchange_auction)
 */
import crypto from 'node:crypto';
import { SECTS, SECT_MAP, DISTRICTS, DISTRICT_MAP, COMMODITIES, COMMODITY_MAP } from './catalog.js';
import { ensureNoirState, pushKillFeed } from './noirOps.js';
import { ensureNpcs, grantEpithet } from './noirNpcs.js';

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/* ==================== 상수 카탈로그 ==================== */
export const FRONT_BUSINESSES = Object.freeze([
  {
    id: 'pharmacy',
    name: '백약당 뒷골목 약국',
    icon: '💊',
    buyCost: 3500,
    upgradeCost: 6000,
    dailyPassive: 450,
    heatDrop: 30,
    profitRate: 0.18,
    bonusDesc: '세탁 시 주의도 -30% · 수익 +18% · 청심탕 1개 부산물',
  },
  {
    id: 'restaurant',
    name: '제0부두 심야 국수집',
    icon: '🍜',
    buyCost: 5500,
    upgradeCost: 9000,
    dailyPassive: 650,
    heatDrop: 25,
    profitRate: 0.26,
    bonusDesc: '매출 전표 세탁 수익 +26% · 주의도 -25% · 단골 시세 기밀',
  },
  {
    id: 'teahouse',
    name: '낙하가 심야 다방',
    icon: '🍵',
    buyCost: 8500,
    upgradeCost: 14000,
    dailyPassive: 900,
    heatDrop: 35,
    profitRate: 0.32,
    bonusDesc: 'VIP 접대 세탁 수익 +32% · 주의도 -35% · 명성 +35',
  },
]);
export const FRONT_MAP = Object.freeze(Object.fromEntries(FRONT_BUSINESSES.map((b) => [b.id, b])));

export const HARBOR_CORPS = Object.freeze([
  { id: 'hanbing_logi', name: '한빙보세물류', commodityId: 'white_sugar', baseSharePrice: 420, dividendPool: 2200, desc: '제0부두 백당·원당 하역 독점 상회' },
  { id: 'nakha_sec', name: '낙하증권신탁', commodityId: 'secret_ledger', baseSharePrice: 520, dividendPool: 2800, desc: '낙하가 호가판·비밀장부 금융 상회' },
  { id: 'hwahu_conf', name: '화후양과자그룹', commodityId: 'milk_tea_set', baseSharePrice: 460, dividendPool: 2500, desc: '각설탕·특제 밀크티 납품 명가' },
  { id: 'baekyak_pharma', name: '백약제약상사', commodityId: 'black_tea', baseSharePrice: 380, dividendPool: 2000, desc: '기문 홍차·청심탕 약재 유통 상회' },
]);
export const CORP_MAP = Object.freeze(Object.fromEntries(HARBOR_CORPS.map((c) => [c.id, c])));

export const BAR_INGREDIENTS = Object.freeze([
  { id: 'black_tea', name: '기문홍차', emoji: '🍂' },
  { id: 'sugar_syrup', name: '백당시럽', emoji: '🍯' },
  { id: 'ginger', name: '진저비터', emoji: '🫚' },
  { id: 'liquor', name: '용정증류주', emoji: '🥃' },
  { id: 'salt', name: '김장소금', emoji: '🧂' },
]);

const BAR_PATRONS = Object.freeze([
  { id: 'p_customs', name: '김 계장 (세관 야간당직)', mood: '피곤하고 달콤한 술이 당긴다', wants: ['liquor', 'sugar_syrup'], rewardType: 'customs' },
  { id: 'p_broker', name: '서 실장 (낙하가 호가 브로커)', mood: '속이 쓰려서 진저비터와 홍차가 필요하다', wants: ['black_tea', 'ginger'], rewardType: 'market' },
  { id: 'p_informant', name: '안개 속 마담 (현천 정보원)', mood: '독한 증류주에 소금 한 꼬집을 즐긴다', wants: ['liquor', 'salt'], rewardType: 'spy' },
  { id: 'p_captain', name: '강 선장 (밀수선 선장)', mood: '따뜻한 밀크티풍 홍차와 시럽을 찾는다', wants: ['black_tea', 'sugar_syrup'], rewardType: 'silver' },
]);

const BREACH_GLYPHS = ['白', '糖', '黑', '夜', '港', '印', '密', '銀'];

export function ensureVaultV3State(state) {
  const n = ensureNoirState(state);
  if (!n.radioStations || !Array.isArray(n.radioStations) || n.radioStations.length < 4) {
    n.radioStations = generateRadioStations(state);
  }
  if (!n.corpHoldings || typeof n.corpHoldings !== 'object') {
    n.corpHoldings = {};
    for (const c of HARBOR_CORPS) n.corpHoldings[c.id] = {};
  }
  for (const c of HARBOR_CORPS) {
    if (!n.corpHoldings[c.id]) n.corpHoldings[c.id] = {};
  }
  if (!Array.isArray(n.shortPositions)) n.shortPositions = [];
  if (!n.barPatronIndex || typeof n.barPatronIndex !== 'number') n.barPatronIndex = 0;
  if (!n.userDesks || typeof n.userDesks !== 'object') n.userDesks = {};
  if (!n.userBreaches || typeof n.userBreaches !== 'object') n.userBreaches = {};
  if (!n.v3Cooldowns || typeof n.v3Cooldowns !== 'object') n.v3Cooldowns = {};
  return n;
}

export function generateRadioStations(state) {
  const customsDist = DISTRICT_MAP[state.market?.nextCustomsDistrictId || state.market?.customsDistrictId]?.name || '한빙부두';
  const npcs = ensureNpcs(state);
  const spyNpc = npcs.find((x) => x.isSpy && !x.spyExposed && x.status === 'active');
  const forecast = state.market?.nextForecast || {};
  const hotComm = COMMODITIES.find((c) => forecast[c.id]?.delta > 0) || COMMODITIES[1];
  const freqs = [90.4, 94.8, 99.2, 104.6].map((base) => Math.round((base + (randInt(-12, 12) * 0.1)) * 10) / 10);
  return [
    {
      id: 'st_customs',
      freq: freqs[0],
      label: '세관 암호 무전 채널',
      clearText: `[세관 기밀] 다음 불시검문 집중 구역은 「${customsDist}」로 확정됐다. 위조 통행증 점검 강화.`,
      rewardSilver: 160,
      unlockIntel: true,
    },
    {
      id: 'st_market',
      freq: freqs[1],
      label: '낙하가 큰손 비공개 교신',
      clearText: `[시세 첩보] 곧 「${hotComm.name}」 매집 세력이 들어온다. 저점에서 미리 담아둬라.`,
      rewardSilver: 190,
      unlockIntel: true,
    },
    {
      id: 'st_spy',
      freq: freqs[2],
      label: '난수방송 04-흑야 지령',
      clearText: spyNpc
        ? `[밀정 첩보] 「${spyNpc.districtName}」에 잠복 중인 ${spyNpc.role} 쪽 인물에게서 이중접선 신호가 잡혔다!`
        : '[밀정 첩보] 항구 내 주요 밀정들이 몸을 사리고 있다. 심문실을 주시하라.',
      rewardSilver: 210,
      unlockIntel: false,
    },
    {
      id: 'st_smuggle',
      freq: freqs[3],
      label: '제0부두 야간 밀수선 교신',
      clearText: '[항만 비상] 자정 무렵 안개를 타고 백당 화물선이 입항한다. 암흑가 의뢰·세탁 창구 가동 개시!',
      rewardSilver: 150,
      unlockIntel: false,
    },
  ];
}

/* ==================== ① 부두 세관 검문소 서류 심사 (Papers, Please식) ==================== */
const VISITOR_FIRST = ['진', '서', '강', '임', '백', '한', '조', '유', '송', '권'];
const VISITOR_LAST = ['태호', '수련', '무진', '하늘', '도윤', '청아', '철수', '미영', '건우', '소연'];
const VALID_SEALS = ['제0부두 세관 공인', '항만청 정식 인장', '화후 보세창고 인장'];
const FAKE_SEALS = ['제0부두 세관 위조(?)', '잉크 번진 사설 도장', '만료된 구 항만청 인장'];

function generateInspectionVisitor(state) {
  const day = state.season?.day || 1;
  const dist = DISTRICTS[randInt(0, DISTRICTS.length - 1)];
  const sect = SECTS[randInt(0, SECTS.length - 1)];
  const comm = COMMODITIES[randInt(0, COMMODITIES.length - 1)];
  const name = `${VISITOR_FIRST[randInt(0, VISITOR_FIRST.length - 1)]}${VISITOR_LAST[randInt(0, VISITOR_LAST.length - 1)]}`;
  const isIllegal = Math.random() < 0.58;
  let defectType = 'none';
  let defectReason = '서류·관인·화물 중량 모두 정상';
  let seal = VALID_SEALS[randInt(0, VALID_SEALS.length - 1)];
  let expiryDay = day + randInt(1, 5);
  let declaredKg = randInt(10, 40) * 5;
  let actualKg = declaredKg;
  let cargoLabel = comm.name;

  if (isIllegal) {
    const pick = randInt(0, 3);
    if (pick === 0) {
      defectType = 'fake_seal';
      seal = FAKE_SEALS[randInt(0, FAKE_SEALS.length - 1)];
      defectReason = `관인 위조 적발 (${seal})`;
    } else if (pick === 1) {
      defectType = 'expired';
      expiryDay = Math.max(0, day - randInt(1, 3));
      defectReason = `통행증 기한 만료 (유효: ${expiryDay}일차 / 현재: ${day}일차)`;
    } else if (pick === 2) {
      defectType = 'weight_mismatch';
      actualKg = declaredKg + randInt(25, 75);
      defectReason = `신고 중량(${declaredKg}kg) vs 실측(${actualKg}kg) 불일치 — 밀수품 은닉!`;
    } else {
      defectType = 'contraband';
      cargoLabel = '주어 없는 흰 가루(무허가 밀반입)';
      defectReason = '무허가 밀반입 흰 가루(설탕?) 적발!';
    }
  }

  return {
    id: makeId('vis'),
    name,
    sectName: sect.name,
    originPort: dist.shortName || dist.name,
    cargoLabel,
    seal,
    expiryDay,
    currentDay: day,
    declaredKg,
    actualKg,
    bribeOffer: isIllegal ? randInt(200, 360) : 0,
    isIllegal,
    defectType,
    defectReason,
  };
}

export function startCustomsShift(state, user) {
  const n = ensureVaultV3State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 세관 검문소 근무를 설 수 없습니다.' };
  }
  const visitor = generateInspectionVisitor(state);
  n.userDesks[user.id] = visitor;
  return {
    ok: true,
    visitor: publicVisitor(visitor),
    message: `🛂 새 입항객 「${visitor.name}」이(가) 검문대 앞에 섰습니다. 서류를 꼼꼼히 대조하세요!`,
  };
}

function publicVisitor(v) {
  if (!v) return null;
  return {
    id: v.id,
    name: v.name,
    sectName: v.sectName,
    originPort: v.originPort,
    cargoLabel: v.cargoLabel,
    seal: v.seal,
    expiryDay: v.expiryDay,
    currentDay: v.currentDay,
    declaredKg: v.declaredKg,
    actualKg: v.actualKg,
    bribeOffer: v.bribeOffer,
  };
}

export function judgeCustomsVisitor(state, user, { decision }, helpers) {
  const n = ensureVaultV3State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 심사할 수 없습니다.' };
  }
  const v = n.userDesks[user.id];
  if (!v) return { ok: false, error: '먼저 검문대에 새 입항객을 호출해 주세요.' };
  if (user.season.ap < 1) return { ok: false, error: '검문 심사에는 행동력(AP) 1이 필요합니다.' };

  user.season.ap -= 1;
  delete n.userDesks[user.id];

  if (decision === 'bribe') {
    if (v.bribeOffer <= 0) {
      return { ok: false, error: '이 입항객은 정상 서류라 뒷돈을 제안하지 않았습니다.' };
    }
    user.season.silver += v.bribeOffer;
    user.season.heat = clamp((user.season.heat || 0) + 12, 0, 100);
    user.season.fame += 10;
    grantEpithet(user, '부패 세관원');
    return {
      ok: true,
      message: `💵 뒷돈 ${v.bribeOffer.toLocaleString()}냥을 챙기고 「${v.name}」의 밀수 화물을 눈감아 줬습니다! (주의도 +12)`,
    };
  }

  const caughtRight =
    (!v.isIllegal && decision === 'approve') ||
    (v.isIllegal && (decision === 'deny' || decision === 'detain'));

  if (caughtRight) {
    const reward = decision === 'detain' && v.isIllegal ? 290 : 210;
    user.season.silver += reward;
    user.season.fame += 24;
    user.season.heat = Math.max(0, (user.season.heat || 0) - 6);
    let bonus = '';
    if (v.isIllegal && decision === 'detain' && Math.random() < 0.35) {
      user.season.inventory.white_sugar = (user.season.inventory.white_sugar || 0) + 1;
      bonus = ' + 압수 흰 가루(설탕?) 1포대 몰래 챙김!';
    }
    grantEpithet(user, '철벽 검문관');
    return {
      ok: true,
      correct: true,
      message: `✅ 정확한 검문 판정! (${v.defectReason}) 수당 +${reward}냥 · 명성 +24 · 주의도 -6${bonus}`,
    };
  }

  const penalty = Math.min(user.season.silver || 0, 120);
  user.season.silver = Math.max(0, (user.season.silver || 0) - penalty);
  user.season.heat = clamp((user.season.heat || 0) + 8, 0, 100);
  return {
    ok: true,
    correct: false,
    message: `❌ 오심 판정! 실제 사유: [${v.defectReason}] — 문책 과태료 -${penalty}냥`,
  };
}

/* ==================== ② 심야 FM 주파수 도청 튜너 ==================== */
function garbleText(text, snr) {
  if (snr >= 78) return text;
  const noise = '░▒▓#%*?~';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') { out += ' '; continue; }
    const hash = (i * 31 + Math.round(snr * 7)) % 100;
    out += hash < snr ? ch : noise[hash % noise.length];
  }
  return out;
}

export function tuneRadioFrequency(state, user, { freq }) {
  const n = ensureVaultV3State(state);
  const f = Math.round(clamp(Number(freq) || 90.0, 88.0, 108.0) * 10) / 10;
  let best = n.radioStations[0];
  let bestDiff = 999;
  for (const st of n.radioStations) {
    const diff = Math.abs(st.freq - f);
    if (diff < bestDiff) { bestDiff = diff; best = st; }
  }
  const snr = Math.round(clamp(100 - bestDiff * 38, 8, 100));
  const decoded = snr >= 78;
  const signalText = garbleText(best.clearText, snr);

  let rewardNote = '';
  if (decoded) {
    const key = `radio:${user.id}:${best.id}:${state.season.round || 1}`;
    if (!n.v3Cooldowns[key]) {
      if (user.season.ap < 1) {
        return {
          ok: true,
          freq: f,
          snr,
          decoded: false,
          stationLabel: best.label,
          signalText: garbleText(best.clearText, 55),
          message: `📻 신호 포착(${snr}%)! 완전 해독 및 보상 수령에는 AP 1이 필요합니다.`,
        };
      }
      user.season.ap -= 1;
      n.v3Cooldowns[key] = Date.now();
      user.season.silver += best.rewardSilver;
      user.season.fame += 22;
      if (best.unlockIntel) user.season.intelUnlockedRound = state.market.round;
      grantEpithet(user, '심야 도청자');
      rewardNote = ` (해독 포상 +${best.rewardSilver}냥 · 명성 +22${best.unlockIntel ? ' · 시세 기밀 해금!' : ''})`;
    }
  }

  return {
    ok: true,
    freq: f,
    snr,
    decoded,
    stationLabel: decoded ? best.label : (snr >= 40 ? '미확인 암호 전파 감지 중…' : '잡음(백색 소음)'),
    signalText,
    message: decoded
      ? `📻 [${f.toFixed(1)} MHz] 「${best.label}」 완전 해독!${rewardNote}`
      : `📻 [${f.toFixed(1)} MHz] 신호 감도 ${snr}% — 다이얼을 조금씩 돌려 78% 이상 맞추세요!`,
  };
}

/* ==================== ③ 심야 밀실 주점 · 바텐딩 첩보 ==================== */
export function serveBarDrink(state, user, { ingredients }) {
  const n = ensureVaultV3State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 바텐딩을 할 수 없습니다.' };
  }
  const picks = Array.isArray(ingredients) ? ingredients.filter(Boolean).slice(0, 3) : [];
  if (picks.length < 2) return { ok: false, error: '재료를 2~3가지 조합해 잔을 만들어 주세요.' };
  if (user.season.ap < 1) return { ok: false, error: '바텐딩 접대에는 행동력(AP) 1이 필요합니다.' };

  const patron = BAR_PATRONS[n.barPatronIndex % BAR_PATRONS.length];
  user.season.ap -= 1;
  n.barPatronIndex = (n.barPatronIndex + 1) % BAR_PATRONS.length;

  const matched = patron.wants.filter((w) => picks.includes(w)).length;
  const perfect = matched >= 2;
  const tip = perfect ? randInt(260, 390) : matched === 1 ? randInt(130, 190) : 70;
  user.season.silver += tip;
  user.season.fame += perfect ? 28 : 12;

  let secretMsg = '';
  if (perfect) {
    grantEpithet(user, '심야 바텐더');
    if (patron.rewardType === 'customs') {
      const nextDist = DISTRICT_MAP[state.market?.nextCustomsDistrictId || state.market?.customsDistrictId]?.name || '한빙부두';
      secretMsg = ` 취한 김 계장이 속삭였다: "다음 불시검문은 「${nextDist}」야. 조심해…" (시세 기밀 해금!)`;
      user.season.intelUnlockedRound = state.market.round;
    } else if (patron.rewardType === 'market') {
      user.season.intelUnlockedRound = state.market.round;
      secretMsg = ' 브로커가 다음 호가판 시세 예측 메모를 건네고 사라졌다! (주식판 기밀 전보 해금!)';
    } else if (patron.rewardType === 'spy') {
      const spy = ensureNpcs(state).find((x) => x.isSpy && !x.spyExposed && x.status === 'active');
      secretMsg = spy
        ? ` 마담의 귓속말: "「${spy.districtName}」의 ${spy.role} ${spy.name[0]}○○… 이중첩자 냄새가 진동해."`
        : ' 마담이 은밀한 팁을 더 얹어줬다 (+100냥)!';
      if (!spy) user.season.silver += 100;
    } else {
      user.season.inventory.black_tea = (user.season.inventory.black_tea || 0) + 1;
      secretMsg = ' 강 선장이 흡족해하며 밀수 기문 홍차 1상자를 선반에 놓고 갔다!';
    }
  }

  return {
    ok: true,
    perfect,
    message: `🍸 「${patron.name}」에게 특제 잔 서빙 (${perfect ? '취향 완벽 저격!' : '무난한 반응'}) · 팁 +${tip}냥${secretMsg}`,
  };
}

/* ==================== ④ 5×5 세관 금고 암호 격자 해독 (netrunBreach) ==================== */
export function startVaultBreach(state, user) {
  const n = ensureVaultV3State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 금고 암호 해독을 할 수 없습니다.' };
  }
  if (user.season.ap < 2) return { ok: false, error: '세관 금고 침투에는 행동력(AP) 2가 필요합니다.' };
  user.season.ap -= 2;

  const grid = Array.from({ length: 5 }, () =>
    Array.from({ length: 5 }, () => BREACH_GLYPHS[randInt(0, BREACH_GLYPHS.length - 1)])
  );
  // 보장된 해답 경로 3칸 생성 (0행 c0 -> r1행 c0 -> r1행 c2)
  const c0 = randInt(0, 4);
  const r1 = randInt(1, 4);
  const c2 = (c0 + randInt(1, 4)) % 5;
  const targetSeq = [grid[0][c0], grid[r1][c0], grid[r1][c2]];

  const breach = {
    id: makeId('brc'),
    grid,
    targetSeq,
    buffer: [],
    maxBuffer: 5,
    used: [], // "r,c"
    axis: 'row', // 'row' -> 'col' 교대 선택!
    activeIndex: 0, // 현재 선택 가능한 행 또는 열
    solved: false,
    failed: false,
  };
  n.userBreaches[user.id] = breach;
  return {
    ok: true,
    breach,
    message: `🔐 세관 금고 5×5 암호 격자 접속! 목표 암호 [${targetSeq.join(' → ')}]를 가로·세로 번갈아 선택해 5수 안에 완성하세요!`,
  };
}

export function pickVaultBreachCell(state, user, { row, col }, helpers) {
  const n = ensureVaultV3State(state);
  const b = n.userBreaches[user.id];
  if (!b || b.solved || b.failed) {
    return { ok: false, error: '진행 중인 금고 암호 해독이 없습니다. 새로 접속해 주세요.' };
  }
  const r = Number(row);
  const c = Number(col);
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || r > 4 || c < 0 || c > 4) {
    return { ok: false, error: '올바른 격자 칸을 선택해 주세요.' };
  }
  const key = `${r},${c}`;
  if (b.used.includes(key)) return { ok: false, error: '이미 사용한 암호 칸입니다.' };
  if (b.axis === 'row' && r !== b.activeIndex) return { ok: false, error: `현재는 ${b.activeIndex + 1}번째 가로줄에서만 선택할 수 있습니다.` };
  if (b.axis === 'col' && c !== b.activeIndex) return { ok: false, error: `현재는 ${b.activeIndex + 1}번째 세로줄에서만 선택할 수 있습니다.` };

  b.used.push(key);
  b.buffer.push(b.grid[r][c]);
  if (b.axis === 'row') {
    b.axis = 'col';
    b.activeIndex = c;
  } else {
    b.axis = 'row';
    b.activeIndex = r;
  }

  // 목표 시퀀스 부분 배열 매칭 검사
  const bufStr = b.buffer.join('');
  const tgtStr = b.targetSeq.join('');
  if (bufStr.includes(tgtStr)) {
    b.solved = true;
    delete n.userBreaches[user.id];
    const loot = randInt(520, 780);
    user.season.silver += loot;
    user.season.fame += 42;
    user.season.gear.forged_pass = (user.season.gear.forged_pass || 0) + 1;
    user.season.heat = clamp((user.season.heat || 0) + 10, 0, 100);
    grantEpithet(user, '세관 금고털이');
    const msg = `🔐 [세관 금고 돌파!] ${user.displayName}, 5×5 암호 격자 해독 성공! (+${loot.toLocaleString()}냥 + 위조 통행증 1장)`;
    pushKillFeed(state, { kind: 'contract', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    return { ok: true, solved: true, message: `🔓 금고 해독 성공! 은화 +${loot.toLocaleString()}냥 + 위조 통행증 1장 + 명성 +42!` };
  }

  if (b.buffer.length >= b.maxBuffer) {
    b.failed = true;
    delete n.userBreaches[user.id];
    user.season.heat = clamp((user.season.heat || 0) + 12, 0, 100);
    return { ok: true, failed: true, message: '🚨 역추적 경보 발동! 5수 안에 암호를 완성하지 못해 철수했습니다 (주의도 +12).' };
  }

  return { ok: true, breach: b, message: `암호 입력 [${b.grid[r][c]}] (${b.buffer.length}/${b.maxBuffer})` };
}

/* ==================== ⑤ 픽서 의뢰 · 표국 호송 · 의뢰인 이중배신 ==================== */
const FIXER_JOBS = Object.freeze({
  convoy: { title: '표국 심야 백당 화물 호송', baseSilver: 420, fame: 38, heat: 8, risk: 0.16 },
  fixer_heist: { title: '픽서 의뢰 — 세관 비자금 장부 탈취', baseSilver: 520, fame: 45, heat: 14, risk: 0.22 },
  smuggle_run: { title: '안개 밀수선 야간 하역 호위', baseSilver: 460, fame: 40, heat: 12, risk: 0.18 },
});

export function runFixerOrConvoy(state, user, { jobType, doubleCross }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 픽서 의뢰·표국 호송을 수행할 수 없습니다.' };
  }
  const job = FIXER_JOBS[jobType] || FIXER_JOBS.convoy;
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };
  user.season.ap -= 2;

  const isBetray = Boolean(doubleCross);
  if (isBetray) {
    const payout = Math.round(job.baseSilver * 1.95);
    user.season.silver += payout;
    user.season.fame += 20;
    user.season.heat = clamp((user.season.heat || 0) + job.heat + 14, 0, 100);
    grantEpithet(user, '이중배신자');
    const msg = `🔪 [의뢰인 이중배신!] ${user.displayName}, 「${job.title}」 도중 의뢰인을 적 진영에 팔아넘기고 ${payout.toLocaleString()}냥 독식!`;
    pushKillFeed(state, { kind: 'extort', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    return {
      ok: true,
      doubleCross: true,
      message: `🔪 의뢰인을 적 진영에 팔아넘겼습니다! 검은돈 +${payout.toLocaleString()}냥 독식 (주의도 +${job.heat + 14} · 별호 [이중배신자])`,
    };
  }

  if (Math.random() < job.risk) {
    const partial = Math.round(job.baseSilver * 0.4);
    user.season.silver += partial;
    user.season.heat = clamp((user.season.heat || 0) + job.heat, 0, 100);
    return {
      ok: true,
      message: `⚠️ 「${job.title}」 중 습격을 받아 화물 일부를 잃었으나 끝까지 방어했습니다 (+${partial}냥 · 주의도 +${job.heat}).`,
    };
  }

  const reward = job.baseSilver + randInt(30, 120);
  user.season.silver += reward;
  user.season.fame += job.fame;
  user.season.heat = clamp((user.season.heat || 0) + job.heat, 0, 100);
  grantEpithet(user, '철혈 표사');
  return {
    ok: true,
    message: `🤝 「${job.title}」 정직하게 완수! 보수 +${reward.toLocaleString()}냥 · 명성 +${job.fame}`,
  };
}

/* ==================== ⑥ 위장 업소(약국·음식점·심야 다방) 자금 세탁 ==================== */
export function buyOrUpgradeFront(state, user, { frontId }) {
  const meta = FRONT_MAP[frontId];
  if (!meta) return { ok: false, error: '존재하지 않는 위장 업소입니다.' };
  if (!user.season.fronts || typeof user.season.fronts !== 'object') user.season.fronts = {};
  const curLv = user.season.fronts[frontId] || 0;
  if (curLv >= 3) return { ok: false, error: `${meta.name}은(는) 이미 최고 등급(Lv.3)입니다.` };

  const cost = curLv === 0 ? meta.buyCost : meta.upgradeCost * curLv;
  if (user.season.silver < cost) {
    return { ok: false, error: `${curLv === 0 ? '인수' : '확장'} 자금 ${cost.toLocaleString()}냥이 부족합니다.` };
  }
  user.season.silver -= cost;
  user.season.fronts[frontId] = curLv + 1;
  user.season.fame += 25;
  if (frontId === 'pharmacy') grantEpithet(user, '뒷골목 약국장');
  if (frontId === 'restaurant') grantEpithet(user, '국수집 흑막');
  if (frontId === 'teahouse') grantEpithet(user, '낙하가 다방 주인');

  return {
    ok: true,
    level: curLv + 1,
    message: `${meta.icon} 「${meta.name}」 Lv.${curLv + 1} ${curLv === 0 ? '인수' : '확장'} 완료! (매일 자정 패시브 수익 +${(curLv + 1) * meta.dailyPassive}냥)`,
  };
}

export function launderViaFront(state, user, { frontId, amount }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 위장 업소 자금 세탁을 할 수 없습니다.' };
  }
  const meta = FRONT_MAP[frontId];
  if (!meta) return { ok: false, error: '위장 업소를 선택해 주세요.' };
  const lv = user.season.fronts?.[frontId] || 0;
  if (lv < 1) return { ok: false, error: `먼저 ${meta.name}을(를) 인수해야 세탁 창구로 쓸 수 있습니다.` };
  if (user.season.ap < 1) return { ok: false, error: '자금 세탁에는 행동력(AP) 1이 필요합니다.' };

  const amt = Math.floor(Number(amount) || 1000);
  if (!Number.isFinite(amt) || amt < 500 || amt > 15000) {
    return { ok: false, error: '세탁 원금은 500~15,000냥 사이로 입력해 주세요.' };
  }
  if (user.season.silver < amt) {
    return { ok: false, error: `세탁할 자금 ${amt.toLocaleString()}냥이 부족합니다.` };
  }

  user.season.ap -= 1;

  // 세관 주의도 65 이상이면 22% 확률로 세무/위생 불시 감사!
  if ((user.season.heat || 0) >= 65 && Math.random() < 0.22) {
    if ((user.season.gear.forged_pass || 0) > 0) {
      user.season.gear.forged_pass -= 1;
    } else {
      const fine = Math.round(amt * 0.25);
      user.season.silver = Math.max(0, user.season.silver - fine);
      return {
        ok: true,
        audited: true,
        message: `🚨 ${meta.icon} ${meta.name}에 세관 불시 세무감사가 들이닥쳤습니다! 무마비 -${fine.toLocaleString()}냥 (위조 통행증이 있으면 자동 방어)`,
      };
    }
  }

  const rate = meta.profitRate + (lv - 1) * 0.05;
  const profit = Math.round(amt * rate);
  const heatDrop = meta.heatDrop + (lv - 1) * 5;
  user.season.silver += profit;
  user.season.heat = Math.max(0, (user.season.heat || 0) - heatDrop);
  user.season.fame += frontId === 'teahouse' ? 25 : 14;

  let bonusNote = '';
  if (frontId === 'pharmacy') {
    user.season.gear.baekyak_tonic = (user.season.gear.baekyak_tonic || 0) + 1;
    bonusNote = ' + 청심탕 1개 조제!';
  } else if (frontId === 'restaurant') {
    user.season.intelUnlockedRound = state.market.round;
    bonusNote = ' + 단골 손님 시세 기밀 입수!';
  }

  return {
    ok: true,
    profit,
    message: `${meta.icon} ${meta.name}(Lv.${lv}) 자금 세탁 성공! 순수익 +${profit.toLocaleString()}냥 · 주의도 -${heatDrop}%${bonusNote}`,
  };
}

/** 매일 자정 정산 시 보유 위장업소 패시브 수익 지급 */
export function payDailyFrontIncome(user) {
  const fronts = user.season?.fronts || {};
  let total = 0;
  for (const [fid, lv] of Object.entries(fronts)) {
    const meta = FRONT_MAP[fid];
    if (meta && lv > 0) total += meta.dailyPassive * lv;
  }
  if (total > 0) user.season.silver += total;
  return total;
}

/* ==================== ⑦ 밀실 죄수의 딜레마 심리전 ==================== */
export function playPrisonersDilemma(state, user, { stake, choice }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 밀실 심리전에 참여할 수 없습니다.' };
  }
  const bet = Math.floor(Number(stake) || 300);
  if (!Number.isFinite(bet) || bet < 100 || bet > 5000) {
    return { ok: false, error: '판돈은 100~5,000냥 사이로 설정해 주세요.' };
  }
  if (user.season.silver < bet) return { ok: false, error: `판돈 ${bet.toLocaleString()}냥이 부족합니다.` };
  if (user.season.ap < 1) return { ok: false, error: '심리전 참여에는 AP 1이 필요합니다.' };

  user.season.ap -= 1;
  const myChoice = choice === 'betray' ? 'betray' : 'cooperate';
  const npcs = ensureNpcs(state);
  const rival = npcs[randInt(0, npcs.length - 1)];
  const rivalBetrayChance = rival.side === 'heuk' ? 0.52 : 0.38;
  const rivalChoice = Math.random() < rivalBetrayChance ? 'betray' : 'cooperate';

  if (myChoice === 'cooperate' && rivalChoice === 'cooperate') {
    const gain = Math.round(bet * 0.35);
    user.season.silver += gain;
    user.season.fame += 16;
    return { ok: true, outcome: 'cc', message: `🤝 [죄수의 딜레마] ${rival.name}과 상호 협력 성공! (+${gain.toLocaleString()}냥 · 명성 +16)` };
  }
  if (myChoice === 'betray' && rivalChoice === 'cooperate') {
    const gain = Math.round(bet * 1.1);
    user.season.silver += gain;
    user.season.heat = clamp((user.season.heat || 0) + 10, 0, 100);
    user.season.fame += 22;
    return { ok: true, outcome: 'bc', message: `🔪 [죄수의 딜레마] 순진한 ${rival.name}의 뒤통수를 쳐서 판돈 독식! (+${gain.toLocaleString()}냥 · 주의도 +10)` };
  }
  if (myChoice === 'cooperate' && rivalChoice === 'betray') {
    user.season.silver = Math.max(0, user.season.silver - bet);
    return { ok: true, outcome: 'cb', message: `💀 [죄수의 딜레마] ${rival.name}에게 배신당해 판돈 ${bet.toLocaleString()}냥을 몽땅 털렸습니다!` };
  }
  const loss = Math.round(bet * 0.45);
  user.season.silver = Math.max(0, user.season.silver - loss);
  user.season.heat = clamp((user.season.heat || 0) + 10, 0, 100);
  return { ok: true, outcome: 'bb', message: `💥 [죄수의 딜레마] ${rival.name}과 쌍방 배신! 밀실 난투로 -${loss.toLocaleString()}냥 몰수 (주의도 +10)` };
}

/* ==================== ⑧ 공매도(숏) & 마진콜 · 상회 지분 51% 경영권 ==================== */
export function openShortPosition(state, user, { commodityId, qty }) {
  const n = ensureVaultV3State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '수감 또는 입원 중에는 공매도를 걸 수 없습니다.' };
  }
  const item = COMMODITY_MAP[commodityId];
  if (!item) return { ok: false, error: '공매도할 품목을 선택해 주세요.' };
  const amount = Math.floor(Number(qty));
  if (!Number.isFinite(amount) || amount < 1 || amount > 20) {
    return { ok: false, error: '공매도 수량은 1~20개 사이로 입력해 주세요.' };
  }
  const myShorts = n.shortPositions.filter((p) => p.userId === user.id);
  if (myShorts.length >= 3) return { ok: false, error: '공매도 포지션은 동시에 최대 3건까지 보유할 수 있습니다.' };

  const entryPrice = state.market.prices[commodityId] || item.basePrice;
  const margin = Math.round(entryPrice * amount * 0.5);
  if (user.season.silver < margin) {
    return { ok: false, error: `공매도 증거금(50%) ${margin.toLocaleString()}냥이 부족합니다.` };
  }
  user.season.silver -= margin;
  const pos = {
    id: makeId('sht'),
    userId: user.id,
    displayName: user.displayName,
    commodityId,
    itemName: item.name,
    qty: amount,
    entryPrice,
    margin,
    createdAt: now,
  };
  n.shortPositions.unshift(pos);
  return {
    ok: true,
    position: pos,
    message: `📉 ${item.name} ${amount}개 공매도(숏) 진입! (진입가 ${entryPrice}냥 · 증거금 ${margin.toLocaleString()}냥 예치 · 35% 폭등 시 마진콜!)`,
  };
}

export function closeShortPosition(state, user, { positionId }) {
  const n = ensureVaultV3State(state);
  const idx = n.shortPositions.findIndex((p) => p.id === positionId && p.userId === user.id);
  if (idx === -1) return { ok: false, error: '해당 공매도 포지션을 찾을 수 없습니다.' };
  const pos = n.shortPositions[idx];
  const curPrice = state.market.prices[pos.commodityId] || pos.entryPrice;
  const pnl = (pos.entryPrice - curPrice) * pos.qty;
  const payout = Math.max(0, pos.margin + pnl);
  user.season.silver += payout;
  if (pnl > 0) {
    user.season.seasonProfit = (user.season.seasonProfit || 0) + pnl;
    user.season.fame += Math.min(35, Math.max(5, Math.floor(pnl / 60)));
    grantEpithet(user, '공매도 사신');
  }
  n.shortPositions.splice(idx, 1);
  return {
    ok: true,
    pnl,
    message: `📉 ${pos.itemName} 공매도 청산 완료! (진입 ${pos.entryPrice}→청산 ${curPrice}냥 · 손익 ${pnl >= 0 ? `+${pnl.toLocaleString()}` : pnl.toLocaleString()}냥 · 반환 ${payout.toLocaleString()}냥)`,
  };
}

/** 시세 틱마다 35%+ 폭등한 공매도 포지션 강제 청산(마진콜) */
export function checkShortMarginCalls(state, helpers) {
  const n = ensureVaultV3State(state);
  const surviving = [];
  for (const pos of n.shortPositions) {
    const curPrice = state.market.prices[pos.commodityId] || pos.entryPrice;
    if (curPrice >= Math.round(pos.entryPrice * 1.35)) {
      const u = state.users[pos.userId];
      const msg = `💥 [마진콜 강제청산!] ${pos.displayName}, ${pos.itemName} 공매도 폭등(${pos.entryPrice}→${curPrice}냥)으로 증거금 ${pos.margin.toLocaleString()}냥 전액 청산!`;
      pushKillFeed(state, { kind: 'market', text: msg });
      helpers?.addSystemChat?.(state, 'all', msg);
      if (u && !u.banned) {
        helpers?.pushDm?.(state, u.id, {
          fromId: 'system',
          fromName: '낙하증권 청산부',
          fromSect: 'jaha',
          toName: u.displayName,
          text: msg,
        });
      }
    } else {
      surviving.push(pos);
    }
  }
  n.shortPositions = surviving;
}

export function getCorpSharePrice(state, corpId) {
  const corp = CORP_MAP[corpId];
  if (!corp) return 100;
  const item = COMMODITY_MAP[corp.commodityId];
  const curP = state.market?.prices?.[corp.commodityId] || item?.basePrice || 200;
  const baseP = item?.basePrice || 200;
  return clamp(Math.round(corp.baseSharePrice * (curP / baseP)), 180, 1800);
}

export function tradeCorpShare(state, user, { corpId, action, shares }, helpers) {
  const n = ensureVaultV3State(state);
  const corp = CORP_MAP[corpId];
  if (!corp) return { ok: false, error: '알 수 없는 항만 상회입니다.' };
  const qty = Math.floor(Number(shares));
  if (!Number.isFinite(qty) || qty < 1 || qty > 30) {
    return { ok: false, error: '지분 거래 수량은 1~30주 사이로 입력해 주세요.' };
  }
  const holdings = n.corpHoldings[corpId];
  const price = getCorpSharePrice(state, corpId);
  const myShares = holdings[user.id] || 0;
  const totalIssued = Object.values(holdings).reduce((a, b) => a + b, 0);

  if (action === 'buy') {
    if (totalIssued + qty > 100) {
      return { ok: false, error: `${corp.name} 잔여 유통 지분이 ${Math.max(0, 100 - totalIssued)}주뿐입니다.` };
    }
    const cost = price * qty;
    if (user.season.silver < cost) return { ok: false, error: `지분 매입금 ${cost.toLocaleString()}냥이 부족합니다.` };
    user.season.silver -= cost;
    holdings[user.id] = myShares + qty;
    const after = holdings[user.id];
    let crownNote = '';
    if (myShares < 51 && after >= 51) {
      grantEpithet(user, `${corp.name} 대주주`);
      crownNote = ` 👑 51% 경영권 장악! 매일 독점 배당 수령!`;
      const msg = `🏛️ [경영권 장악!] ${user.displayName}, 「${corp.name}」 지분 ${after}% 확보로 경영권 탈취!`;
      pushKillFeed(state, { kind: 'market', text: msg });
      helpers?.addSystemChat?.(state, 'all', msg, user.season.sectId);
    }
    return { ok: true, message: `🏛️ ${corp.name} 지분 ${qty}주 매입 (${cost.toLocaleString()}냥 · 내 지분 ${after}%)${crownNote}` };
  }

  if (action === 'sell') {
    if (myShares < qty) return { ok: false, error: `보유한 ${corp.name} 지분이 부족합니다 (보유 ${myShares}주).` };
    const revenue = Math.round(price * qty * 0.96);
    holdings[user.id] = myShares - qty;
    if (holdings[user.id] <= 0) delete holdings[user.id];
    user.season.silver += revenue;
    return { ok: true, message: `🏛️ ${corp.name} 지분 ${qty}주 매각 완료 (+${revenue.toLocaleString()}냥 · 잔여 ${myShares - qty}%)` };
  }
  return { ok: false, error: '올바른 지분 거래 유형이 아닙니다.' };
}

/** 매일 자정 정산 시 상회 지분 배당 (51% 경영권자는 1.5배 독점 배당) */
export function payDailyCorpDividends(state) {
  const n = ensureVaultV3State(state);
  for (const corp of HARBOR_CORPS) {
    const holdings = n.corpHoldings[corp.id] || {};
    for (const [uid, shares] of Object.entries(holdings)) {
      const u = state.users[uid];
      if (!u || u.banned || shares <= 0) continue;
      const mult = shares >= 51 ? 1.5 : 1.0;
      const div = Math.max(10, Math.round((corp.dividendPool * (shares / 100)) * mult));
      u.season.silver += div;
    }
  }
}

/** 공개 스냅샷용 V3 데이터 (검문소 결함·라디오 정답 주파수 비공개!) */
export function buildPublicVaultV3Snapshot(state) {
  const n = ensureVaultV3State(state);
  const patron = BAR_PATRONS[n.barPatronIndex % BAR_PATRONS.length];
  const corps = HARBOR_CORPS.map((c) => {
    const holdings = n.corpHoldings[c.id] || {};
    const totalIssued = Object.values(holdings).reduce((a, b) => a + b, 0);
    let controllerName = '';
    for (const [uid, sh] of Object.entries(holdings)) {
      if (sh >= 51 && state.users[uid]) controllerName = state.users[uid].displayName;
    }
    return {
      id: c.id,
      name: c.name,
      desc: c.desc,
      commodityId: c.commodityId,
      sharePrice: getCorpSharePrice(state, c.id),
      remainingShares: Math.max(0, 100 - totalIssued),
      dividendPool: c.dividendPool,
      controllerName,
    };
  });
  return {
    barPatron: { name: patron.name, mood: patron.mood },
    barIngredients: BAR_INGREDIENTS,
    frontBusinesses: FRONT_BUSINESSES,
    corps,
  };
}

/** 개인 스냅샷용 V3 데이터 */
export function buildPersonalVaultV3Snapshot(state, user) {
  const n = ensureVaultV3State(state);
  const myShorts = n.shortPositions
    .filter((p) => p.userId === user.id)
    .map((p) => {
      const curPrice = state.market?.prices?.[p.commodityId] || p.entryPrice;
      return {
        ...p,
        curPrice,
        unrealizedPnl: (p.entryPrice - curPrice) * p.qty,
      };
    });
  const myCorpShares = {};
  for (const c of HARBOR_CORPS) {
    myCorpShares[c.id] = n.corpHoldings[c.id]?.[user.id] || 0;
  }
  return {
    fronts: user.season.fronts || {},
    epithets: user.season.epithets || [],
    activeEpithet: user.season.activeEpithet || '',
    myDeskVisitor: publicVisitor(n.userDesks[user.id] || null),
    myBreach: n.userBreaches[user.id] || null,
    myShorts,
    myCorpShares,
  };
}
