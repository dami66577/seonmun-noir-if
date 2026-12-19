/**
 * 선문야사: 흑야 IF — 6대 마피아·느와르 암투 엔진
 * ① 무간도 이중첩자(밀정) & 내부 감찰 투표
 * ② 진영 보스 추대 · 집결령 · 쿠데타 연판장
 * ③ 현상수배 전단 & 뒷골목 해결사 청부
 * ④ 관우상 앞 의형제(피의 맹세) & 배신(등에 칼 꽂기)
 * ⑤ 낙하가 심야 블라인드 비밀 경매장
 * ⑥ 익명 공중전화 & 유명골목 전당포
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import {
  SECT_MAP,
  DISTRICT_MAP,
  COMMODITY_MAP,
  DUEL_TACTICS,
  DUEL_MOVES,
  SECT_DUEL_SIGS,
  getRankForFame,
} from './catalog.js';

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function cleanText(raw, maxLen = 200) {
  return String(raw ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

const AUCTION_LOT_POOL = Object.freeze([
  {
    lotType: 'customs_immunity',
    title: '세관장 친필 통행 면죄부 (24시간 불시검문 0%)',
    desc: '낙찰 즉시 24시간 동안 어떤 부두·거래에서도 불시검문에 걸리지 않으며 위조 통행증 2장을 추가 지급합니다.',
    minBid: 500,
  },
  {
    lotType: 'sugar_shipment',
    title: '제0부두 흰 가루(설탕?) 10포대 화물선 통째 인수권',
    desc: '시세보다 훨씬 저렴하게 주어 없는 흰 가루(설탕?) 10포대를 창고로 직송받습니다.',
    minBid: 900,
  },
  {
    lotType: 'milktea_crate',
    title: '화후 양과자점 특제 밀크티 5상자 VIP 납품권',
    desc: '단속률 극소 초고가 명품 [화후 특제 밀크티 상자] 5개를 즉시 확보합니다.',
    minBid: 1100,
  },
  {
    lotType: 'spy_dossier',
    title: '현천정보국 밀봉 봉투 — 내부 밀정 첩보 + 비밀장부 3권',
    desc: '현재 암약 중인 이중첩자(밀정) 1명의 초성/소속 단서를 1:1 밀담으로 수신하고 비밀장부 3권을 획득합니다.',
    minBid: 650,
  },
]);

export function createInitialNoirState() {
  const firstLot = AUCTION_LOT_POOL[0];
  return {
    bosses: { baek: null, heuk: null },
    rallyDistrict: { baek: 'hanbing', heuk: 'hanbing' },
    coups: { baek: null, heuk: null }, // { initiatorId, targetBossId, supporters: [], createdAt }
    spyAccusations: { baek: {}, heuk: {} }, // targetUserId -> [accuserIds]
    bounties: [], // { id, targetUserId, targetName, targetSect, amount, reason, posters: [], createdAt }
    oathRequests: [], // { id, fromId, fromName, toId, toName, createdAt }
    pawnLoans: [], // { id, userId, commodityId, itemName, qty, principal, repayAmount, dueRound, createdAt }
    turfWar: null, // { id, districtId, districtName, startedByName, startedSide, startedAt, endsAt, baekKills, heukKills, participants: { baek: [], heuk: [] } }
    purgeTrials: { baek: null, heuk: null }, // { id, side, targetUserId, targetName, targetSect, initiatorId, initiatorName, reason, startedAt, endsAt, yesVotes: [], noVotes: [] }
    killFeed: [], // 최근 8건 실시간 느와르 사건 속보
    auction: {
      id: makeId('auc'),
      round: 1,
      ...firstLot,
      bids: {}, // userId -> { amount, displayName, at } (타인에게 금액 비공개!)
      createdAt: Date.now(),
    },
  };
}

export function ensureNoirState(state) {
  if (!state.noir || typeof state.noir !== 'object') {
    state.noir = createInitialNoirState();
  }
  const n = state.noir;
  if (!n.bosses) n.bosses = { baek: null, heuk: null };
  if (!n.rallyDistrict) n.rallyDistrict = { baek: 'hanbing', heuk: 'hanbing' };
  if (!n.coups) n.coups = { baek: null, heuk: null };
  if (!n.spyAccusations) n.spyAccusations = { baek: {}, heuk: {} };
  if (!Array.isArray(n.bounties)) n.bounties = [];
  if (!Array.isArray(n.oathRequests)) n.oathRequests = [];
  if (!Array.isArray(n.pawnLoans)) n.pawnLoans = [];
  if (n.turfWar === undefined) n.turfWar = null;
  if (!n.purgeTrials) n.purgeTrials = { baek: null, heuk: null };
  if (!Array.isArray(n.killFeed)) n.killFeed = [];
  if (!n.auction) n.auction = createInitialNoirState().auction;
  return n;
}

export function pushKillFeed(state, { kind = 'blood', text }) {
  const n = ensureNoirState(state);
  const clean = cleanText(text, 140);
  if (!clean) return;
  n.killFeed.unshift({ id: makeId('kf'), kind, text: clean, at: Date.now() });
  if (n.killFeed.length > 8) n.killFeed.length = 8;
}

export function resetNoirForNewSeason(state) {
  state.noir = createInitialNoirState();
  for (const u of Object.values(state.users || {})) {
    if (!u.season) continue;
    u.season.isSpy = false;
    u.season.spyForSide = null;
    u.season.spySuspicion = 0;
    u.season.bloodBrotherId = null;
    u.season.betrayerMark = false;
    u.season.customsImmunityUntil = 0;
  }
}

/* ==================== ① 무간도: 이중첩자(밀정) & 내부 감찰 ==================== */
export function enlistAsSpy(state, user) {
  const sect = SECT_MAP[user.season.sectId];
  if (!sect || sect.side === 'neutral') {
    return { ok: false, error: '백도 연합 또는 흑도 연합 소속만 상대 진영 밀정(이중첩자)으로 활동할 수 있습니다.' };
  }
  if (user.season.isSpy) {
    return { ok: false, error: '이미 이중첩자(밀정)로 암약 중입니다.' };
  }
  if (state.noir.bosses[sect.side] === user.id) {
    return { ok: false, error: '진영 보스는 이중첩자로 지원할 수 없습니다.' };
  }
  const enemySide = sect.side === 'baek' ? 'heuk' : 'baek';
  const currentSpies = Object.values(state.users).filter((u) => !u.banned && u.season?.isSpy && SECT_MAP[u.season.sectId]?.side === sect.side).length;
  if (currentSpies >= 3) {
    return { ok: false, error: '이미 진영 내부 밀정 정원이 가득 찼습니다.' };
  }
  user.season.isSpy = true;
  user.season.spyForSide = enemySide;
  user.season.spySuspicion = 0;
  return {
    ok: true,
    message: `비밀 서약 완료. 당신은 이제 ${enemySide === 'baek' ? '백도 연합' : '흑도 연합'}에 충성하는 이중첩자(밀정)입니다. 들키지 마십시오.`,
  };
}

export function performSpySabotage(state, user, { districtId }, helpers) {
  if (!user.season.isSpy) return { ok: false, error: '이중첩자(밀정)만 비밀 공작을 실행할 수 있습니다.' };
  if (user.season.detainedUntil > Date.now()) return { ok: false, error: '유치장 수감 중에는 공작을 할 수 없습니다.' };
  if (user.season.ap < 2) return { ok: false, error: '비밀 공작에는 AP 2가 필요합니다.' };
  const dist = state.districts[districtId];
  const meta = DISTRICT_MAP[districtId];
  if (!dist || !meta || meta.isSanctuary) return { ok: false, error: '공작할 수 없는 구역입니다.' };

  user.season.ap -= 2;
  const enemy = user.season.spyForSide;
  if (enemy === 'baek') {
    dist.baekScore = Math.min(100, dist.baekScore + 14);
    dist.heukScore = Math.max(0, dist.heukScore - 10);
    state.season.baekPoints += 14;
  } else {
    dist.heukScore = Math.min(100, dist.heukScore + 14);
    dist.baekScore = Math.max(0, dist.baekScore - 10);
    state.season.heukPoints += 14;
  }
  if (dist.baekScore - dist.heukScore >= 12) dist.owner = 'baek';
  else if (dist.heukScore - dist.baekScore >= 12) dist.owner = 'heuk';
  else dist.owner = 'contested';

  user.season.silver += 260;
  user.season.fame += 18;
  user.season.spySuspicion = Math.min(100, (user.season.spySuspicion || 0) + 25);

  helpers.addSystemChat(
    state,
    SECT_MAP[user.season.sectId]?.side || 'all',
    `[내부 감찰 경보] 누군가 ${meta.shortName}의 기밀 장부를 적 진영에 빼돌린 흔적이 발견되었습니다…!`
  );
  return {
    ok: true,
    message: `비밀 공작 성공! ${meta.shortName} 영향력을 ${enemy === 'baek' ? '백도' : '흑도'}로 넘기고 공작비 260냥을 챙겼습니다. (의심도 ${user.season.spySuspicion}%)`,
  };
}

