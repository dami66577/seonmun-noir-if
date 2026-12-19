/**
 * 선문야사: 흑야 IF — 느와르 패치 2탄 《흑야의 대가》 엔진
 * ⑨ 주식판 큰손 협박장 & 점령 구역 보호비(자릿세) 금고
 * ⑩ 세관 유치장 탈옥 · 호송차 습격 구출 · 유리창 면회/사식
 * ⑪ 암흑가 밀실 의뢰 게시판 (고수익 느와르 미션)
 * ⑫ 작전세력 시세조작 (펌핑/투매) & 전당포·소금사기 자동 수배
 * ⑬ 독배(소금물 밀크티) 러시안 룰렛 & 심야 통금 타임
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import { SECT_MAP, DISTRICT_MAP, DISTRICTS, COMMODITY_MAP, COMMODITIES } from './catalog.js';
import { ensureNoirState, pushKillFeed } from './noirOps.js';

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function cleanText(raw, maxLen = 160) {
  return String(raw ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

const COMBAT_DISTRICTS = DISTRICTS.filter((d) => !d.isSanctuary);

const CONTRACT_TEMPLATES = Object.freeze([
  {
    kind: 'escort',
    title: '심야 밀수선 야간 호위',
    desc: '안개 낀 부두로 들어오는 백당 화물선을 세관 감시망 너머로 안전 호위합니다.',
    apCost: 2,
    silverMin: 380,
    silverMax: 520,
    fameReward: 35,
    heatGain: 8,
    successRate: 0.84,
    gearReward: null,
  },
  {
    kind: 'arson',
    title: '경쟁 진영 보세창고 교란',
    desc: '적대 세력의 부두 창고에 연막탄을 투척해 물류를 마비시키고 영향력을 깎습니다.',
    apCost: 2,
    silverMin: 450,
    silverMax: 620,
    fameReward: 45,
    heatGain: 14,
    successRate: 0.78,
    gearReward: null,
  },
  {
    kind: 'ledger_heist',
    title: '세관장 비리 장부 절취',
    desc: '세관 감시초소 금고에서 비밀 압수 장부를 빼내 암시장에 넘깁니다. (위조 통행증 +1)',
    apCost: 2,
    silverMin: 420,
    silverMax: 580,
    fameReward: 40,
    heatGain: 15,
    successRate: 0.76,
    gearReward: 'forged_pass',
  },
  {
    kind: 'dead_drop',
    title: '심야 밀정 접선 & 암호문 회수',
    desc: '빗속 공중전화 부스 아래 숨겨진 암호 전보를 회수합니다. (도청 보고서 +1)',
    apCost: 2,
    silverMin: 360,
    silverMax: 490,
    fameReward: 35,
    heatGain: 6,
    successRate: 0.86,
    gearReward: 'wiretap_report',
  },
]);

export function ensureNoirV2State(state) {
  const n = ensureNoirState(state);
  if (!Array.isArray(n.extortions)) n.extortions = [];
  if (!n.racketVault || typeof n.racketVault !== 'object') n.racketVault = { baek: 0, heuk: 0 };
  if (typeof n.racketVault.baek !== 'number') n.racketVault.baek = 0;
  if (typeof n.racketVault.heuk !== 'number') n.racketVault.heuk = 0;
  if (!Array.isArray(n.contracts)) n.contracts = [];
  if (n.roulette === undefined) n.roulette = null;
  if (!n.extortCooldowns || typeof n.extortCooldowns !== 'object') n.extortCooldowns = {};
  if (!n.jailBreakCooldowns || typeof n.jailBreakCooldowns !== 'object') n.jailBreakCooldowns = {};
  if (!n.jailVisitCooldowns || typeof n.jailVisitCooldowns !== 'object') n.jailVisitCooldowns = {};
  if (!n.manipulationCooldowns || typeof n.manipulationCooldowns !== 'object') n.manipulationCooldowns = {};
  if (typeof n.lastGlobalManipulationAt !== 'number') n.lastGlobalManipulationAt = 0;
  if (n.contracts.length === 0) {
    refreshUnderworldContracts(state, true);
  }
  return n;
}

/** 심야 통금 타임(느와르 타임) 판정: KST 22:00~03:59 또는 야간 통금 시나리오 또는 항쟁 중 */
export function isNoirCurfewActive(state) {
  const now = Date.now();
  const kstHour = new Date(now + 9 * 3600 * 1000).getUTCHours();
  const isLateNight = kstHour >= 22 || kstHour < 4;
  const isCurfewScenario = state?.season?.scenarioId === 'curfew_harbor';
  const hasTurfWar = Boolean(state?.noir?.turfWar && state.noir.turfWar.endsAt > now);
  return isLateNight || isCurfewScenario || hasTurfWar;
}