export function accuseSpy(state, accuser, { targetUserId }, helpers) {
  const n = ensureNoirState(state);
  const mySide = SECT_MAP[accuser.season.sectId]?.side;
  if (mySide !== 'baek' && mySide !== 'heuk') {
    return { ok: false, error: '백도·흑도 진영원만 내부 감찰 투표를 진행할 수 있습니다.' };
  }
  const target = state.users[targetUserId];
  if (!target || target.banned || target.id === accuser.id) {
    return { ok: false, error: '지목할 대상을 찾을 수 없습니다.' };
  }
  if (SECT_MAP[target.season.sectId]?.side !== mySide) {
    return { ok: false, error: '같은 진영 구성원만 내부 밀정으로 감찰 지목할 수 있습니다.' };
  }

  const bucket = n.spyAccusations[mySide];
  if (!bucket[target.id]) bucket[target.id] = [];
  if (bucket[target.id].includes(accuser.id)) {
    return { ok: false, error: '이미 해당 구성원을 감찰 지목했습니다.' };
  }
  bucket[target.id].push(accuser.id);

  const sideMembers = Object.values(state.users).filter((u) => !u.banned && SECT_MAP[u.season.sectId]?.side === mySide).length;
  const threshold = sideMembers <= 3 ? 2 : 3;

  if (bucket[target.id].length < threshold) {
    return {
      ok: true,
      message: `${target.displayName}님을 내부 밀정으로 감찰 지목했습니다 (${bucket[target.id].length}/${threshold}표).`,
    };
  }

  // 감찰 심판 발동!
  const voters = [...bucket[target.id]];
  delete bucket[target.id];

  if (target.season.isSpy) {
    target.season.isSpy = false;
    target.season.spyForSide = null;
    target.season.spySuspicion = 0;
    const bail = helpers.detainUserOneHour(
      state,
      target,
      `내부 감찰 끝에 이중첩자(밀정) 정체가 탄로나 세관에 넘겨졌습니다! (실제 시간 1시간 수감)`,
      formatKr('[특종] 무간도 발각! {name}, 내부 밀정으로 색출되어 1시간 유치장행', { name: target.displayName })
    );
    for (const vid of voters) {
      if (state.users[vid]) {
        state.users[vid].season.silver += 300;
        state.users[vid].season.fame += 40;
      }
    }
    return {
      ok: true,
      caughtSpy: true,
      message: `🎯 적중! ${target.displayName}님은 진짜 밀정이었습니다! 유치장 1시간 송치(보석금 ${bail}냥) · 감찰 참여자 전원 300냥 포상!`,
    };
  }

  // 억울한 아군 오인 숙청!
  target.season.silver += 200;
  helpers.addNews(state, {
    category: '내분',
    headline: formatKr('{side} 내부 감찰 대참사 — 결백한 {name} 오인 지목', {
      side: mySide === 'baek' ? '백도 연합' : '흑도 연합',
      name: target.displayName,
    }),
    subhead: '밀정 잡으려다 아군 의심… 진영 내부 불신 확산',
    body: formatKr('{name|은/는} 결백한 아군으로 밝혀져 위로금 200냥을 받았으나 진영 내부 분위기가 싸늘해졌다.', {
      name: target.displayName,
    }),
    quote: '내가 밀정이라고? 거 장난이 너무 심한 거 아니오!',
    quoteBy: target.displayName,
    authorName: '흑야판 정치부',
    authorSect: target.season.sectId,
  });
  return {
    ok: true,
    caughtSpy: false,
    message: `😱 오인 지목! ${target.displayName}님은 결백한 아군이었습니다. 위로금 200냥이 지급되고 《흑야판》에 내분이 보도되었습니다.`,
  };
}

/* ==================== ② 진영 보스 추대 · 집결령 · 쿠데타 ==================== */
export function claimBoss(state, user, helpers) {
  const n = ensureNoirState(state);
  const side = SECT_MAP[user.season.sectId]?.side;
  if (side !== 'baek' && side !== 'heuk') return { ok: false, error: '백도·흑도 진영원만 보스 자리에 오를 수 있습니다.' };
  const curId = n.bosses[side];
  if (curId && state.users[curId] && !state.users[curId].banned) {
    return { ok: false, error: `이미 ${state.users[curId].displayName}님이 보스 자리에 있습니다. 교체하려면 쿠데타 연판장을 발의하세요.` };
  }
  n.bosses[side] = user.id;
  n.coups[side] = null;
  const title = side === 'baek' ? '백도 연합 의장' : '흑도 연합 대부';
  helpers.addNews(state, {
    category: '정권',
    headline: formatKr('{name}, 새 {title|으로/로} 전격 추대!', { name: user.displayName, title }),
    subhead: '집결령·현상수배 권한 장악… 항구 패권 전쟁 새 국면',
    body: formatKr('{name|이/가} 공석이던 {title} 자리에 올라 조직을 진두지휘한다.', { name: user.displayName, title }),
    quote: '오늘부터 이 항구의 질서는 내가 세운다.',
    quoteBy: user.displayName,
    authorName: '흑야판 정치부',
    authorSect: user.season.sectId,
  });
  return { ok: true, message: `👑 ${title} 자리에 올랐습니다! 이제 구역 집결령을 선포할 수 있습니다.` };
}

export function setBossRally(state, user, { districtId }, helpers) {
  const n = ensureNoirState(state);
  const side = SECT_MAP[user.season.sectId]?.side;
  if (side !== 'baek' && side !== 'heuk') return { ok: false, error: '권한이 없습니다.' };
  if (n.bosses[side] !== user.id) return { ok: false, error: '진영 보스만 총공격 집결령을 선포할 수 있습니다.' };
  const meta = DISTRICT_MAP[districtId];
  if (!meta || meta.isSanctuary) return { ok: false, error: '집결령을 내릴 수 없는 구역입니다.' };
  n.rallyDistrict[side] = districtId;
  helpers.addSystemChat(
    state,
    side,
    `👑 [보스 집결령] ${user.displayName} 보스가 [${meta.name}] 총공격을 명했습니다! (해당 구역 작전 효율 ×1.35)`
  );
  return { ok: true, message: `[${meta.name}]에 진영 총공격 집결령을 선포했습니다!` };
}

export function signCoup(state, user, helpers) {
  const n = ensureNoirState(state);
  const side = SECT_MAP[user.season.sectId]?.side;
  if (side !== 'baek' && side !== 'heuk') return { ok: false, error: '백도·흑도 진영원만 쿠데타에 참여할 수 있습니다.' };
  const bossId = n.bosses[side];
  if (!bossId || !state.users[bossId]) return { ok: false, error: '현재 보스가 공석입니다. 바로 보스 취임을 신청하세요.' };
  if (bossId === user.id) return { ok: false, error: '본인을 상대로 쿠데타를 일으킬 수는 없습니다.' };

  let coup = n.coups[side];
  if (!coup || coup.targetBossId !== bossId) {
    coup = { initiatorId: user.id, targetBossId: bossId, supporters: [user.id], createdAt: Date.now() };
    n.coups[side] = coup;
  } else {
    if (coup.supporters.includes(user.id)) return { ok: false, error: '이미 쿠데타 연판장에 서명했습니다.' };
    coup.supporters.push(user.id);
  }

  const sideCount = Object.values(state.users).filter((u) => !u.banned && SECT_MAP[u.season.sectId]?.side === side).length;
  const need = sideCount <= 2 ? 1 : Math.min(3, Math.max(2, Math.ceil(sideCount / 2)));

  if (coup.supporters.length < need) {
    return { ok: true, message: `🔥 쿠데타 연판장 서명 완료 (${coup.supporters.length}/${need}명). 목표 인원이 모이면 즉시 하극상이 성공합니다!` };
  }

  const oldBoss = state.users[bossId];
  const newBoss = state.users[coup.initiatorId] || user;
  n.bosses[side] = newBoss.id;
  n.coups[side] = null;
  newBoss.season.fame += 50;

  helpers.addNews(state, {
    category: '쿠데타',
    headline: formatKr('[하극상] {newBoss}, 쿠데타 연판장으로 {oldBoss} 축출하고 보스 등극!', {
      newBoss: newBoss.displayName,
      oldBoss: oldBoss?.displayName || '전임 보스',
    }),
    subhead: `${side === 'baek' ? '백도 연합' : '흑도 연합'} 권력 지형 완전 교체`,
    body: formatKr('{newBoss|이/가} 주도한 연판장이 통과되며 조직의 실권이 넘어갔다.', { newBoss: newBoss.displayName }),
    quote: '시대가 바뀌었습니다, 형님. 이제 쉬십시오.',
    quoteBy: newBoss.displayName,
    authorName: '흑야판 특보팀',
    authorSect: newBoss.season.sectId,
  });
  return { ok: true, coupSuccess: true, message: `👑 쿠데타 성공! ${newBoss.displayName}님이 새 진영 보스에 올랐습니다!` };
}

/* ==================== ③ 현상수배 전단 & 해결사 청부 ==================== */
export function postBounty(state, poster, { targetUserId, amount, reason }, helpers) {
  const n = ensureNoirState(state);
  const reward = Math.floor(Number(amount));
  if (!Number.isFinite(reward) || reward < 200 || reward > 50000) {
    return { ok: false, error: '현상금은 200 ~ 50,000냥 사이로 걸어 주세요.' };
  }
  const target = state.users[targetUserId];
  if (!target || target.banned || target.id === poster.id) {
    return { ok: false, error: '현상수배 대상을 찾을 수 없습니다.' };
  }
  if (poster.season.silver < reward) return { ok: false, error: '은화가 부족합니다.' };

  poster.season.silver -= reward;
  const cleanReason = cleanText(reason || '뒷골목 청산 대상', 44);
  let entry = n.bounties.find((b) => b.targetUserId === target.id);
  if (entry) {
    entry.amount += reward;
    entry.reason = cleanReason;
    entry.posters.push(poster.displayName);
  } else {
    entry = {
      id: makeId('bnt'),
      targetUserId: target.id,
      targetName: target.displayName,
      targetSect: target.season.sectId,
      amount: reward,
      reason: cleanReason,
      posters: [poster.displayName],
      createdAt: Date.now(),
    };
    n.bounties.unshift(entry);
  }

  helpers.addNews(state, {
    category: '현상수배',
    headline: formatKr('[현상수배] {target} 목에 현상금 {amt}냥 걸렸다!', {
      target: target.displayName,
      amt: entry.amount.toLocaleString(),
    }),
    subhead: `사유: ${cleanReason} · 뒷골목 해결사들 일제히 출동`,
    body: formatKr('익명의 의뢰인이 {target|을/를} 지목하며 거액의 수배령을 내렸다.', { target: target.displayName }),
    quote: '오늘 밤 발걸음 조심하는 게 좋을 겁니다.',
    quoteBy: '유령흥신소',
    authorName: '뒷골목 수배소',
    authorSect: 'yuryeong',
  });
  return { ok: true, bounty: entry, message: `${target.displayName}님에게 현상금 ${reward.toLocaleString()}냥을 걸었습니다!` };
}

export function huntBounty(state, hunter, { bountyId }, helpers) {
  const n = ensureNoirState(state);
  if (hunter.season.detainedUntil > Date.now()) return { ok: false, error: '수감 중에는 청부 사냥을 할 수 없습니다.' };
  if (hunter.season.ap < 2) return { ok: false, error: '해결사 추격에는 AP 2가 필요합니다.' };
  const idx = n.bounties.findIndex((b) => b.id === bountyId);
  if (idx === -1) return { ok: false, error: '이미 종료된 현상수배입니다.' };
  const entry = n.bounties[idx];
  if (entry.targetUserId === hunter.id) return { ok: false, error: '본인의 현상금을 직접 탈 수는 없습니다.' };
  const target = state.users[entry.targetUserId];
  if (!target) {
    n.bounties.splice(idx, 1);
    return { ok: false, error: '대상을 찾을 수 없어 수배가 종료되었습니다.' };
  }

  hunter.season.ap -= 2;
  const sameDistrict = hunter.season.currentDistrictId === target.season.currentDistrictId;
  const sect = SECT_MAP[hunter.season.sectId];
  const baseChance = sameDistrict ? 0.85 : 0.55;
  const bonus = sect?.id === 'yuryeong' || sect?.id === 'manma' ? 0.15 : 0;

  if (Math.random() > Math.min(0.95, baseChance + bonus)) {
    return { ok: true, caught: false, message: `${target.displayName}님의 흔적을 놓쳤습니다! (같은 구역으로 이동해 추격하면 성공률이 크게 오릅니다)` };
  }

  n.bounties.splice(idx, 1);
  hunter.season.silver += entry.amount;
  hunter.season.fame += 45;
  target.season.hospitalUntil = Date.now() + 1000 * 60 * 15; // 15분 백약의원 입원
  helpers.pushDm(state, target.id, {
    fromId: hunter.id,
    fromName: hunter.displayName,
    fromSect: hunter.season.sectId,
    toName: target.displayName,
    text: `현상수배 청부(${entry.amount.toLocaleString()}냥)로 제압당해 백약의원에 15분간 입원했습니다.`,
  });
  helpers.addNews(state, {
    category: '청부',
    headline: formatKr('해결사 {hunter}, 수배범 {target} 전격 제압 — 현상금 {amt}냥 독식!', {
      hunter: hunter.displayName,
      target: target.displayName,
      amt: entry.amount.toLocaleString(),
    }),
    subhead: `${DISTRICT_MAP[target.season.currentDistrictId]?.shortName || '부두'} 골목에서 기습 성공`,
    body: formatKr('{hunter|이/가} 수배 중이던 {target|을/를} 제압하고 백약의원으로 실어 보냈다.', {
      hunter: hunter.displayName,
      target: target.displayName,
    }),
    quote: '원한은 없습니다. 그저 의뢰비대로 움직였을 뿐.',
    quoteBy: hunter.displayName,
    authorName: '흑야판 사건부',
    authorSect: hunter.season.sectId,
  });
  return { ok: true, caught: true, message: `🎯 청부 성공! ${target.displayName}님을 제압하고 현상금 ${entry.amount.toLocaleString()}냥 + 명성 45를 획득했습니다!` };
}

/* ==================== ④ 관우상 앞 의형제(피의 맹세) & 배신 ==================== */
export function proposeBloodOath(state, user, { targetUsername }, helpers) {
  const n = ensureNoirState(state);
  if (user.season.bloodBrotherId) return { ok: false, error: '이미 의형제를 맺은 상태입니다.' };
  const key = String(targetUsername || '').trim().toLowerCase();
  const targetId = state.usernames[key];
  const target = targetId ? state.users[targetId] : null;
  if (!target || target.id === user.id || target.banned) return { ok: false, error: '의형제를 청할 상대를 찾을 수 없습니다.' };
  if (target.season.bloodBrotherId) return { ok: false, error: '상대방은 이미 다른 의형제가 있습니다.' };

  const dup = n.oathRequests.find((r) => r.fromId === user.id && r.toId === target.id);
  if (dup) return { ok: false, error: '이미 의형제 맹세를 청해 두었습니다.' };

  const req = { id: makeId('oath'), fromId: user.id, fromName: user.displayName, toId: target.id, toName: target.displayName, createdAt: Date.now() };
  n.oathRequests.unshift(req);
  helpers.pushDm(state, target.id, {
    fromId: user.id,
    fromName: user.displayName,
    fromSect: user.season.sectId,
    toName: target.displayName,
    text: `관우상 앞에서 피의 맹세(의형제)를 청했습니다! [조직·암투] 탭에서 수락할 수 있습니다.`,
  });
  return { ok: true, request: req, message: `${target.displayName}님께 의형제(피의 맹세)를 청했습니다.` };
}

export function acceptBloodOath(state, user, { requestId }, helpers) {
  const n = ensureNoirState(state);
  const idx = n.oathRequests.findIndex((r) => r.id === requestId && r.toId === user.id);
  if (idx === -1) return { ok: false, error: '유효한 의형제 청약을 찾을 수 없습니다.' };
  const req = n.oathRequests[idx];
  const partner = state.users[req.fromId];
  if (!partner || partner.season.bloodBrotherId || user.season.bloodBrotherId) {
    n.oathRequests.splice(idx, 1);
    return { ok: false, error: '이미 의형제가 있어 성립할 수 없습니다.' };
  }
  n.oathRequests.splice(idx, 1);
  user.season.bloodBrotherId = partner.id;
  partner.season.bloodBrotherId = user.id;
  helpers.addSystemChat(state, 'all', `🤝 ${partner.displayName}님과 ${user.displayName}님이 관우상 앞에서 의형제(피의 맹세)를 맺었습니다!`);
  return { ok: true, message: `🤝 ${partner.displayName}님과 의형제가 되었습니다! 같은 구역 보너스 +15% & 보석금 30% 할인 적용!` };
}

export function betrayBloodOath(state, user, helpers) {
  const partnerId = user.season.bloodBrotherId;
  if (!partnerId || !state.users[partnerId]) return { ok: false, error: '배신할 의형제가 없습니다.' };
  const partner = state.users[partnerId];
  const stolen = Math.min(1500, Math.round((partner.season.silver || 0) * 0.2));
  partner.season.silver = Math.max(0, partner.season.silver - stolen);
  user.season.silver += stolen;
  user.season.bloodBrotherId = null;
  partner.season.bloodBrotherId = null;
  user.season.betrayerMark = true;
  pushKillFeed(state, { kind: 'betray', text: `🔪 [배신] ${user.displayName}, 의형제 ${partner.displayName} 등 뒤에 칼 꽂고 ${stolen.toLocaleString()}냥 탈취!` });

  helpers.pushDm(state, partner.id, {
    fromId: user.id,
    fromName: user.displayName,
    fromSect: user.season.sectId,
    toName: partner.displayName,
    text: `🔪 의형제 맹세를 깨고 등 뒤에 칼을 꽂아 은화 ${stolen.toLocaleString()}냥을 가로챘습니다!`,
  });
  helpers.addNews(state, {
    category: '배신',
    headline: formatKr('[충격 배신] {user}, 의형제 {partner} 등 뒤에 칼 꽂고 {amt}냥 탈취!', {
      user: user.displayName,
      partner: partner.displayName,
      amt: stolen.toLocaleString(),
    }),
    subhead: '관우상 앞 피의 맹세 산산조각… 시즌 종료까지 🔪배신자 낙인 확정',
    body: formatKr('{user|이/가} 의형제였던 {partner|을/를} 배신하고 거액을 챙겨 달아났다.', {
      user: user.displayName,
      partner: partner.displayName,
    }),
    quote: '의리? 항구에서 살아남는 놈이 의리요.',
    quoteBy: user.displayName,
    authorName: '흑야판 사회부',
    authorSect: user.season.sectId,
  });
  return { ok: true, stolen, message: `🔪 의형제를 배신하고 ${stolen.toLocaleString()}냥을 가로챘습니다! (시즌 내내 🔪배신자 낙인 부여)` };
}