/** 자동 현상수배 등록 (전당포 연체 사채 추심 · 소금사기 적발 · 탈옥 수배) */
export function addAutoBounty(state, targetUser, amount, reason, posterName, helpers) {
  const n = ensureNoirV2State(state);
  if (!targetUser || targetUser.banned) return null;
  const bountyAmt = Math.max(200, Math.round(amount));
  let b = n.bounties.find((x) => x.targetUserId === targetUser.id);
  if (b) {
    b.amount += bountyAmt;
    b.reason = cleanText(reason, 44) || b.reason;
    b.posters.push({ userId: 'system', name: posterName, amount: bountyAmt });
  } else {
    b = {
      id: makeId('bty'),
      targetUserId: targetUser.id,
      targetName: targetUser.displayName,
      targetSect: SECT_MAP[targetUser.season?.sectId]?.name || '',
      amount: bountyAmt,
      reason: cleanText(reason, 44),
      posters: [{ userId: 'system', name: posterName, amount: bountyAmt }],
      createdAt: Date.now(),
    };
    n.bounties.unshift(b);
  }
  const msg = `🎯 [자동 수배] ${posterName} → ${targetUser.displayName} 현상금 +${bountyAmt.toLocaleString()}냥 ("${b.reason}")`;
  pushKillFeed(state, { kind: 'bounty', text: msg });
  helpers?.addSystemChat?.(state, 'all', msg);
  return b;
}

/* ==================== ⑨ 주식판 큰손 협박장 & 점령 구역 보호비 ==================== */
export function sendExtortion(state, user, { targetUserId, reason }, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 협박장을 보낼 수 없습니다.' };
  }
  const lastAt = n.extortCooldowns[user.id] || 0;
  if (now - lastAt < 10 * 60 * 1000) {
    const waitMin = Math.ceil((10 * 60 * 1000 - (now - lastAt)) / 60000);
    return { ok: false, error: `협박장 발송은 10분마다 가능합니다 (${waitMin}분 남음).` };
  }
  const target = state.users[targetUserId];
  if (!target || target.id === user.id || target.banned) {
    return { ok: false, error: '협박할 대상을 올바르게 선택해 주세요.' };
  }
  if ((target.season?.silver || 0) < 1200) {
    return { ok: false, error: '보유 은화 1,200냥 이상인 부두 큰손에게만 협박장을 보낼 수 있습니다.' };
  }
  const dup = n.extortions.find((e) => e.toId === target.id && e.expiresAt > now);
  if (dup) {
    return { ok: false, error: `${target.displayName}님은 이미 다른 협박장을 처리 중입니다.` };
  }
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };
  if (user.season.silver < 100) return { ok: false, error: '뒷조사·협박장 제작비 100냥이 부족합니다.' };

  user.season.ap -= 2;
  user.season.silver -= 100;
  user.season.heat = clamp((user.season.heat || 0) + 8, 0, 100);
  n.extortCooldowns[user.id] = now;

  const demand = clamp(Math.round(target.season.silver * 0.12), 300, 5000);
  const cleanReason = cleanText(reason || '낙하가 거래소 비밀 장부 사본 확보 — 입막음 떡값 요구', 56);
  const ext = {
    id: makeId('ext'),
    fromId: user.id,
    fromName: user.displayName,
    fromSect: SECT_MAP[user.season.sectId]?.name || '',
    toId: target.id,
    toName: target.displayName,
    amount: demand,
    reason: cleanReason,
    createdAt: now,
    expiresAt: now + 15 * 60 * 1000,
  };
  n.extortions.unshift(ext);

  helpers.pushDm(state, target.id, {
    fromId: user.id,
    fromName: user.displayName,
    fromSect: user.season.sectId,
    toName: target.displayName,
    text: `✉️ [협박장 도착] 요구액 ${demand.toLocaleString()}냥 · "${cleanReason}" — 15분 안에 상납하거나 거절(맞불)하세요!`,
  });
  const kf = `✉️ [협박장] ${user.displayName} → 큰손 ${target.displayName}에게 입막음 ${demand.toLocaleString()}냥 요구!`;
  pushKillFeed(state, { kind: 'extort', text: kf });
  helpers.addSystemChat(state, 'all', kf, user.season.sectId);

  return {
    ok: true,
    extortion: ext,
    message: `✉️ ${target.displayName}님에게 ${demand.toLocaleString()}냥 협박장을 발송했습니다! (15분 내 응답 대기)`,
  };
}