/* ==================== ⑤ 낙하가 심야 블라인드 비밀 경매장 ==================== */
export function placeBlindBid(state, user, { amount }) {
  const n = ensureNoirState(state);
  const auc = n.auction;
  if (!auc) return { ok: false, error: '진행 중인 경매가 없습니다.' };
  const bid = Math.floor(Number(amount));
  if (!Number.isFinite(bid) || bid < auc.minBid) {
    return { ok: false, error: `최소 입찰가는 ${auc.minBid.toLocaleString()}냥입니다.` };
  }
  const prev = auc.bids[user.id]?.amount || 0;
  if (bid <= prev) return { ok: false, error: `기존 입찰가(${prev.toLocaleString()}냥)보다 높게 써 주세요.` };
  const extra = bid - prev;
  if (user.season.silver < extra) return { ok: false, error: `추가 예치금 ${extra.toLocaleString()}냥이 부족합니다.` };

  user.season.silver -= extra;
  auc.bids[user.id] = { amount: bid, displayName: user.displayName, at: Date.now() };
  return { ok: true, message: `낙하가 블라인드 경매에 ${bid.toLocaleString()}냥 암흑 입찰 완료! (타인에게 금액 비공개)` };
}

export function settleBlindAuction(state, helpers) {
  const n = ensureNoirState(state);
  const auc = n.auction;
  if (!auc) return null;
  const entries = Object.entries(auc.bids || {});
  let winnerInfo = null;

  if (entries.length > 0) {
    entries.sort((a, b) => b[1].amount - a[1].amount || a[1].at - b[1].at);
    const [winId, winBid] = entries[0];
    // 낙찰자 외 전액 환불
    for (let i = 1; i < entries.length; i += 1) {
      const [uid, b] = entries[i];
      if (state.users[uid]) state.users[uid].season.silver += b.amount;
    }
    const winner = state.users[winId];
    if (winner) {
      if (auc.lotType === 'customs_immunity') {
        winner.season.customsImmunityUntil = Date.now() + 24 * 60 * 60 * 1000;
        winner.season.gear.forged_pass = (winner.season.gear.forged_pass || 0) + 2;
      } else if (auc.lotType === 'sugar_shipment') {
        winner.season.inventory.white_sugar = (winner.season.inventory.white_sugar || 0) + 10;
      } else if (auc.lotType === 'milktea_crate') {
        winner.season.inventory.milk_tea_set = (winner.season.inventory.milk_tea_set || 0) + 5;
      } else if (auc.lotType === 'spy_dossier') {
        winner.season.inventory.secret_ledger = (winner.season.inventory.secret_ledger || 0) + 3;
        const spy = Object.values(state.users).find((u) => !u.banned && u.season?.isSpy);
        const hint = spy
          ? `밀정 단서: [${SECT_MAP[spy.season.sectId]?.name}] 소속 "${spy.displayName[0]}○○"이 수상합니다.`
          : '현재 진영 내부에 확인된 밀정이 없습니다.';
        helpers.pushDm(state, winner.id, {
          fromId: 'system',
          fromName: '낙하가 경매장',
          fromSect: 'jaha',
          toName: winner.displayName,
          text: `[경매 낙찰 특전] ${hint}`,
        });
      }
      winner.season.fame += 30;
      winnerInfo = { winnerName: winner.displayName, amount: winBid.amount, title: auc.title };
      helpers.addNews(state, {
        category: '경매',
        headline: formatKr('낙하가 블라인드 경매 — {name}, {amt}냥에 「{title}」 낙찰!', {
          name: winner.displayName,
          amt: winBid.amount.toLocaleString(),
          title: auc.title.slice(0, 22),
        }),
        subhead: `총 ${entries.length}명 암흑 입찰 경쟁 끝 낙찰 확정`,
        body: formatKr('{name|이/가} 치열한 블라인드 입찰 끝에 경매품을 손에 넣었다.', { name: winner.displayName }),
        authorName: '낙하가 경매장',
        authorSect: 'jaha',
      });
    }
  }

  // 다음 경매품 자동 출품
  const nextRound = (auc.round || 1) + 1;
  const nextLot = AUCTION_LOT_POOL[(nextRound - 1) % AUCTION_LOT_POOL.length];
  n.auction = {
    id: makeId('auc'),
    round: nextRound,
    ...nextLot,
    bids: {},
    createdAt: Date.now(),
  };
  return winnerInfo;
}

/* ==================== ⑥ 익명 공중전화 & 유명골목 전당포 ==================== */
export function sendAnonymousPayphone(state, user, { text }, helpers) {
  const clean = cleanText(text, 160);
  if (clean.length < 3) return { ok: false, error: '공중전화 제보 내용을 3자 이상 입력해 주세요.' };
  const cost = 90;
  if (user.season.silver < cost) return { ok: false, error: `익명 공중전화 이용료 ${cost}냥이 부족합니다.` };
  user.season.silver -= cost;

  state.chat.push({
    id: makeId('chat'),
    channel: 'all',
    userId: 'anonymous_payphone',
    name: '📞 익명 공중전화',
    sectId: 'yuryeong',
    text: `“${clean}”`,
    createdAt: Date.now(),
    reports: [],
    hidden: false,
  });
  if (state.chat.length > 80) state.chat.splice(0, state.chat.length - 80);

  if (Array.isArray(state.market.rumors)) {
    state.market.rumors.unshift({
      id: makeId('rmr'),
      commodityId: 'white_sugar',
      text: `[익명 공중전화] ${clean}`,
      claimedDir: 0,
      createdAt: Date.now(),
    });
    if (state.market.rumors.length > 6) state.market.rumors.length = 6;
  }
  return { ok: true, message: '익명 공중전화 발신 완료! 발신자 흔적 없이 부두 무전과 찌라시판에 퍼졌습니다.' };
}

export function pledgePawnLoan(state, user, { commodityId, qty }) {
  const n = ensureNoirState(state);
  const item = COMMODITY_MAP[commodityId];
  const amount = Math.floor(Number(qty));
  if (!item || !Number.isFinite(amount) || amount < 1 || amount > 20) {
    return { ok: false, error: '전당포 담보 품목과 수량(1~20)을 확인해 주세요.' };
  }
  if ((user.season.inventory[commodityId] || 0) < amount) {
    return { ok: false, error: `보유한 ${item.name} 수량이 부족합니다.` };
  }
  const myLoans = n.pawnLoans.filter((l) => l.userId === user.id);
  if (myLoans.length >= 3) return { ok: false, error: '전당포 대출은 동시에 최대 3건까지 가능합니다.' };

  const price = state.market.prices[commodityId] || item.basePrice;
  const principal = Math.round(price * amount * 0.75);
  const repayAmount = Math.round(principal * 1.12);

  user.season.inventory[commodityId] -= amount;
  user.season.silver += principal;
  const loan = {
    id: makeId('pwn'),
    userId: user.id,
    commodityId,
    itemName: item.name,
    qty: amount,
    principal,
    repayAmount,
    dueRound: (state.season.round || 1) + 3,
    createdAt: Date.now(),
  };
  n.pawnLoans.unshift(loan);
  return { ok: true, loan, message: `유명골목 전당포 급전 ${principal.toLocaleString()}냥 수령! (상환액 ${repayAmount.toLocaleString()}냥)` };
}

export function redeemPawnLoan(state, user, { loanId }) {
  const n = ensureNoirState(state);
  const idx = n.pawnLoans.findIndex((l) => l.id === loanId && l.userId === user.id);
  if (idx === -1) return { ok: false, error: '전당포 대출 건을 찾을 수 없습니다.' };
  const loan = n.pawnLoans[idx];
  if (user.season.silver < loan.repayAmount) {
    return { ok: false, error: `상환액 ${loan.repayAmount.toLocaleString()}냥이 부족합니다.` };
  }
  user.season.silver -= loan.repayAmount;
  user.season.inventory[loan.commodityId] = (user.season.inventory[loan.commodityId] || 0) + loan.qty;
  n.pawnLoans.splice(idx, 1);
  return { ok: true, message: `${loan.repayAmount.toLocaleString()}냥을 상환하고 담보 [${loan.itemName} ×${loan.qty}]를 되찾았습니다.` };
}

export function expirePawnLoans(state) {
  const n = ensureNoirState(state);
  const curRound = state.season.round || 1;
  const expired = n.pawnLoans.filter((l) => l.dueRound < curRound);
  n.pawnLoans = n.pawnLoans.filter((l) => l.dueRound >= curRound);
  return expired;
}

/* ==================== ⑦ 본편 계승 1:1 3합 비무 강탈전 ==================== */
const TACTIC_MAP = Object.freeze(Object.fromEntries(DUEL_TACTICS.map((t) => [t.id, t])));
const MOVE_MAP = Object.freeze(Object.fromEntries(DUEL_MOVES.map((m) => [m.id, m])));

function normalizeDuelLoadout(raw, sectId) {
  const tactic = TACTIC_MAP[raw?.tactic] ? raw.tactic : (sectId === 'sangcheong' || sectId === 'baekyak' ? 'counter' : sectId === 'yuryeong' || sectId === 'jaryeon' ? 'feint' : 'rush');
  const rawSlots = Array.isArray(raw?.slots) ? raw.slots : ['strike', 'sig', 'guard'];
  let sigUsed = false;
  const slots = [0, 1, 2].map((i) => {
    let m = MOVE_MAP[rawSlots[i]] ? rawSlots[i] : (i === 1 ? 'sig' : 'strike');
    if (m === 'sig') {
      if (sigUsed) m = 'strike';
      else sigUsed = true;
    }
    return m;
  });
  return { tactic, slots };
}

export function saveDuelLoadout(state, user, payload) {
  const normalized = normalizeDuelLoadout(payload, user.season.sectId);
  user.season.duelLoadout = normalized;
  return {
    ok: true,
    duelLoadout: normalized,
    message: `방어 비무 3합 덱 저장 완료! (${TACTIC_MAP[normalized.tactic].name})`,
  };
}

export function robPlayerCargo(state, robber, { targetUserId, tactic, slots }, helpers) {
  const now = Date.now();
  const n = ensureNoirState(state);
  const myDistId = robber.season.currentDistrictId || 'hwahu_bakery';
  const isTurfZone = Boolean(n.turfWar && n.turfWar.endsAt > now && n.turfWar.districtId === myDistId);
  const apCost = isTurfZone ? 1 : 2;
  if (robber.season.detainedUntil > now) return { ok: false, error: '유치장 수감 중에는 1:1 비무 강탈을 할 수 없습니다.' };
  if (robber.season.hospitalUntil > now) return { ok: false, error: '입원 중에는 비무 강탈을 할 수 없습니다.' };
  if (robber.season.travel) return { ok: false, error: '항로 이동이 끝난 뒤 결투를 걸 수 있습니다.' };
  if (robber.season.ap < apCost) return { ok: false, error: `1:1 비무 강탈전에는 AP ${apCost}이 필요합니다.${isTurfZone ? ' (항쟁 구역 반값 적용)' : ''}` };

  const distMeta = DISTRICT_MAP[myDistId];
  if (distMeta?.isSanctuary) {
    return { ok: false, error: '중립 성지(화후 양과자점·백약의원 거리)는 불가침 구역입니다. 여기서는 비무 강탈을 걸 수 없습니다.' };
  }

  const target = state.users[targetUserId];
  if (!target || target.banned || target.id === robber.id) {
    return { ok: false, error: '결투 대상을 찾을 수 없습니다.' };
  }
  if (robber.season.bloodBrotherId === target.id) {
    return { ok: false, error: '의형제와는 강탈 비무를 할 수 없습니다. (배신 메뉴를 이용하세요)' };
  }
  if ((target.season.currentDistrictId || 'hwahu_bakery') !== myDistId) {
    return { ok: false, error: `${target.displayName}님은 현재 [${DISTRICT_MAP[target.season.currentDistrictId]?.shortName || '다른 구역'}]에 있습니다. 같은 구역으로 이동해 붙으세요!` };
  }
  if (target.season.detainedUntil > now || target.season.hospitalUntil > now) {
    return { ok: false, error: '이미 수감 중이거나 입원 중인 대상과는 비무할 수 없습니다.' };
  }
  if ((target.season.robShieldUntil || 0) > now) {
    const mins = Math.ceil((target.season.robShieldUntil - now) / 60000);
    return { ok: false, error: `${target.displayName}님은 방금 결투를 치러 경호 경계 중입니다 (${mins}분 보호).` };
  }

  // 피의 빚 (2시간 내 복수전 시 공격 위력 +18% 분노 보정)
  if (!robber.season.bloodDebts) robber.season.bloodDebts = {};
  const activeDebt = robber.season.bloodDebts[target.id];
  const isRevenge = Boolean(activeDebt && activeDebt.expiresAt > now);

  robber.season.ap -= apCost;

  const atkLoadout = normalizeDuelLoadout({ tactic, slots }, robber.season.sectId);
  const defLoadout = normalizeDuelLoadout(target.season.duelLoadout, target.season.sectId);

  const atkRank = getRankForFame(robber.season.fame || 0).level;
  const defRank = getRankForFame(target.season.fame || 0).level;
  const atkSect = SECT_MAP[robber.season.sectId];
  const defSect = SECT_MAP[target.season.sectId];

  // 천공 호신구 보유 시 비무 전투력 버프로 소모 발동
  let atkKitUsed = false;
  let defKitUsed = false;
  if ((robber.season.gear?.bodyguard_kit || 0) > 0) {
    robber.season.gear.bodyguard_kit -= 1;
    atkKitUsed = true;
  }
  if ((target.season.gear?.bodyguard_kit || 0) > 0) {
    target.season.gear.bodyguard_kit -= 1;
    defKitUsed = true;
  }

  const atkMaxHp = 100 + atkRank * 15 + (atkKitUsed ? 30 : 0);
  const defMaxHp = 100 + defRank * 15 + (defKitUsed ? 35 : 0);
  let atkHp = atkMaxHp;
  let defHp = defMaxHp;

  const atkPow = (18 + atkRank * 4) * (atkSect?.attackMult || 1.0) * (isRevenge ? 1.18 : 1.0);
  const defPow = (18 + defRank * 4) * (defSect?.defendMult || 1.0);

  // 작전 상성 판정 (+22% 위력)
  const atkTactic = TACTIC_MAP[atkLoadout.tactic];
  const defTactic = TACTIC_MAP[defLoadout.tactic];
  const atkTacticMult = atkTactic.beats === defTactic.id ? 1.22 : defTactic.beats === atkTactic.id ? 0.85 : 1.0;
  const defTacticMult = defTactic.beats === atkTactic.id ? 1.22 : atkTactic.beats === defTactic.id ? 0.85 : 1.0;

  const rounds = [];
  for (let i = 0; i < 3; i += 1) {
    const am = MOVE_MAP[atkLoadout.slots[i]];
    const dm = MOVE_MAP[defLoadout.slots[i]];
    const atkMoveName = am.id === 'sig' ? (SECT_DUEL_SIGS[robber.season.sectId] || am.name) : am.name;
    const defMoveName = dm.id === 'sig' ? (SECT_DUEL_SIGS[target.season.sectId] || dm.name) : dm.name;

    const atkCrit = Math.random() < am.crit;
    const defCrit = Math.random() < dm.crit;

    const defGuardFactor = am.id === 'trick' ? 0.15 : dm.guard;
    const atkGuardFactor = dm.id === 'trick' ? 0.15 : am.guard;

    const dmgToDef = Math.max(
      8,
      Math.round(atkPow * am.mult * atkTacticMult * (atkCrit ? 1.38 : 1) * (1 - defGuardFactor) * (defKitUsed ? 0.82 : 1) * (0.9 + Math.random() * 0.2))
    );
    const dmgToAtk = Math.max(
      8,
      Math.round(defPow * dm.mult * defTacticMult * (defCrit ? 1.38 : 1) * (1 - atkGuardFactor) * (atkKitUsed ? 0.85 : 1) * (0.9 + Math.random() * 0.2))
    );

    defHp = Math.max(0, defHp - dmgToDef);
    atkHp = Math.max(0, atkHp - dmgToAtk);

    rounds.push({
      round: i + 1,
      atkMove: atkMoveName,
      defMove: defMoveName,
      dmgToDef,
      dmgToAtk,
      atkCrit,
      defCrit,
      atkHp,
      defHp,
    });

    if (defHp <= 0 || atkHp <= 0) break;
  }

  const attackerWon = defHp <= 0 ? true : atkHp <= 0 ? false : (atkHp / atkMaxHp) >= (defHp / defMaxHp);

  const duelReport = {
    districtName: distMeta.shortName,
    attacker: { name: robber.displayName, sectName: atkSect?.name || '', tactic: atkTactic.name, maxHp: atkMaxHp, endHp: atkHp, kitUsed: atkKitUsed },
    defender: { name: target.displayName, sectName: defSect?.name || '', tactic: defTactic.name, maxHp: defMaxHp, endHp: defHp, kitUsed: defKitUsed },
    tacticEdge: `${atkTacticMult > 1 ? '도전자 작전 우세 (+22%)' : defTacticMult > 1 ? '방어자 작전 우세 (+22%)' : '작전 호각'}${isRevenge ? ' · 🩸피의 빚 분노(+18%)' : ''}${isTurfZone ? ' · 🔥항쟁 구역' : ''}`,
    rounds,
    attackerWon,
    isRevenge,
    isTurfZone,
    lootDesc: '',
  };

  const applyTurfKill = (winner, loser) => {
    if (!isTurfZone || !n.turfWar) return '';
    const wSide = SECT_MAP[winner.season.sectId]?.side;
    const lSide = SECT_MAP[loser.season.sectId]?.side;
    if ((wSide !== 'baek' && wSide !== 'heuk') || wSide === lSide) return '';
    const d = state.districts?.[n.turfWar.districtId];
    if (d) {
      if (wSide === 'baek') {
        d.baekScore = Math.min(100, (d.baekScore || 50) + 15);
        d.heukScore = Math.max(0, (d.heukScore || 50) - 18);
        if (d.baekScore > d.heukScore + 8) d.owner = 'baek';
      } else {
        d.heukScore = Math.min(100, (d.heukScore || 50) + 15);
        d.baekScore = Math.max(0, (d.baekScore || 50) - 18);
        if (d.heukScore > d.baekScore + 8) d.owner = 'heuk';
      }
    }
    if (wSide === 'baek') n.turfWar.baekKills += 1;
    else n.turfWar.heukKills += 1;
    if (!n.turfWar.participants[wSide].includes(winner.id)) n.turfWar.participants[wSide].push(winner.id);
    return ' · 🔥 항쟁 격파(적 점령 -18%)!';
  };

  if (!attackerWon) {
    const isKo = atkHp <= 0;
    const hospMins = isKo ? 40 : 25;
    const penalty = Math.min(robber.season.silver, 100);
    robber.season.silver -= penalty;
    target.season.silver += penalty;
    target.season.fame += 30;
    robber.season.hospitalUntil = now + 1000 * 60 * hospMins;
    robber.season.hospitalReason = `${distMeta.shortName} 1:1 비무에서 ${target.displayName}님에게 ${isKo ? '기혈 0 완패(KO)' : '패배'}해 들것에 실려 백약의원으로 후송되었습니다.`;
    if (!robber.season.bloodDebts) robber.season.bloodDebts = {};
    robber.season.bloodDebts[target.id] = { attackerName: target.displayName, expiresAt: now + 2 * 60 * 60 * 1000 };
    const turfNote = applyTurfKill(target, robber);
    pushKillFeed(state, {
      kind: isTurfZone ? 'turf' : 'blood',
      text: `${isTurfZone ? '🔥 [항쟁]' : '🩸 [역관광]'} ${target.displayName}, ${robber.displayName} 피떡 제압 → 백약의원 ${hospMins}분 후송!${turfNote}`,
    });
    helpers.pushDm(state, target.id, {
      fromId: robber.id,
      fromName: robber.displayName,
      fromSect: robber.season.sectId,
      toName: target.displayName,
      text: `⚔️ ${distMeta.shortName} 1:1 비무에서 ${robber.displayName}님을 완벽히 눕혀 백약의원으로 실어 보냈습니다! (합의금 ${penalty}냥 · 명성 +30)`,
    });
    helpers.addNews(state, {
      category: '비무후송',
      headline: formatKr('[역관광 KO] {target}, 강탈 도전한 {robber} 눕혀 백약의원 직행!', {
        target: target.displayName,
        robber: robber.displayName,
      }),
      subhead: `${distMeta.shortName} 뒷골목 3합 비무 — ${robber.displayName}, ${hospMins}분 입원 판정`,
      body: formatKr('{robber|이/가} 화물을 노리고 덤볐으나 {target}의 반격에 들것에 실려 백약의원으로 후송되었다.', {
        robber: robber.displayName,
        target: target.displayName,
      }),
      quote: '오늘도 백약의원 병상이 남아나질 않는군요…',
      quoteBy: '섭진교 (백약곡)',
      authorName: '흑야판 사건부',
      authorSect: target.season.sectId,
    });
    return {
      ok: true,
      success: false,
      duelReport,
      message: `🚑 1:1 비무 ${isKo ? 'KO 완패' : '패배'}! 들것에 실려 백약의원에 ${hospMins}분간 입원했습니다 (합의금 ${penalty}냥 차감 · 백약곡 의원 치료로 즉시 퇴원 가능).`,
    };
  }

  // 비무 승리 -> 물리적 화물 강탈 + 패배자 백약의원 강제 후송!
  const isTargetKo = defHp <= 0;
  const targetHospMins = isTargetKo ? 40 : 25;
  const priorityOrder = ['milk_tea_set', 'white_sugar', 'sugar_cube', 'antique_watch', 'secret_ledger', 'black_tea', 'raw_sugar', 'yunnan_tea'];
  let lootDesc = '';
  let stolenItem = null;
  for (const cid of priorityOrder) {
    const qty = target.season.inventory?.[cid] || 0;
    if (qty > 0) {
      const take = Math.min(qty, qty >= 3 ? 2 : 1);
      target.season.inventory[cid] -= take;
      robber.season.inventory[cid] = (robber.season.inventory[cid] || 0) + take;
      const itemName = COMMODITY_MAP[cid]?.name || cid;
      lootDesc = `${itemName} ${take}개`;
      stolenItem = { cid, take, itemName };
      break;
    }
  }

  if (!stolenItem) {
    const takeSilver = Math.min(600, Math.round((target.season.silver || 0) * 0.15));
    if (takeSilver > 0) {
      target.season.silver -= takeSilver;
      robber.season.silver += takeSilver;
      lootDesc = `은화 ${takeSilver.toLocaleString()}냥`;
    } else {
      lootDesc = '빈 주머니 (전리품 없음)';
    }
  }

  if (isRevenge) {
    const revengeBonus = Math.min(350, Math.round((target.season.silver || 0) * 0.12));
    if (revengeBonus > 0) {
      target.season.silver -= revengeBonus;
      robber.season.silver += revengeBonus;
      lootDesc += ` + 🩸복수 위자료 ${revengeBonus.toLocaleString()}냥`;
    }
    delete robber.season.bloodDebts[target.id];
  }

  duelReport.lootDesc = lootDesc;
  duelReport.targetHospitalMins = targetHospMins;
  target.season.hospitalUntil = now + 1000 * 60 * targetHospMins;
  target.season.hospitalReason = `${distMeta.shortName} 1:1 비무에서 ${robber.displayName}님에게 ${isTargetKo ? '기혈 0 완패(KO)' : '패배'}해 들것에 실려 백약의원으로 후송되었습니다.`;
  target.season.robShieldUntil = now + 1000 * 60 * (targetHospMins + 10);
  if (!target.season.bloodDebts) target.season.bloodDebts = {};
  target.season.bloodDebts[robber.id] = { attackerName: robber.displayName, expiresAt: now + 2 * 60 * 60 * 1000 };
  robber.season.heat = Math.min(100, (robber.season.heat || 0) + 18);
  robber.season.fame += isRevenge ? 55 : 35;
  const turfWinNote = applyTurfKill(robber, target);
  pushKillFeed(state, {
    kind: isRevenge ? 'revenge' : isTurfZone ? 'turf' : 'blood',
    text: `${isRevenge ? '🩸 [피의 복수]' : isTurfZone ? '🔥 [항쟁]' : '⚔️ [비무]'} ${robber.displayName}, ${target.displayName} 눕혀 백약의원 직행 (${lootDesc})${turfWinNote}`,
  });

  helpers.pushDm(state, target.id, {
    fromId: robber.id,
    fromName: robber.displayName,
    fromSect: robber.season.sectId,
    toName: target.displayName,
    text: `🚑 ${distMeta.shortName} 1:1 비무에서 패배해 [${lootDesc}]를 빼앗기고 백약의원에 ${targetHospMins}분간 실려 갔습니다! (백약곡 의원 치료나 청심탕으로 즉시 퇴원 가능)`,
  });
  helpers.addNews(state, {
    category: '비무강탈',
    headline: formatKr('[비무 후송] {robber}, {target} 눕혀 백약의원 직행 + {loot} 탈취!', {
      robber: robber.displayName,
      target: target.displayName,
      loot: lootDesc,
    }),
    subhead: `${distMeta.shortName} 3합 맞대결(${atkTactic.name} vs ${defTactic.name}) — ${target.displayName} ${targetHospMins}분 입원`,
    body: formatKr('{robber|이/가} {dist} 뒷골목 1:1 비무에서 {target|을/를} 제압해 백약의원 들것에 실어 보내고 {loot|을/를} 가져갔다.', {
      robber: robber.displayName,
      dist: distMeta.shortName,
      target: target.displayName,
      loot: lootDesc,
    }),
    quote: '진심으로 붙어야 살아남는 게 이 바닥이지요.',
    quoteBy: robber.displayName,
    authorName: '흑야판 사건부',
    authorSect: robber.season.sectId,
  });

  return {
    ok: true,
    success: true,
    lootDesc,
    duelReport,
    message: `⚔️ 1:1 비무 ${isTargetKo ? 'KO 완승' : '승리'}! ${target.displayName}님을 백약의원으로 실어 보내고 [${lootDesc}]를 빼앗았습니다! (+명성 35)`,
  };
}