function resolveExtortionInternal(state, ext, accept, helpers, isAutoTimeout = false) {
  const n = ensureNoirV2State(state);
  n.extortions = n.extortions.filter((e) => e.id !== ext.id);
  const sender = state.users[ext.fromId];
  const target = state.users[ext.toId];
  if (!target) return { ok: false, error: '협박 대상을 찾을 수 없습니다.' };

  if (accept) {
    const pay = Math.min(target.season.silver || 0, ext.amount);
    target.season.silver = Math.max(0, (target.season.silver || 0) - pay);
    if (sender && !sender.banned) {
      sender.season.silver += pay;
      sender.season.fame += 15;
      sender.season.heat = clamp((sender.season.heat || 0) + 6, 0, 100);
    }
    const msg = `💼 [협박 상납] ${target.displayName}, ${ext.fromName}에게 입막음 ${pay.toLocaleString()}냥 조용히 상납`;
    pushKillFeed(state, { kind: 'extort', text: msg });
    helpers.addSystemChat(state, 'all', msg);
    if (sender) {
      helpers.pushDm(state, sender.id, {
        fromId: target.id,
        fromName: target.displayName,
        fromSect: target.season.sectId,
        toName: sender.displayName,
        text: `💼 협박장 입막음 ${pay.toLocaleString()}냥이 무사히 입금되었습니다.`,
      });
    }
    return { ok: true, message: `💼 ${ext.fromName}님에게 입막음 ${pay.toLocaleString()}냥을 건네고 조용히 덮었습니다.` };
  }

  // 거절 & 맞불: 흑야판 비리 폭로 + 세관 주의도 +25% + 피의 빚 복수권 부여!
  target.season.heat = clamp((target.season.heat || 0) + 25, 0, 100);
  target.season.fame = Math.max(0, (target.season.fame || 0) - 15);
  if (!target.season.bloodDebts || typeof target.season.bloodDebts !== 'object') target.season.bloodDebts = {};
  if (sender && !sender.banned) {
    target.season.bloodDebts[sender.id] = {
      attackerName: sender.displayName,
      expiresAt: Date.now() + 2 * 3600 * 1000,
    };
  }
  const msg = `🔥 [협박 거부·폭로] ${target.displayName}, ${ext.fromName}의 협박 ${isAutoTimeout ? '무시' : '거절'}! 흑야판 비리 폭로 (주의도 +25% · 혈채 발동)`;
  pushKillFeed(state, { kind: 'extort', text: msg });
  helpers.addSystemChat(state, 'all', msg);
  helpers.addNews(state, {
    category: '폭로',
    headline: formatKr('[비리 폭로] {target}, {sender} 협박 거절 끝 비밀 장부 공개!', {
      target: target.displayName,
      sender: ext.fromName,
    }),
    subhead: `세관 주의도 +25% 급등 · 양측 2시간 피의 빚(혈채) 복수전 돌입`,
    body: formatKr('{sender|이/가} 들이민 협박장을 {target|이/가} 찢어버리며 부두 전체가 발칵 뒤집혔다. ("{reason}")', {
      sender: ext.fromName,
      target: target.displayName,
      reason: ext.reason,
    }),
    authorName: '흑야판 사회부',
    authorSect: target.season.sectId,
  });
  return {
    ok: true,
    message: `🔥 협박을 거절했습니다! 흑야판에 비리가 폭로되어 세관 주의도 +25%가 올랐지만, ${ext.fromName}님에 대한 [피의 빚 복수권]을 획득했습니다!`,
  };
}

export function respondExtortion(state, user, { extortionId, accept }, helpers) {
  const n = ensureNoirV2State(state);
  const ext = n.extortions.find((e) => e.id === extortionId && e.toId === user.id);
  if (!ext) return { ok: false, error: '해당 협박장을 찾을 수 없거나 이미 처리되었습니다.' };
  return resolveExtortionInternal(state, ext, Boolean(accept), helpers, false);
}