/** 백약의원 치료 (본인 특진 퇴원 / 백약곡 의원 무료 왕진 치료 / 동료 청심탕 병문안) */
export function healClinicPatient(state, actor, { targetUserId, mode }, helpers) {
  const now = Date.now();
  const target = state.users[targetUserId || actor.id];
  if (!target) return { ok: false, error: '환자를 찾을 수 없습니다.' };
  if (!target.season.hospitalUntil || target.season.hospitalUntil <= now) {
    return { ok: false, error: '현재 백약의원에 입원 중인 환자가 아닙니다.' };
  }

  // 1. 본인 긴급 특진 퇴원 (350냥)
  if (target.id === actor.id && mode === 'self_discharge') {
    const fee = actor.season.sectId === 'baekyak' ? 0 : 350;
    if (actor.season.silver < fee) return { ok: false, error: `백약의원 긴급 특진비 ${fee}냥이 부족합니다. 무전으로 백약곡 의원을 불러 보세요!` };
    actor.season.silver -= fee;
    actor.season.hospitalUntil = 0;
    actor.season.hospitalReason = '';
    return { ok: true, message: fee ? `긴급 특진비 ${fee}냥을 내고 백약의원에서 즉시 퇴원했습니다!` : '백약곡 자가 비방으로 즉시 퇴원했습니다!' };
  }

  if (target.id === actor.id) {
    return { ok: false, error: '본인은 [긴급 특진 퇴원]이나 [백약 청심탕]을 사용해 주세요.' };
  }

  // 2. 백약곡 소속 의원의 무료 왕진 치료 (의원에게 서버 수임료 180냥 + 명성 +35!)
  if (actor.season.sectId === 'baekyak') {
    if (actor.season.ap < 1) return { ok: false, error: '왕진 치료에는 AP 1이 필요합니다.' };
    actor.season.ap -= 1;
    actor.season.silver += 180;
    actor.season.fame += 35;
    target.season.hospitalUntil = 0;
    target.season.hospitalReason = '';
    helpers.pushDm(state, target.id, {
      fromId: actor.id,
      fromName: actor.displayName,
      fromSect: 'baekyak',
      toName: target.displayName,
      text: `🩺 백약의원 ${actor.displayName} 의원이 정성껏 치료해 즉시 퇴원시켜 주었습니다!`,
    });
    return { ok: true, message: `🩺 ${target.displayName}님을 완벽히 치료해 퇴원시켰습니다! (의원 보수 +180냥 · 명성 +35)` };
  }

  // 3. 일반 유저가 보유한 [백약 청심탕] 1개로 동료 병문안 퇴원!
  if ((actor.season.gear?.baekyak_tonic || 0) < 1) {
    return { ok: false, error: '타인을 퇴원시키려면 백약곡 소속이거나 [백약 청심탕] 1개가 필요합니다.' };
  }
  actor.season.gear.baekyak_tonic -= 1;
  actor.season.fame += 20;
  target.season.hospitalUntil = 0;
  target.season.hospitalReason = '';
  helpers.pushDm(state, target.id, {
    fromId: actor.id,
    fromName: actor.displayName,
    fromSect: actor.season.sectId,
    toName: target.displayName,
    text: `🍵 ${actor.displayName}님이 [백약 청심탕]을 들고 병문안을 와 즉시 퇴원시켜 주었습니다!`,
  });
  return { ok: true, message: `🍵 [백약 청심탕]으로 ${target.displayName}님을 퇴원시켰습니다! (+명성 20)` };
}

/* ==================== ⑦ 심야 항쟁(구역 전면전 15분) & ⑧ 심야 숙청 재판(3분 투표) ==================== */
export function declareTurfWar(state, user, { districtId }, helpers) {
  const n = ensureNoirState(state);
  const now = Date.now();
  const sect = SECT_MAP[user.season.sectId];
  if (!sect || (sect.side !== 'baek' && sect.side !== 'heuk')) {
    return { ok: false, error: '백도 연합 또는 흑도 연합 소속만 심야 항쟁을 선포할 수 있습니다.' };
  }
  if (n.turfWar && n.turfWar.endsAt > now) {
    const mins = Math.ceil((n.turfWar.endsAt - now) / 60000);
    return { ok: false, error: `이미 ${n.turfWar.districtName}에서 심야 항쟁이 진행 중입니다 (${mins}분 남음).` };
  }
  const distMeta = DISTRICT_MAP[districtId];
  if (!distMeta || distMeta.isSanctuary) {
    return { ok: false, error: '중립 성지에는 항쟁을 선포할 수 없습니다.' };
  }
  const isBoss = n.bosses[sect.side] === user.id;
  const cost = isBoss ? 100 : 200;
  if (user.season.silver < cost) {
    return { ok: false, error: `항쟁 선포 군자금 ${cost}냥이 부족합니다.` };
  }
  user.season.silver -= cost;
  n.turfWar = {
    id: makeId('turf'),
    districtId: distMeta.id,
    districtName: distMeta.shortName || distMeta.name,
    startedByName: user.displayName,
    startedSide: sect.side,
    startedAt: now,
    endsAt: now + 15 * 60 * 1000,
    baekKills: 0,
    heukKills: 0,
    participants: { baek: sect.side === 'baek' ? [user.id] : [], heuk: sect.side === 'heuk' ? [user.id] : [] },
  };
  const sideLabel = sect.side === 'baek' ? '백도 연합' : '흑도 연합';
  const msg = `🔥 [심야 항쟁 선포] ${sideLabel} ${user.displayName}, ${distMeta.shortName}에 15분 전면 항쟁 선포! (비무 AP 반값 · 격파 시 점령 -18%)`;
  pushKillFeed(state, { kind: 'turf', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  helpers.addNews(state, {
    category: '항쟁',
    headline: `${distMeta.shortName} 심야 전면 항쟁 선포 — 비무 AP 반값 · 피의 쟁탈전 돌입!`,
    subhead: `${sideLabel} ${user.displayName} 선포 · 15분간 적 격파 시 구역 점령도 -18% 직격`,
    body: `${distMeta.name} 일대에 붉은 신호탄이 올랐다. 양 진영 조직원들이 1:1 비무를 위해 속속 집결하고 있다.`,
    quote: '오늘 밤 이 부두의 주인을 칼끝으로 가린다.',
    quoteBy: user.displayName,
    authorName: '흑야판 속보부',
    authorSect: user.season.sectId,
  });
  return { ok: true, message: `🔥 ${distMeta.shortName}에 15분 심야 항쟁을 선포했습니다! (비무 AP 1로 반값 적용)` };
}

export function startPurgeTrial(state, user, { targetUserId, reason }, helpers) {
  const n = ensureNoirState(state);
  const now = Date.now();
  const sect = SECT_MAP[user.season.sectId];
  if (!sect || (sect.side !== 'baek' && sect.side !== 'heuk')) {
    return { ok: false, error: '백도 연합 또는 흑도 연합 소속만 내부 숙청 재판을 열 수 있습니다.' };
  }
  const existing = n.purgeTrials[sect.side];
  if (existing && existing.endsAt > now) {
    return { ok: false, error: `이미 ${existing.targetName}에 대한 심야 숙청 재판이 진행 중입니다.` };
  }
  const target = state.users[targetUserId];
  if (!target || target.id === user.id || target.banned) {
    return { ok: false, error: '숙청 재판에 회부할 같은 진영 인물을 선택해 주세요.' };
  }
  if (SECT_MAP[target.season.sectId]?.side !== sect.side) {
    return { ok: false, error: '같은 진영 구성원만 내부 숙청 재판에 회부할 수 있습니다.' };
  }
  const cost = 200;
  if (user.season.silver < cost) return { ok: false, error: `숙청 재판 소집비 ${cost}냥이 부족합니다.` };
  user.season.silver -= cost;

  const cleanReason = cleanText(reason || '이중 스파이 및 내부 배신 혐의', 48);
  const trial = {
    id: makeId('purge'),
    side: sect.side,
    targetUserId: target.id,
    targetName: target.displayName,
    targetSect: SECT_MAP[target.season.sectId]?.name || '',
    initiatorId: user.id,
    initiatorName: user.displayName,
    reason: cleanReason,
    startedAt: now,
    endsAt: now + 3 * 60 * 1000,
    yesVotes: [user.id],
    noVotes: [],
  };
  n.purgeTrials[sect.side] = trial;
  const sideLabel = sect.side === 'baek' ? '백도 연합' : '흑도 연합';
  const msg = `⚖️ [${sideLabel} 심야 숙청 재판] ${user.displayName} → ${target.displayName} 회부 ("${cleanReason}") · 3분 실시간 찬반 투표!`;
  pushKillFeed(state, { kind: 'purge', text: msg });
  helpers.addSystemChat(state, sect.side, msg, user.season.sectId);
  helpers.pushDm(state, target.id, {
    fromId: user.id,
    fromName: user.displayName,
    fromSect: user.season.sectId,
    toName: target.displayName,
    text: `⚖️ 내부 숙청 재판에 회부되었습니다! 사유: "${cleanReason}". 3분 안에 진영 무전에서 결백을 호소하세요!`,
  });
  return { ok: true, trial, message: `⚖️ ${target.displayName}님을 3분 실시간 심야 숙청 재판에 회부했습니다!` };
}

function finalizePurgeTrial(state, side, helpers) {
  const n = ensureNoirState(state);
  const trial = n.purgeTrials[side];
  if (!trial) return null;
  n.purgeTrials[side] = null;

  const target = state.users[trial.targetUserId];
  const passed = trial.yesVotes.length > trial.noVotes.length;
  const sideLabel = side === 'baek' ? '백도 연합' : '흑도 연합';

  if (!target || !passed) {
    if (target) target.season.fame += 20;
    const msg = `⚖️ [${sideLabel} 숙청 부결] ${trial.targetName} 무죄 방면! (찬성 ${trial.yesVotes.length} : 반대 ${trial.noVotes.length})`;
    pushKillFeed(state, { kind: 'purge', text: msg });
    helpers.addSystemChat(state, side, msg);
    return { passed: false, msg };
  }

  const confiscated = Math.min(1500, Math.round((target.season.silver || 0) * 0.25));
  target.season.silver = Math.max(0, (target.season.silver || 0) - confiscated);
  target.season.hospitalUntil = Date.now() + 30 * 60 * 1000;
  target.season.hospitalReason = `${sideLabel} 심야 숙청 재판 가결(찬성 ${trial.yesVotes.length}:반대 ${trial.noVotes.length})로 보복 구타 후 백약의원 30분 후송!`;

  const wasRealSpy = Boolean(target.season.isSpy);
  if (wasRealSpy) {
    target.season.isSpy = false;
    target.season.spyForSide = null;
    target.season.spySuspicion = 0;
    for (const vid of trial.yesVotes) {
      const voter = state.users[vid];
      if (voter && !voter.banned) {
        voter.season.silver += 250;
        voter.season.fame += 35;
      }
    }
    const msg = `⚖️ [${sideLabel} 진짜 밀정 숙청 성공!] ${trial.targetName}은 적 스파이였다! 은화 ${confiscated.toLocaleString()}냥 몰수 + 찬성파 전원 포상 250냥!`;
    pushKillFeed(state, { kind: 'purge', text: msg });
    helpers.addSystemChat(state, 'all', msg);
    helpers.addNews(state, {
      category: '숙청',
      headline: `[숙청 적중] ${sideLabel}, 진짜 밀정 ${trial.targetName} 바다에 던졌다!`,
      subhead: `찬성 ${trial.yesVotes.length} : 반대 ${trial.noVotes.length} 가결 — 몰수 ${confiscated.toLocaleString()}냥 & 찬성파 포상`,
      body: `심야 청문회 끝에 이중첩자 ${trial.targetName}의 정체가 만천하에 드러났다.`,
      authorName: '흑야판 정치부',
      authorSect: target.season.sectId,
    });
    return { passed: true, wasRealSpy: true, msg };
  }

  const initUser = state.users[trial.initiatorId];
  if (initUser) initUser.season.fame = Math.max(0, (initUser.season.fame || 0) - 20);
  const hiddenSpy = Object.values(state.users).find((u) => !u.banned && u.season?.isSpy && SECT_MAP[u.season.sectId]?.side === side);
  if (hiddenSpy) hiddenSpy.season.silver += 250;

  const msg = `⚖️ [${sideLabel} 오인 숙청 파문!] ${trial.targetName}은 결백한 동문이었다! 조직 내분 폭발 (찬성 ${trial.yesVotes.length} : 반대 ${trial.noVotes.length})`;
  pushKillFeed(state, { kind: 'purge', text: msg });
  helpers.addSystemChat(state, 'all', msg);
  helpers.addNews(state, {
    category: '내분',
    headline: `[마녀사냥 참사] ${sideLabel}, 무고한 동문 ${trial.targetName} 숙청 — 진짜 밀정은 웃었다!`,
    subhead: `결백한 동문 백약의원 30분 후송 · 발의자 ${trial.initiatorName} 체면 추락`,
    body: `${sideLabel} 내부 숙청 재판이 엉뚱한 희생자를 낳으며 조직 결속력이 크게 흔들리고 있다.`,
    authorName: '흑야판 정치부',
    authorSect: target.season.sectId,
  });
  return { passed: true, wasRealSpy: false, msg };
}

export function votePurgeTrial(state, user, { vote }, helpers) {
  const n = ensureNoirState(state);
  const sect = SECT_MAP[user.season.sectId];
  if (!sect || (sect.side !== 'baek' && sect.side !== 'heuk')) {
    return { ok: false, error: '해당 진영 구성원만 투표할 수 있습니다.' };
  }
  const trial = n.purgeTrials[sect.side];
  if (!trial) return { ok: false, error: '진행 중인 숙청 재판이 없습니다.' };
  if (trial.targetUserId === user.id) {
    return { ok: false, error: '피고인은 자기 숙청 투표에 참여할 수 없습니다. 무전실에서 결백을 호소하세요!' };
  }
  const choice = vote === 'no' ? 'no' : 'yes';
  trial.yesVotes = trial.yesVotes.filter((id) => id !== user.id);
  trial.noVotes = trial.noVotes.filter((id) => id !== user.id);
  if (choice === 'yes') trial.yesVotes.push(user.id);
  else trial.noVotes.push(user.id);

  const totalVotes = trial.yesVotes.length + trial.noVotes.length;
  if (totalVotes >= 3 && trial.yesVotes.length > trial.noVotes.length) {
    const res = finalizePurgeTrial(state, sect.side, helpers);
    return { ok: true, finalized: true, message: res?.msg || '숙청 재판이 가결되어 즉시 집행되었습니다!' };
  }
  if (Date.now() >= trial.endsAt) {
    const res = finalizePurgeTrial(state, sect.side, helpers);
    return { ok: true, finalized: true, message: res?.msg || '숙청 재판이 마감되었습니다.' };
  }
  return {
    ok: true,
    message: `⚖️ 숙청 재판 [${choice === 'yes' ? '찬성(숙청)' : '반대(변호)'}] 투표 완료! (현재 찬성 ${trial.yesVotes.length} : 반대 ${trial.noVotes.length})`,
  };
}

/** 만료된 심야 항쟁·숙청 재판 자동 정산 */
export function settleExpiredNoirEvents(state, helpers) {
  const n = ensureNoirState(state);
  const now = Date.now();
  let changed = false;

  if (n.turfWar && n.turfWar.endsAt <= now) {
    const tw = n.turfWar;
    n.turfWar = null;
    const d = state.districts?.[tw.districtId];
    const winSide = tw.baekKills > tw.heukKills ? 'baek' : tw.heukKills > tw.baekKills ? 'heuk' : (d?.owner === 'heuk' ? 'heuk' : 'baek');
    const winners = tw.participants?.[winSide] || [];
    for (const uid of winners) {
      const u = state.users[uid];
      if (u && !u.banned) {
        u.season.silver += 350;
        u.season.fame += 40;
      }
    }
    const label = winSide === 'baek' ? '백도 연합' : '흑도 연합';
    const msg = `🏁 [항쟁 종료] ${tw.districtName} 심야 항쟁 — ${label} 승리! (백도 ${tw.baekKills}킬 vs 흑도 ${tw.heukKills}킬 · 참전자 배당 +350냥)`;
    pushKillFeed(state, { kind: 'turf', text: msg });
    helpers.addSystemChat(state, 'all', msg);
    changed = true;
  }

  for (const side of ['baek', 'heuk']) {
    if (n.purgeTrials[side] && n.purgeTrials[side].endsAt <= now) {
      finalizePurgeTrial(state, side, helpers);
      changed = true;
    }
  }
  return changed;
}

/** 스냅샷용 공개 느와르 상태 (밀정 신분·블라인드 입찰액은 절대 노출 금지!) */
export function buildPublicNoirSnapshot(state) {
  const n = ensureNoirState(state);
  const now = Date.now();
  const bossObj = (side) => {
    const uid = n.bosses[side];
    const u = uid ? state.users[uid] : null;
    return u && !u.banned ? { userId: u.id, displayName: u.displayName, sectName: SECT_MAP[u.season.sectId]?.name || '' } : null;
  };
  const pubTrial = (t) =>
    t && t.endsAt > now
      ? {
          id: t.id,
          side: t.side,
          targetUserId: t.targetUserId,
          targetName: t.targetName,
          targetSect: t.targetSect,
          initiatorName: t.initiatorName,
          reason: t.reason,
          endsAt: t.endsAt,
          yesCount: t.yesVotes.length,
          noCount: t.noVotes.length,
        }
      : null;
  return {
    bosses: { baek: bossObj('baek'), heuk: bossObj('heuk') },
    rallyDistrict: n.rallyDistrict,
    coups: {
      baek: n.coups.baek ? { count: n.coups.baek.supporters.length, targetBossId: n.coups.baek.targetBossId } : null,
      heuk: n.coups.heuk ? { count: n.coups.heuk.supporters.length, targetBossId: n.coups.heuk.targetBossId } : null,
    },
    turfWar: n.turfWar && n.turfWar.endsAt > now
      ? {
          id: n.turfWar.id,
          districtId: n.turfWar.districtId,
          districtName: n.turfWar.districtName,
          startedByName: n.turfWar.startedByName,
          startedSide: n.turfWar.startedSide,
          endsAt: n.turfWar.endsAt,
          baekKills: n.turfWar.baekKills,
          heukKills: n.turfWar.heukKills,
        }
      : null,
    purgeTrials: {
      baek: pubTrial(n.purgeTrials?.baek),
      heuk: pubTrial(n.purgeTrials?.heuk),
    },
    killFeed: (n.killFeed || []).slice(0, 8),
    bounties: n.bounties.slice(0, 20),
    auction: n.auction
      ? {
          id: n.auction.id,
          round: n.auction.round,
          title: n.auction.title,
          desc: n.auction.desc,
          minBid: n.auction.minBid,
          bidderCount: Object.keys(n.auction.bids || {}).length,
        }
      : null,
  };
}