/** 진영 보스 보호비(자릿세) 금고 수금 */
export function collectRacketVault(state, user, helpers) {
  const n = ensureNoirV2State(state);
  const sect = SECT_MAP[user.season.sectId];
  if (!sect || (sect.side !== 'baek' && sect.side !== 'heuk')) {
    return { ok: false, error: '백도 연합 또는 흑도 연합 소속만 보호비 금고를 수금할 수 있습니다.' };
  }
  if (n.bosses[sect.side] !== user.id) {
    return { ok: false, error: '진영 보스만 점령 구역 보호비 금고를 수금할 수 있습니다.' };
  }
  const total = Math.floor(n.racketVault[sect.side] || 0);
  if (total < 100) {
    return { ok: false, error: `보호비 금고에 최소 100냥 이상 쌓여야 수금할 수 있습니다 (현재 ${total}냥).` };
  }
  n.racketVault[sect.side] = 0;

  const bossShare = Math.round(total * 0.5);
  const crewPool = total - bossShare;
  user.season.silver += bossShare;
  user.season.fame += 20;

  const crew = Object.values(state.users).filter(
    (u) => !u.banned && u.id !== user.id && SECT_MAP[u.season?.sectId]?.side === sect.side
  );
  let perCrew = 0;
  if (crew.length > 0 && crewPool > 0) {
    perCrew = Math.max(10, Math.floor(crewPool / crew.length));
    for (const m of crew) {
      m.season.silver += perCrew;
    }
  } else {
    user.season.silver += crewPool;
  }

  const sideLabel = sect.side === 'baek' ? '백도 연합' : '흑도 연합';
  const msg = `💰 [${sideLabel} 보호비 수금] 보스 ${user.displayName}, 점령 부두 자릿세 ${total.toLocaleString()}냥 수금! (조직원 ${crew.length}명 배당 ${perCrew.toLocaleString()}냥)`;
  pushKillFeed(state, { kind: 'racket', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    message: `💰 점령 구역 보호비 ${total.toLocaleString()}냥을 수금했습니다! (보스 몫 ${bossShare.toLocaleString()}냥 · 조직원 배당 ${perCrew.toLocaleString()}냥)`,
  };
}

/* ==================== ⑩ 세관 유치장 탈옥 · 호송차 습격 · 면회/사식 ==================== */
export function attemptJailBreakout(state, user, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (!user.season.detainedUntil || user.season.detainedUntil <= now) {
    return { ok: false, error: '현재 유치장에 수감 중이 아닙니다.' };
  }
  const lastAt = n.jailBreakCooldowns[user.id] || 0;
  if (now - lastAt < 10 * 60 * 1000) {
    const waitMin = Math.ceil((10 * 60 * 1000 - (now - lastAt)) / 60000);
    return { ok: false, error: `탈옥 재시도는 10분마다 가능합니다 (${waitMin}분 남음).` };
  }
  if (user.season.ap < 2) return { ok: false, error: '탈옥 시도에는 행동력(AP) 2가 필요합니다.' };
  if (user.season.silver < 150) return { ok: false, error: '간수 매수·철창 도구비 150냥이 부족합니다.' };

  user.season.ap -= 2;
  user.season.silver -= 150;
  n.jailBreakCooldowns[user.id] = now;

  const sect = SECT_MAP[user.season.sectId];
  const stealthBonus = sect && (sect.id === 'eunwol' || sect.id === 'cheongong' || sect.side === 'heuk') ? 0.12 : 0;
  const successChance = 0.55 + stealthBonus;

  if (Math.random() < successChance) {
    user.season.detainedUntil = 0;
    user.season.detainReason = '';
    user.season.bailAmount = 0;
    user.season.heat = clamp((user.season.heat || 0) + 20, 0, 100);
    user.season.fame += 45;
    addAutoBounty(state, user, 250, '세관 유치장 야밤 탈옥 도주', '부두 세관본부', helpers);
    const msg = `🚨 [유치장 탈옥!] ${user.displayName}, 빗속에 세관 유치장 철창을 뜯고 야밤 탈주 성공! (세관 현상금 250냥)`;
    pushKillFeed(state, { kind: 'jailbreak', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    helpers.addNews(state, {
      category: '탈옥',
      headline: formatKr('[긴급 속보] {name}, 세관 유치장 철창 뜯고 야밤 탈옥!', { name: user.displayName }),
      subhead: `세관본부 발칵 · 즉각 현상금 250냥 수배령 발동`,
      body: formatKr('{name|이/가} 간수의 눈을 피해 배수구로 빠져나가며 제0부두 전역에 사이렌이 울려 퍼졌다.', {
        name: user.displayName,
      }),
      quote: '철창이 낡았더군. 영수증은 내일 보내지.',
      quoteBy: user.displayName,
      authorName: '흑야판 사건부',
      authorSect: user.season.sectId,
    });
    return {
      ok: true,
      escaped: true,
      message: '🚨 탈옥 성공! 빗속으로 몸을 던져 즉시 석방되었습니다! (명성 +45 · 주의도 +20 · 세관 수배 250냥)',
    };
  }

  user.season.detainedUntil += 10 * 60 * 1000;
  user.season.heat = clamp((user.season.heat || 0) + 10, 0, 100);
  const msg = `🚔 [탈옥 미수] ${user.displayName}, 숟가락으로 철창 뜯다 간수에게 딱 걸려 형기 +10분 연장!`;
  pushKillFeed(state, { kind: 'jailbreak', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    escaped: false,
    message: '🚔 탈옥 실패! 순찰 간수에게 들켜 유치장 수감 시간이 10분 연장되었습니다.',
  };
}

export function ambushConvoyRescue(state, rescuer, { targetUserId }, helpers) {
  const now = Date.now();
  if (rescuer.season.detainedUntil > now || rescuer.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 호송차 습격을 할 수 없습니다.' };
  }
  const target = state.users[targetUserId];
  if (!target || target.id === rescuer.id || target.banned) {
    return { ok: false, error: '구출할 수감자를 찾을 수 없습니다.' };
  }
  if (!target.season.detainedUntil || target.season.detainedUntil <= now) {
    return { ok: false, error: '해당 인물은 이미 석방된 상태입니다.' };
  }
  if (rescuer.season.ap < 3) return { ok: false, error: '호송차 습격에는 행동력(AP) 3이 필요합니다.' };
  if (rescuer.season.silver < 120) return { ok: false, error: '연막탄·차량 준비비 120냥이 부족합니다.' };

  rescuer.season.ap -= 3;
  rescuer.season.silver -= 120;

  const isBrother = rescuer.season.bloodBrotherId === target.id;
  const sameSide = SECT_MAP[rescuer.season.sectId]?.side === SECT_MAP[target.season.sectId]?.side;
  const chance = isBrother ? 0.78 : sameSide ? 0.68 : 0.58;

  if (Math.random() < chance) {
    target.season.detainedUntil = 0;
    target.season.detainReason = '';
    target.season.bailAmount = 0;
    rescuer.season.silver += 180;
    rescuer.season.fame += 50;
    rescuer.season.heat = clamp((rescuer.season.heat || 0) + 18, 0, 100);
    const msg = `💥 [호송차 습격 성공!] ${rescuer.displayName}, 세관 호송차를 가로막고 ${target.displayName} 전격 탈환!`;
    pushKillFeed(state, { kind: 'jailbreak', text: msg });
    helpers.addSystemChat(state, 'all', msg, rescuer.season.sectId);
    helpers.addNews(state, {
      category: '습격',
      headline: formatKr('[충격] {rescuer}, 세관 호송차 전복시키고 {target} 전격 탈환!', {
        rescuer: rescuer.displayName,
        target: target.displayName,
      }),
      subhead: `제0부두 외곽 도로 아수라장 · 의리의 구출극에 뒷골목 환호`,
      body: formatKr('{rescuer|이/가} 연막탄을 터뜨려 세관 호송차를 멈춰 세운 뒤 {target|을/를} 데리고 안개 속으로 사라졌다.', {
        rescuer: rescuer.displayName,
        target: target.displayName,
      }),
      authorName: '흑야판 사건부',
      authorSect: rescuer.season.sectId,
    });
    helpers.pushDm(state, target.id, {
      fromId: rescuer.id,
      fromName: rescuer.displayName,
      fromSect: rescuer.season.sectId,
      toName: target.displayName,
      text: `💥 ${rescuer.displayName}님이 세관 호송차를 습격해 당신을 구출했습니다!`,
    });
    return {
      ok: true,
      rescued: true,
      message: `💥 호송차 습격 대성공! ${target.displayName}님을 탈환했습니다! (전리품 180냥 · 명성 +50 · 주의도 +18)`,
    };
  }

  rescuer.season.heat = clamp((rescuer.season.heat || 0) + 20, 0, 100);
  rescuer.season.hospitalUntil = now + 15 * 60 * 1000;
  rescuer.season.hospitalReason = `${target.displayName} 구출용 세관 호송차 습격 실패 — 경비대 반격으로 백약의원 15분 입원!`;
  const msg = `🚑 [호송차 습격 실패] ${rescuer.displayName}, ${target.displayName} 구출 시도 중 경비대 반격으로 백약의원 15분 후송!`;
  pushKillFeed(state, { kind: 'jailbreak', text: msg });
  helpers.addSystemChat(state, 'all', msg, rescuer.season.sectId);
  return {
    ok: true,
    rescued: false,
    message: '🚑 호송차 습격 실패! 세관 경비대의 반격에 부상을 입고 백약의원으로 15분 후송되었습니다.',
  };
}

export function visitDetainee(state, visitor, { targetUserId, note }, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (visitor.season.detainedUntil > now) {
    return { ok: false, error: '수감 중에는 다른 수감자를 면회할 수 없습니다.' };
  }
  const target = state.users[targetUserId];
  if (!target || target.id === visitor.id || target.banned) {
    return { ok: false, error: '면회할 수감자를 찾을 수 없습니다.' };
  }
  if (!target.season.detainedUntil || target.season.detainedUntil <= now) {
    return { ok: false, error: '해당 인물은 현재 유치장에 있지 않습니다.' };
  }
  const cdKey = `${visitor.id}:${target.id}`;
  const lastAt = n.jailVisitCooldowns[cdKey] || 0;
  if (now - lastAt < 5 * 60 * 1000) {
    return { ok: false, error: '같은 수감자 면회·사식은 5분마다 가능합니다.' };
  }
  if (visitor.season.silver < 80) return { ok: false, error: '사식(따뜻한 밀크티·두부) 비용 80냥이 부족합니다.' };

  visitor.season.silver -= 80;
  visitor.season.fame += 12;
  n.jailVisitCooldowns[cdKey] = now;
  target.season.detainedUntil = Math.max(now, target.season.detainedUntil - 5 * 60 * 1000);

  const cleanNote = cleanText(note || '버텨라. 밖에서 곧 빼내줄 테니.', 80);
  helpers.pushDm(state, target.id, {
    fromId: visitor.id,
    fromName: visitor.displayName,
    fromSect: visitor.season.sectId,
    toName: target.displayName,
    text: `🪟 [유치장 면회·사식] 유리창 너머로 "${cleanNote}" (형기 5분 단축!)`,
  });
  helpers.addSystemChat(
    state,
    'all',
    `🪟 [유치장 면회실] ${visitor.displayName} → ${target.displayName}에게 사식 전달: "${cleanNote}" (형기 -5분)`,
    visitor.season.sectId
  );
  return {
    ok: true,
    message: `🪟 ${target.displayName}님께 유리창 너머로 사식과 쪽지를 전했습니다! (수감 시간 5분 단축 · 명성 +12)`,
  };
}

/* ==================== ⑪ 암흑가 밀실 의뢰 게시판 ==================== */
export function refreshUnderworldContracts(state, force = false) {
  const n = ensureNoirState(state);
  const now = Date.now();
  if (!Array.isArray(n.contracts)) n.contracts = [];
  if (!force) {
    n.contracts = n.contracts.filter((c) => c.expiresAt > now && c.slotsLeft > 0);
  } else {
    n.contracts = [];
  }
  let changed = false;
  while (n.contracts.length < 3) {
    const usedKinds = new Set(n.contracts.map((c) => c.kind));
    const pool = CONTRACT_TEMPLATES.filter((t) => !usedKinds.has(t.kind));
    const tpl = (pool.length ? pool : CONTRACT_TEMPLATES)[randInt(0, (pool.length ? pool : CONTRACT_TEMPLATES).length - 1)];
    const dist = COMBAT_DISTRICTS[randInt(0, COMBAT_DISTRICTS.length - 1)];
    n.contracts.push({
      id: makeId('job'),
      kind: tpl.kind,
      title: `${dist.shortName} · ${tpl.title}`,
      desc: tpl.desc,
      districtId: dist.id,
      districtName: dist.shortName,
      apCost: tpl.apCost,
      silverMin: tpl.silverMin,
      silverMax: tpl.silverMax,
      fameReward: tpl.fameReward,
      heatGain: tpl.heatGain,
      successRate: tpl.successRate,
      gearReward: tpl.gearReward,
      slotsLeft: 2,
      completedBy: [],
      expiresAt: now + 45 * 60 * 1000,
    });
    changed = true;
  }
  return changed;
}

export function executeUnderworldContract(state, user, { contractId }, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 암흑가 의뢰를 수행할 수 없습니다.' };
  }
  const job = n.contracts.find((c) => c.id === contractId && c.expiresAt > now && c.slotsLeft > 0);
  if (!job) return { ok: false, error: '이미 마감되었거나 만료된 암흑가 의뢰입니다.' };
  if (job.completedBy.includes(user.id)) {
    return { ok: false, error: '이미 이 의뢰를 수행했습니다. 다른 밀실 의뢰를 확인해 주세요.' };
  }
  if (user.season.ap < job.apCost) {
    return { ok: false, error: `행동력(AP)이 ${job.apCost} 필요합니다.` };
  }

  user.season.ap -= job.apCost;
  job.completedBy.push(user.id);
  job.slotsLeft = Math.max(0, job.slotsLeft - 1);

  const curfewBonus = isNoirCurfewActive(state) ? 1.2 : 1.0;
  const onSiteBonus = user.season.currentDistrictId === job.districtId ? 0.08 : 0;
  const succeeded = Math.random() < Math.min(0.95, job.successRate + onSiteBonus);

  if (succeeded) {
    const rawSilver = randInt(job.silverMin, job.silverMax);
    const silver = Math.round(rawSilver * curfewBonus);
    user.season.silver += silver;
    user.season.fame += job.fameReward;
    user.season.heat = clamp((user.season.heat || 0) + job.heatGain, 0, 100);
    let extraTxt = '';
    if (job.gearReward) {
      user.season.gear[job.gearReward] = (user.season.gear[job.gearReward] || 0) + 1;
      extraTxt = job.gearReward === 'forged_pass' ? ' + 위조 통행증 1장' : ' + 도청 보고서 1장';
    }
    if (job.kind === 'arson' && state.districts?.[job.districtId]) {
      const d = state.districts[job.districtId];
      const mySide = SECT_MAP[user.season.sectId]?.side;
      if (d.owner !== mySide) {
        d.control = Math.max(20, (d.control || 50) - 12);
        extraTxt += ` · ${job.districtName} 적 점령 -12%`;
      }
    }
    const curfewTxt = curfewBonus > 1 ? ' (🌙 심야 통금 +20%!)' : '';
    const msg = `🕶️ [암흑가 의뢰 완수] ${user.displayName}, 「${job.title}」 성공! (+${silver.toLocaleString()}냥${extraTxt})`;
    pushKillFeed(state, { kind: 'contract', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    if (job.slotsLeft <= 0) refreshUnderworldContracts(state, false);
    return {
      ok: true,
      succeeded: true,
      message: `🕶️ 암흑가 의뢰 「${job.title}」 완수! 보수 ${silver.toLocaleString()}냥 · 명성 +${job.fameReward}${extraTxt}${curfewTxt}`,
    };
  }

  user.season.heat = clamp((user.season.heat || 0) + job.heatGain + 8, 0, 100);
  const consolation = 80;
  user.season.silver += consolation;
  if (job.slotsLeft <= 0) refreshUnderworldContracts(state, false);
  return {
    ok: true,
    succeeded: false,
    message: `⚠️ 「${job.title}」 도중 세관 순찰대와 조우해 철수했습니다! (입막음 경비 ${consolation}냥 · 주의도 +${job.heatGain + 8})`,
  };
}

/* ==================== ⑫ 작전세력 시세조작 (주식판 느와르화) ==================== */
export function manipulateMarket(state, user, { commodityId, direction }, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 작전세력을 동원할 수 없습니다.' };
  }
  const item = COMMODITY_MAP[commodityId];
  if (!item) return { ok: false, error: '조작할 품목을 선택해 주세요.' };
  const dir = direction === 'dump' ? 'dump' : 'pump';

  if (now - n.lastGlobalManipulationAt < 5 * 60 * 1000) {
    const waitMin = Math.ceil((5 * 60 * 1000 - (now - n.lastGlobalManipulationAt)) / 60000);
    return { ok: false, error: `낙하가 거래소가 방금 작전세력 개입으로 출렁였습니다 (${waitMin}분 후 재가동 가능).` };
  }
  const myLast = n.manipulationCooldowns[user.id] || 0;
  if (now - myLast < 12 * 60 * 1000) {
    const waitMin = Math.ceil((12 * 60 * 1000 - (now - myLast)) / 60000);
    return { ok: false, error: `개인 작전세력 동원은 12분마다 가능합니다 (${waitMin}분 남음).` };
  }
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };
  const cost = 350;
  if (user.season.silver < cost) return { ok: false, error: `작전세력 작업비 ${cost}냥이 부족합니다.` };

  user.season.ap -= 2;
  user.season.silver -= cost;
  user.season.heat = clamp((user.season.heat || 0) + 18, 0, 100);
  user.season.fame += 25;
  n.lastGlobalManipulationAt = now;
  n.manipulationCooldowns[user.id] = now;

  const curPrice = state.market.prices[commodityId] || item.basePrice;
  const pct = randInt(18, 28) / 100;
  const rawNext = dir === 'pump' ? Math.round(curPrice * (1 + pct)) : Math.round(curPrice * (1 - pct));
  const nextPrice = clamp(rawNext, item.minPrice, item.maxPrice);
  const delta = nextPrice - curPrice;
  state.market.prices[commodityId] = nextPrice;
  state.market.trends[commodityId] = delta;
  state.market.tick = (state.market.tick || 1) + 1;
  state.market.updatedAt = now;
  if (Array.isArray(state.market.history)) {
    state.market.history.push({ tick: state.market.tick, round: state.market.round, prices: { ...state.market.prices } });
    if (state.market.history.length > 24) state.market.history.shift();
  }

  const actionLabel = dir === 'pump' ? '작전 매집 폭등 📈' : '악재 찌라시 투매 폭락 📉';
  if (Array.isArray(state.market.rumors)) {
    state.market.rumors.unshift({
      id: makeId('rmr'),
      text: `[작전세력 긴급] 낙하가 큰손들이 ${item.name}에 ${actionLabel}을 감행했다! (${curPrice}→${nextPrice}냥)`,
      truthful: true,
    });
    if (state.market.rumors.length > 6) state.market.rumors.length = 6;
  }

  const msg = `📊 [작전세력 개입!] ${item.name} ${actionLabel} (${curPrice}→${nextPrice}냥 · 세관 감시망 경보!)`;
  pushKillFeed(state, { kind: 'market', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  helpers.addNews(state, {
    category: '작전',
    headline: `낙하가 작전세력 개입! ${item.name} 순식간에 ${delta >= 0 ? `+${delta}` : delta}냥 급변동`,
    subhead: `익명의 흑막 자금 유입 포착 · 개미 밀수꾼들 비명`,
    body: `심야 낙하가 거래판에 정체불명의 대량 주문이 쏟아지며 ${item.name} 시세가 ${curPrice.toLocaleString()}냥에서 ${nextPrice.toLocaleString()}냥으로 요동쳤다.`,
    authorName: '흑야판 금융부',
    authorSect: 'jaha',
  });

  return {
    ok: true,
    nextPrice,
    delta,
    message: `📊 작전세력 투입 완료! ${item.name} 시세가 ${curPrice}냥 → ${nextPrice}냥 (${delta >= 0 ? `+${delta}` : delta}냥)으로 급변동했습니다!`,
  };
}

/* ==================== ⑬ 독배(소금물 밀크티) 러시안 룰렛 ==================== */
export function startSaltRoulette(state, user, { ante }, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 독배 룰렛 판을 열 수 없습니다.' };
  }
  if (n.roulette) {
    return { ok: false, error: '이미 진행 중인 독배(소금물 밀크티) 룰렛 판이 있습니다. 직접 한 잔 마셔보세요!' };
  }
  const stake = Math.floor(Number(ante) || 300);
  if (!Number.isFinite(stake) || stake < 100 || stake > 5000) {
    return { ok: false, error: '판돈은 100~5,000냥 사이로 설정해 주세요.' };
  }
  if (user.season.silver < stake) {
    return { ok: false, error: `초기 판돈 ${stake.toLocaleString()}냥이 부족합니다.` };
  }

  user.season.silver -= stake;
  n.roulette = {
    id: makeId('rlt'),
    hostId: user.id,
    hostName: user.displayName,
    ante: stake,
    pot: stake,
    chamberSize: 6,
    poisonIndex: randInt(0, 5), // 절대 공개 스냅샷에 노출하지 않음!
    currentCup: 0,
    survivors: [{ userId: user.id, displayName: user.displayName }],
    history: [`${user.displayName}님이 판돈 ${stake.toLocaleString()}냥을 걸고 6잔의 밀크티를 늘어놓았다.`],
    startedAt: now,
  };

  const msg = `🍵 [독배 룰렛 개장] ${user.displayName}, 소금물 밀크티 6잔 룰렛 오픈! (판돈 ${stake.toLocaleString()}냥 · 1잔은 극강의 김장 소금물!)`;
  pushKillFeed(state, { kind: 'roulette', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    message: `🍵 6잔의 밀크티 중 1잔에 김장 소금물을 탔습니다! (판돈 ${stake.toLocaleString()}냥 · 첫 잔부터 도전 가능)`,
  };
}

export function pullSaltRoulette(state, user, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 독배 룰렛에 참여할 수 없습니다.' };
  }
  const r = n.roulette;
  if (!r) return { ok: false, error: '현재 열려 있는 독배 룰렛 판이 없습니다.' };
  if (user.season.silver < r.ante) {
    return { ok: false, error: `참가 판돈 ${r.ante.toLocaleString()}냥이 부족합니다.` };
  }

  user.season.silver -= r.ante;
  r.pot += r.ante;
  const cupIdx = r.currentCup;
  r.currentCup += 1;
  const cupNum = cupIdx + 1;

  if (cupIdx === r.poisonIndex) {
    // ☠️ 독배 당첨! 생존자(당첨자 제외)에게 판돈 분배 + 당첨자 백약의원 10분 입원
    const winners = r.survivors.filter((s) => s.userId !== user.id);
    const uniqueWinnerIds = [...new Set(winners.map((w) => w.userId))];
    let payoutNote = '';
    if (uniqueWinnerIds.length > 0) {
      const share = Math.floor(r.pot / uniqueWinnerIds.length);
      for (const wid of uniqueWinnerIds) {
        const wu = state.users[wid];
        if (wu && !wu.banned) {
          wu.season.silver += share;
          wu.season.fame += 20;
        }
      }
      payoutNote = `생존자 ${uniqueWinnerIds.length}명 각 ${share.toLocaleString()}냥 배당!`;
    } else {
      // 혼자 다 마시다 걸렸으면 판돈 절반만 회수 (나머지는 뒷골목 주점 팁)
      const refund = Math.floor(r.pot * 0.5);
      user.season.silver += refund;
      payoutNote = `단독 도전 폭발 — 판돈 절반(${refund.toLocaleString()}냥)만 겨우 챙김`;
    }

    user.season.hospitalUntil = now + 10 * 60 * 1000;
    user.season.hospitalReason = `독배 룰렛 ${cupNum}번째 잔에서 극강의 김장 소금물 원샷! 짠맛 쇼크로 백약의원 10분 입원`;
    const potTotal = r.pot;
    n.roulette = null;

    const msg = `☠️ [독배 폭발!] ${user.displayName}, ${cupNum}/6번째 잔 김장 소금물 원샷! 백약의원 10분 후송 · ${payoutNote}`;
    pushKillFeed(state, { kind: 'roulette', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    helpers.addNews(state, {
      category: '독배',
      headline: formatKr('[소금물 쇼크] {name}, 심야 독배 룰렛 {cup}번째 잔 원샷 후 쓰러져!', {
        name: user.displayName,
        cup: cupNum,
      }),
      subhead: `총 판돈 ${potTotal.toLocaleString()}냥 정산 · ${payoutNote}`,
      body: formatKr('뒷골목 밀실에서 벌어진 6잔 밀크티 러시안 룰렛에서 {name|이/가} 정통으로 김장 소금물을 들이켰다.', {
        name: user.displayName,
      }),
      authorName: '흑야판 야화부',
      authorSect: user.season.sectId,
    });
    return {
      ok: true,
      poisoned: true,
      message: `☠️ 크악!! ${cupNum}번째 잔이 김장 소금물이었다! 짠맛 쇼크로 백약의원 10분 입원! (${payoutNote})`,
    };
  }

  // 안전 통과!
  if (!r.survivors.some((s) => s.userId === user.id)) {
    r.survivors.push({ userId: user.id, displayName: user.displayName });
  }
  user.season.fame += 12;
  const remain = r.chamberSize - r.currentCup;
  r.history.unshift(`${cupNum}번 잔: ${user.displayName} 생존! (달콤한 밀크티 · 남은 잔 ${remain}개 · 판돈 ${r.pot.toLocaleString()}냥)`);
  if (r.history.length > 6) r.history.length = 6;

  const msg = `🍵 [독배 생존 ${cupNum}/6] ${user.displayName}, 밀크티 원샷 생존! (현재 판돈 ${r.pot.toLocaleString()}냥 · 다음 잔 독배 확률 ${Math.round(100 / Math.max(1, remain))}%)`;
  pushKillFeed(state, { kind: 'roulette', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    poisoned: false,
    message: `🍵 휴… ${cupNum}번째 잔은 달콤한 밀크티였다! 생존 성공 (명성 +12 · 누적 판돈 ${r.pot.toLocaleString()}냥)`,
  };
}

/** 만료된 협박장 자동 거절 & 만료된 암흑가 의뢰 자동 보충 */
export function settleExpiredNoirV2(state, helpers) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  let changed = false;

  const expiredExtorts = n.extortions.filter((e) => e.expiresAt <= now);
  for (const ext of expiredExtorts) {
    resolveExtortionInternal(state, ext, false, helpers, true);
    changed = true;
  }

  if (refreshUnderworldContracts(state, false)) {
    changed = true;
  }
  return changed;
}

/** 공개 스냅샷용 Noir V2 데이터 (poisonIndex 비공개!) */
export function buildPublicNoirV2Snapshot(state) {
  const n = ensureNoirV2State(state);
  const now = Date.now();
  return {
    curfewActive: isNoirCurfewActive(state),
    racketVault: {
      baek: Math.floor(n.racketVault.baek || 0),
      heuk: Math.floor(n.racketVault.heuk || 0),
    },
    contracts: (n.contracts || [])
      .filter((c) => c.expiresAt > now && c.slotsLeft > 0)
      .map((c) => ({
        id: c.id,
        kind: c.kind,
        title: c.title,
        desc: c.desc,
        districtId: c.districtId,
        districtName: c.districtName,
        apCost: c.apCost,
        silverMin: c.silverMin,
        silverMax: c.silverMax,
        fameReward: c.fameReward,
        heatGain: c.heatGain,
        gearReward: c.gearReward,
        slotsLeft: c.slotsLeft,
        expiresAt: c.expiresAt,
      })),
    roulette: n.roulette
      ? {
          id: n.roulette.id,
          hostName: n.roulette.hostName,
          ante: n.roulette.ante,
          pot: n.roulette.pot,
          chamberSize: n.roulette.chamberSize,
          currentCup: n.roulette.currentCup,
          survivorCount: n.roulette.survivors.length,
          survivors: n.roulette.survivors.map((s) => s.displayName),
          history: n.roulette.history || [],
        }
      : null,
  };
}
