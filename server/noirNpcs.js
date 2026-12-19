/**
 * 선문야사: 흑야 IF — 살아있는 항구 NPC 100인 생태계 · 5명 이하 자동 충원 · 조직 현상수배 다굴 · 유저 사망 & 복수 환생
 * - 10개 부두 구역 × 10명 = 총 100명의 거물·밀수꾼·간부·세관원·정보상·살수 상시 활동
 * - 활동 중인 NPC가 5명 이하로 줄어들면 죽거나 쓰러진 자리를 새 조직원으로 즉시 채워 100명 정원 자동 복구!
 * - NPC를 처단하면 해당 조직에 「조직 현상수배」로 찍혀 동료 조직원들이 우르르 몰려와 다굴 습격!
 * - 체력(HP)이 0이 되면 유저가 실제로 사망하며, 빼앗긴 은화는 가해 NPC들의 현상금으로 적립!
 * - 「🔥 복수귀로 환생하기」로 제N생 부활 후 복수 버프(+40% 보상 · 다굴 피해 -35%)로 원수 NPC를 직접 사냥!
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import { SECTS, SECT_MAP, DISTRICTS, DISTRICT_MAP, COMMODITY_MAP, GAME_META } from './catalog.js';
import { ensureNoirState, pushKillFeed } from './noirOps.js';

export const NPC_TARGET_COUNT = 100;
export const NPC_REFILL_THRESHOLD = 5;
export const USER_MAX_HP = 100;
const HP_REGEN_MS = 5 * 60 * 1000; // 5분마다 생존 중 체력 +10 자연 회복
const REVENGE_BUFF_MS = 15 * 60 * 1000; // 환생 후 15분간 복수의 피 버프

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

const SURNAMES = [
  '백', '진', '서', '강', '임', '조', '유', '한', '송', '오',
  '권', '황', '안', '전', '홍', '남', '문', '장', '배', '최',
  '정', '윤', '박', '김', '이', '구', '하', '탁', '석', '곽',
  '설', '염', '노', '변', '채', '추', '도', '마', '방', '소',
  '신', '양', '여', '우', '위', '원', '차', '편', '허', '현',
];

const GIVEN_FIRST = [
  '무', '청', '적', '소', '진', '하', '태', '은', '도', '비',
  '철', '서', '명', '강', '유', '승', '화', '백', '연', '지',
];

const GIVEN_SECOND = [
  '영', '풍', '월', '연', '호', '랑', '산', '설', '현', '화',
  '웅', '진', '란', '우', '혁', '아', '준', '람', '석', '린',
];

const ROLES = [
  { role: '보세창고 관리인', power: 40, silver: 1100, cargo: 'white_sugar', qty: 2, alibi: '자정 내내 창고 자물쇠를 지키고 있었다고 주장한다.' },
  { role: '밀수선 갑판장', power: 52, silver: 1650, cargo: 'raw_sugar', qty: 4, alibi: '안개 때문에 부두 밖에서 닻을 내리고 있었다고 말한다.' },
  { role: '낙하가 작전 브로커', power: 46, silver: 2400, cargo: 'secret_ledger', qty: 1, alibi: '호가판 마감 정산을 하느라 밖을 나간 적이 없다고 우긴다.' },
  { role: '뒷골목 해결사', power: 64, silver: 1450, cargo: 'black_tea', qty: 3, alibi: '밤새 국수집 구석에서 술만 마셨다고 둘러댄다.' },
  { role: '세관 비리 감찰관', power: 56, silver: 2100, cargo: 'antique_watch', qty: 1, alibi: '정기 순찰 일지를 작성 중이었다며 도장을 내민다.' },
  { role: '암시장 사채 추심원', power: 60, silver: 2650, cargo: 'white_sugar', qty: 2, alibi: '유명골목 전당포에서 채권 정리를 했다고 주장한다.' },
  { role: '심야 밀실 호위무사', power: 68, silver: 1850, cargo: 'milk_tea_set', qty: 1, alibi: '손님 호위 때문에 찻집 문 앞을 떠나지 않았다고 말한다.' },
  { role: '항만 위조 장부책', power: 44, silver: 2250, cargo: 'secret_ledger', qty: 1, alibi: '인쇄소 지하에서 전표만 찍고 있었다고 발뺌한다.' },
];

const CONTRADICTIONS = [
  '구두 밑창에 한빙부두 특유의 젖은 석탄재와 백당 가루가 묻어 있다!',
  '주머니에서 방금 끊긴 심야 공중전화 영수증과 적 진영 암호표가 떨어졌다!',
  '손목시계가 세관 검문 시각보다 정확히 40분 늦춰져 조작되어 있다!',
  '외투 안쪽에서 위조된 선박 통행증과 검은돈 전표 사본이 발견됐다!',
  '담뱃갑 안쪽에 적대 진영 접선 주파수(97.4 MHz)가 적혀 있다!',
  '소매 끝에 갓 뜯은 백당 포대 마끈과 피 얼룩이 선명하게 남아 있다!',
];

const KILL_FLAVORS = [
  '빗속 부두 가로등 아래에서 단숨에 숨통을 끊고 검은 바다에 수장시켰다!',
  '골목 막다른 곳으로 몰아넣고 심야의 비수로 깔끔하게 처단했다!',
  '밀수 창고 셔터가 내려가는 순간, 그림자처럼 덮쳐 흔적도 없이 지워버렸다!',
  '국수집 뒷문에서 나오는 틈을 노려 단 한 합에 제압해 항구에서 영구 퇴장시켰다!',
  '안개 낀 방파제 끝에서 마지막 유언조차 끊어버리며 피의 청산을 끝냈다!',
];

const AMBUSH_LINES = [
  '골목 양쪽 셔터가 쾅 닫히더니 각목과 쇠파이프를 든 조직원들이 사방에서 우르르 덮쳤다!',
  '"우리 식구 건드리고 무사할 줄 알았냐!!" 고함과 함께 조직 행동대원들이 포위 다굴을 퍼부었다!',
  '부두 화물 컨테이너 뒤에서 검은 우비 무리가 우르르 튀어나와 인정사정없이 몰매를 가했다!',
  '국수집 불빛이 꺼지자마자 현상수배 전단을 든 조직원들이 골목을 막아서고 집중 구타를 시작했다!',
];

function makeSingleNpc(seq, forceSpy = false) {
  const idx = seq - 1;
  const dist = DISTRICTS[idx % DISTRICTS.length];
  const sect = SECTS[idx % SECTS.length];
  const tpl = ROLES[idx % ROLES.length];
  const sName = SURNAMES[(idx * 7 + randInt(0, 49)) % SURNAMES.length];
  const g1 = GIVEN_FIRST[(idx * 3 + randInt(0, 19)) % GIVEN_FIRST.length];
  const g2 = GIVEN_SECOND[(idx * 5 + randInt(0, 19)) % GIVEN_SECOND.length];
  const isSpy = forceSpy || (idx % 6 === 2);
  const spyForSide = isSpy ? (sect.side === 'baek' ? 'heuk' : 'baek') : null;
  return {
    id: `npc_${seq}_${crypto.randomBytes(2).toString('hex')}`,
    name: `${sName}${g1}${g2}`,
    role: tpl.role,
    sectId: sect.id,
    sectName: sect.name,
    side: sect.side,
    districtId: dist.id,
    districtName: dist.shortName || dist.name,
    power: tpl.power + ((idx * 7) % 24),
    silver: tpl.silver + ((idx * 170) % 1200),
    cargoId: tpl.cargo,
    cargoQty: tpl.qty,
    bounty: isSpy ? 650 : (idx % 4 === 0 ? 450 : 150),
    composure: 100,
    isSpy, // 서버 비공개!
    spyForSide,
    spyExposed: false,
    recruitedBy: null,
    alibi: tpl.alibi,
    contradiction: CONTRADICTIONS[idx % CONTRADICTIONS.length],
    status: 'active', // 'active' | 'hospital' | 'dead' | 'jailed'
    statusUntil: 0,
    lastActionBy: '',
    playerKills: 0,
  };
}

/** 100명의 살아있는 항구 NPC 초기 생성 (10개 구역 × 10명) */
export function createInitialNpcs(startSeq = 1) {
  const npcs = [];
  for (let i = 0; i < NPC_TARGET_COUNT; i++) {
    npcs.push(makeSingleNpc(startSeq + i, i % 6 === 2));
  }
  return npcs;
}

/** 유저 체력·현상수배·사망·환생·원수 상태 안전 초기화 및 자연 회복 */
export function ensureUserVitalState(user) {
  if (!user || !user.season) return null;
  const s = user.season;
  const now = Date.now();
  if (typeof s.hp !== 'number' || Number.isNaN(s.hp)) s.hp = USER_MAX_HP;
  if (typeof s.maxHp !== 'number' || s.maxHp < 50) s.maxHp = USER_MAX_HP;
  if (typeof s.lastHpAt !== 'number') s.lastHpAt = now;
  if (!s.sectWanted || typeof s.sectWanted !== 'object') s.sectWanted = {};
  if (!Array.isArray(s.nemesisNpcIds)) s.nemesisNpcIds = [];
  if (typeof s.reincarnations !== 'number') s.reincarnations = 0;
  if (typeof s.deathCount !== 'number') s.deathCount = 0;
  if (typeof s.revengeBuffUntil !== 'number') s.revengeBuffUntil = 0;
  if (s.dead === undefined) s.dead = null;

  // 살아있고 체력이 100 미만이면 5분마다 +10 자연 회복
  if (!s.dead && s.hp < s.maxHp) {
    const ticks = Math.floor((now - s.lastHpAt) / HP_REGEN_MS);
    if (ticks > 0) {
      s.hp = clamp(s.hp + ticks * 10, 0, s.maxHp);
      s.lastHpAt += ticks * HP_REGEN_MS;
    }
  } else {
    s.lastHpAt = now;
  }
  return s;
}

export function isUserDead(user) {
  ensureUserVitalState(user);
  return Boolean(user?.season?.dead);
}

/** 활동 중인 NPC가 5명 이하로 줄어들면 즉시 새 조직원들을 충원해 100명 정원 복구! */
export function maybeRefillNpcWave(state, helpers = null) {
  const n = ensureNoirState(state);
  if (!Array.isArray(n.npcs) || n.npcs.length === 0) {
    n.npcWave = 1;
    n.npcSeq = NPC_TARGET_COUNT + 1;
    n.npcs = createInitialNpcs(1);
    return { refilled: false, activeCount: n.npcs.length };
  }
  if (typeof n.npcSeq !== 'number') n.npcSeq = n.npcs.length + 1;
  if (typeof n.npcWave !== 'number') n.npcWave = 1;

  if (n.npcs.length < NPC_TARGET_COUNT) {
    const need = NPC_TARGET_COUNT - n.npcs.length;
    for (let i = 0; i < need; i++) {
      n.npcs.push(makeSingleNpc(n.npcSeq++));
    }
  }

  const alive = n.npcs.filter((x) => x.status === 'active');
  if (alive.length <= NPC_REFILL_THRESHOLD) {
    const missing = NPC_TARGET_COUNT - alive.length;
    const fresh = [];
    for (let i = 0; i < missing; i++) {
      fresh.push(makeSingleNpc(n.npcSeq++));
    }
    n.npcs = [...alive, ...fresh];
    n.npcWave += 1;
    const msg = `🚢 [제${n.npcWave}차 암흑가 대규모 충원!] 항구 생존 NPC가 ${alive.length}명까지 멸종 직전에 몰리자 신규 조직원 ${missing}명이 제0부두에 대거 입항했습니다! (활동 중 100명)`;
    pushKillFeed(state, { kind: 'turf', text: msg });
    helpers?.addSystemChat?.(state, 'all', msg);
    helpers?.addNews?.(state, {
      category: '충원',
      headline: `초토화된 제0부두 — 생존 ${alive.length}명 붕괴에 신규 조직원 ${missing}명 긴급 증원!`,
      subhead: `제${n.npcWave}차 야간 여객선 입항 · 새 거물·밀수꾼·이중첩자 100인 체제 재편`,
      body: `무자비한 심야 처단과 보복전으로 항구 인력이 5명 이하까지 초토화되자, 12선문 본부와 외지 암흑가에서 새 얼굴 ${missing}명을 대거 내려보냈다.`,
      authorName: '흑야판 사회부',
      authorSect: 'hyeoncheon',
    });
    return { refilled: true, added: missing, wave: n.npcWave, activeCount: n.npcs.length };
  }
  return { refilled: false, activeCount: alive.length };
}

export function ensureNpcs(state, helpers = null) {
  const n = ensureNoirState(state);
  if (!Array.isArray(n.npcs) || n.npcs.length === 0) {
    n.npcWave = 1;
    n.npcSeq = NPC_TARGET_COUNT + 1;
    n.npcs = createInitialNpcs(1);
  }
  const now = Date.now();
  for (const npc of n.npcs) {
    if ((npc.status === 'hospital' || npc.status === 'jailed') && npc.statusUntil && npc.statusUntil <= now) {
      npc.status = 'active';
      npc.statusUntil = 0;
      npc.composure = 100;
      npc.silver = Math.max(npc.silver, 950 + randInt(200, 800));
    }
  }
  maybeRefillNpcWave(state, helpers);
  return n.npcs;
}

/** 매일 자정 정산 시 NPC 생태계 리프레시 (생존자 자금 보충 + 구역 순환 + 부족분 충원) */
export function refreshNpcsDaily(state, helpers = null) {
  const npcs = ensureNpcs(state, helpers);
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    if (npc.status === 'dead') continue;
    npc.status = 'active';
    npc.statusUntil = 0;
    npc.composure = 100;
    npc.silver = clamp((npc.silver || 1000) + randInt(300, 700), 900, 5000);
    if (i % 3 === 0) {
      const nextDist = DISTRICTS[(i + (state.season?.day || 1)) % DISTRICTS.length];
      npc.districtId = nextDist.id;
      npc.districtName = nextDist.shortName || nextDist.name;
    }
  }
  maybeRefillNpcWave(state, helpers);
}

export function grantEpithet(user, title) {
  if (!user.season.epithets) user.season.epithets = [];
  if (!user.season.epithets.includes(title)) {
    user.season.epithets.push(title);
  }
  if (!user.season.activeEpithet) user.season.activeEpithet = title;
}

function markSectWanted(user, npc) {
  const s = ensureUserVitalState(user);
  const now = Date.now();
  const prev = s.sectWanted[npc.sectId];
  s.sectWanted[npc.sectId] = {
    sectId: npc.sectId,
    sectName: npc.sectName,
    kills: (prev?.kills || 0) + 1,
    bounty: (prev?.bounty || 0) + 600,
    markedAt: now,
    lastVictimName: npc.name,
  };
  return s.sectWanted[npc.sectId];
}

/** 조직 현상수배 보복 다굴 습격! (체력 0 도달 시 유저 실제 사망 → 원수 NPC에 돈+현상금 적립!) */
export function triggerSectMobAmbush(state, user, sectId, districtId, helpers, opts = {}) {
  const s = ensureUserVitalState(user);
  if (s.dead) return { triggered: false, died: false };
  const wanted = s.sectWanted?.[sectId];
  if (!wanted) return { triggered: false, died: false };

  const npcs = ensureNpcs(state, helpers);
  const sameSect = npcs.filter((x) => x.status === 'active' && x.sectId === sectId);

  // 해당 조직 생존원이 완전히 전멸했으면 현상수배 자동 해제!
  if (sameSect.length === 0) {
    delete s.sectWanted[sectId];
    return {
      triggered: false,
      died: false,
      wipedOutSect: wanted.sectName,
      ambushText: `💀 ${wanted.sectName} 잔당 전멸! 더 이상 복수할 조직원이 없어 현상수배가 소멸했습니다!`,
    };
  }

  // 발동 확률: 1킬 80%, 2킬 이상 100% (옵션으로 조정 가능)
  const triggerProb = typeof opts.chance === 'number'
    ? opts.chance
    : (wanted.kills >= 2 ? 1.0 : 0.8);
  if (Math.random() > triggerProb) {
    return {
      triggered: false,
      died: false,
      ambushText: `🚨 [${wanted.sectName} 현상수배 ${wanted.kills}스택!] 조직원들이 당신의 인상착의를 돌리기 시작했습니다… (다음 행동 시 다굴 위험!)`,
    };
  }

  // 같은 구역 우선 정렬 후 다굴 무리 소집 (2~6명)
  const sorted = [...sameSect].sort((a, b) => {
    const aNear = a.districtId === districtId ? 0 : 1;
    const bNear = b.districtId === districtId ? 0 : 1;
    return aNear - bNear || b.power - a.power;
  });

  // 같은 조직이 2명 미만이면 같은 진영(백도/흑도) 인근 폭력배도 지원 합류!
  let pool = sorted;
  if (pool.length < 2) {
    const sectMeta = SECT_MAP[sectId];
    const allies = npcs.filter(
      (x) => x.status === 'active' && x.sectId !== sectId && (!sectMeta || x.side === sectMeta.side)
    );
    pool = [...pool, ...allies];
  }

  const minSwarm = wanted.kills >= 3 ? 4 : wanted.kills >= 2 ? 3 : 2;
  const maxSwarm = wanted.kills >= 3 ? 6 : wanted.kills >= 2 ? 5 : 3;
  const swarmCount = clamp(randInt(minSwarm, maxSwarm), 1, Math.min(6, pool.length));
  const attackers = pool.slice(0, swarmCount);
  const attackerNames = attackers.map((a) => a.name);
  const leadNames = attackerNames.length <= 3
    ? attackerNames.join(', ')
    : `${attackerNames.slice(0, 3).join(', ')} 외 ${attackerNames.length - 3}명`;

  const now = Date.now();
  const hasRevengeBuff = s.revengeBuffUntil > now;
  const rawDmg = attackers.reduce((sum, a) => sum + randInt(11, 16) + Math.floor((a.power || 45) / 28), 0);
  const dmg = Math.max(14, Math.round(rawDmg * (hasRevengeBuff ? 0.65 : 1.0)));

  s.hp = Math.max(0, s.hp - dmg);
  s.lastHpAt = now;

  const sceneLine = AMBUSH_LINES[randInt(0, AMBUSH_LINES.length - 1)];
  const distMeta = DISTRICT_MAP[districtId] || DISTRICT_MAP[s.currentDistrictId] || DISTRICTS[0];
  const distLabel = distMeta?.shortName || distMeta?.name || '선문항구';

  if (s.hp <= 0) {
    // ☠️ 유저 실제 사망! 빼앗긴 은화를 가해 NPC들의 주머니와 현상금에 적립 → 환생 후 복수 동기 극대화!
    const droppedSilver = Math.min(3500, Math.round((s.silver || 0) * 0.14));
    s.silver = Math.max(0, (s.silver || 0) - droppedSilver);
    const shareSilver = Math.floor(droppedSilver / attackers.length);
    const perBounty = Math.max(400, shareSilver + 350);

    for (const a of attackers) {
      a.silver = (a.silver || 0) + shareSilver + 200;
      a.bounty = (a.bounty || 0) + perBounty;
      a.playerKills = (a.playerKills || 0) + 1;
      if (!s.nemesisNpcIds.includes(a.id)) {
        s.nemesisNpcIds.push(a.id);
      }
    }
    if (s.nemesisNpcIds.length > 14) {
      s.nemesisNpcIds = s.nemesisNpcIds.slice(-14);
    }

    const lifeNumber = (s.reincarnations || 0) + 1;
    s.deathCount = (s.deathCount || 0) + 1;
    s.travel = null;
    s.dead = {
      diedAt: now,
      sectId,
      sectName: wanted.sectName,
      killerIds: attackers.map((a) => a.id),
      killerNames: attackerNames,
      killerDistrictName: distLabel,
      droppedSilver,
      lifeNumber,
      dmg,
      cause: `${distLabel}에서 ${wanted.sectName} 조직원 ${attackers.length}명(${leadNames})의 우르르 다굴에 맞고 처참하게 사망`,
    };

    const killMsg = `☠️ [비명횡사 · 제${lifeNumber}생 종료!] ${user.displayName}, ${wanted.sectName} 현상수배 다굴(${attackers.length}명: ${leadNames})에 맞아 사망! (-${droppedSilver.toLocaleString()}냥 강탈 → 원수 NPC 현상금 적립!)`;
    pushKillFeed(state, { kind: 'blood', text: killMsg });
    helpers?.addSystemChat?.(state, 'all', killMsg, user.season.sectId);
    helpers?.addNews?.(state, {
      category: '부고',
      headline: formatKr('[충격 비보] {user}, {sect} 조직원 {cnt}명 다굴에 뒷골목서 사망!', {
        user: user.displayName,
        sect: wanted.sectName,
        cnt: `${attackers.length}`,
      }),
      subhead: `현상수배 보복전 · 가해자 ${leadNames} 은화 ${droppedSilver.toLocaleString()}냥 강탈 후 도주`,
      body: `${distLabel} 골목에서 ${wanted.sectName} 조직원 ${attackers.length}명이 현상수배범 ${user.displayName}을(를) 포위해 무차별 구타 끝에 숨통을 끊었다. 빼앗긴 은화는 가해 조직원들의 현상금으로 얹어졌다.`,
      authorName: '흑야판 사건부',
      authorSect: sectId,
    });

    return {
      triggered: true,
      died: true,
      attackers: attackerNames,
      dmg,
      droppedSilver,
      ambushText: `☠️ [조직 다굴 사망!!] ${sceneLine} ${wanted.sectName} ${attackers.length}명(${leadNames})의 집중 구타(-${dmg} HP)로 사망했습니다! (-${droppedSilver.toLocaleString()}냥 강탈 · [🔥 복수귀로 환생하기]로 부활해 원수들을 찢어놓으세요!)`,
    };
  }

  // 생존했지만 피투성이 경고! (부두 무전 사건 로그에도 추격·다굴 속보 송출)
  const mobMsg = `🥊 [추격·다굴!] ${wanted.sectName} 조직원 ${attackers.length}명(${leadNames}), 현상수배범 ${user.displayName}을(를) ${distLabel} 골목까지 추격해 포위 구타! (-${dmg} HP · 남은 체력 ${s.hp}/${s.maxHp})`;
  pushKillFeed(state, { kind: 'blood', text: mobMsg });
  helpers?.addSystemChat?.(state, 'all', mobMsg, s.sectId);
  return {
    triggered: true,
    died: false,
    attackers: attackerNames,
    dmg,
    hpLeft: s.hp,
    ambushText: `🥊 [${wanted.sectName} ${attackers.length}명 우르르 다굴!] ${sceneLine} (${leadNames}에게 -${dmg} HP · 남은 체력 ${s.hp}/${s.maxHp}!)`,
  };
}

/** 부두 이동 시 현상수배 조직 추격대의 골목 매복 체크 */
export function maybeTravelSectAmbush(state, user, targetDistrictId, helpers) {
  const s = ensureUserVitalState(user);
  if (s.dead) return { triggered: false, died: false };
  const distMeta = DISTRICT_MAP[targetDistrictId];
  if (distMeta?.isSanctuary) return { triggered: false, died: false }; // 중립 성지는 안전!

  const wantedList = Object.values(s.sectWanted || {});
  if (wantedList.length === 0) return { triggered: false, died: false };

  // 가장 원한이 깊은 조직 우선 (또는 도착 구역에 조직원이 있는 조직 우선)
  const npcs = ensureNpcs(state, helpers);
  const scored = wantedList.map((w) => {
    const hereCount = npcs.filter((x) => x.status === 'active' && x.sectId === w.sectId && x.districtId === targetDistrictId).length;
    return { w, score: hereCount * 10 + w.kills * 3 };
  }).sort((a, b) => b.score - a.score);

  const top = scored[0]?.w;
  if (!top) return { triggered: false, died: false };
  const totalKills = wantedList.reduce((acc, w) => acc + (w.kills || 1), 0);
  const chance = totalKills >= 3 ? 0.65 : 0.45;
  return triggerSectMobAmbush(state, user, top.sectId, targetDistrictId, helpers, { chance });
}

/* ==================== ⑤ 복수귀 환생 (실제 사망 → 제N생 부활 + 15분 복수 버프!) ==================== */
export function reincarnateUser(state, user, helpers) {
  const s = ensureUserVitalState(user);
  if (!s.dead) {
    return { ok: false, error: '현재 살아있는 상태입니다! 사망했을 때만 복수귀로 환생할 수 있습니다.' };
  }
  const now = Date.now();
  const prevDeath = s.dead;
  s.reincarnations = (s.reincarnations || 0) + 1;
  const newLife = s.reincarnations + 1;
  s.dead = null;
  s.hp = s.maxHp || USER_MAX_HP;
  s.lastHpAt = now;
  s.hospitalUntil = 0;
  s.hospitalReason = '';
  s.detainedUntil = 0;
  s.detainReason = '';
  s.travel = null;
  s.currentDistrictId = 'hwahu_bakery'; // 중립 성지에서 안전하게 환생!
  s.sectWanted = {}; // 새 얼굴·새 신분으로 수배 기록 초기화 (원수 NPC 목록은 그대로 유지!)
  s.ap = Math.min((GAME_META.maxAp || 12) + 4, (s.ap || 0) + 4); // 복수용 즉시 AP +4 보너스!
  s.revengeBuffUntil = now + REVENGE_BUFF_MS;

  grantEpithet(user, '환생한 복수귀');
  if (s.reincarnations >= 3) grantEpithet(user, '불사신 망령');
  if (s.reincarnations >= 5) grantEpithet(user, '지옥에서 돌아온 사신');

  const nemesisCount = (s.nemesisNpcIds || []).length;
  const msg = `🔥 [복수 환생 · 제${newLife}생!] ${user.displayName}, ${prevDeath.sectName}에게 당한 원한을 품고 새 몸으로 부활! (원수 ${nemesisCount}명 추적 개시 · 15분간 복수의 피 버프!)`;
  pushKillFeed(state, { kind: 'purge', text: msg });
  helpers?.addSystemChat?.(state, 'all', msg, user.season.sectId);
  helpers?.addNews?.(state, {
    category: '환생',
    headline: formatKr('[기이한 부활] {user}, 제{life}생 복수귀로 선문항구 귀환!', {
      user: user.displayName,
      life: `${newLife}`,
    }),
    subhead: `${prevDeath.sectName} 원수 ${nemesisCount}명에게 피의 복수 선언 · 중립 성지서 목격`,
    body: `방금 전 뒷골목에서 숨을 거뒀던 ${user.displayName}이(가) 낯선 얼굴과 서늘한 눈빛으로 화후 양과자점 앞에 다시 나타났다. 항구 암흑가가 원수 보복전 공포에 떨고 있다.`,
    authorName: '흑야판 특보팀',
    authorSect: user.season.sectId,
  });

  return {
    ok: true,
    reincarnated: true,
    lifeNumber: newLife,
    nemesisCount,
    message: `🔥 제${newLife}생 복수귀로 환생했습니다! 체력 100% 회복 · AP +4 · 15분간 복수 보상 +40% & 다굴 피해 -35%! [🩸 내 원수] 필터에서 가해자 ${nemesisCount}명을 사냥하세요!`,
  };
}

/* ==================== ⑥ 백약의원 응급 치료 (생존 중 체력 100% 회복) ==================== */
export function clinicPatchUpHp(state, user) {
  const s = ensureUserVitalState(user);
  if (s.dead) return { ok: false, error: '이미 사망한 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요.' };
  if (s.hp >= s.maxHp) return { ok: false, error: '이미 체력이 가득 차 있습니다! (100/100)' };
  const cost = s.sectId === 'baekyak' ? 0 : 250;
  if (s.silver < cost) return { ok: false, error: `백약의원 응급 치료비 ${cost}냥이 부족합니다.` };
  s.silver -= cost;
  s.hp = s.maxHp;
  s.lastHpAt = Date.now();
  return {
    ok: true,
    hp: s.hp,
    message: cost === 0
      ? '🩺 백약곡 특권으로 상처를 무료 응급 처치했습니다! (체력 100/100)'
      : `🩺 백약의원에서 응급 봉합 치료를 받았습니다! (-${cost}냥 · 체력 100/100)`,
  };
}

/* ==================== ① NPC 습격 · 1:1 비무 강탈 ==================== */
export function duelNpc(state, user, { npcId }, helpers) {
  const now = Date.now();
  const s = ensureUserVitalState(user);
  if (s.dead) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
  if (s.detainedUntil > now || s.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 NPC와 비무할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc) return { ok: false, error: '대상 NPC를 찾을 수 없습니다.' };
  if (npc.status !== 'active') {
    return { ok: false, error: `${npc.name}은(는) 이미 ${npc.status === 'dead' ? '처단되어 사망한' : '입원/수감'} 상태입니다.` };
  }
  const distMeta = DISTRICT_MAP[npc.districtId];
  if (distMeta?.isSanctuary) {
    return { ok: false, error: `${distMeta.name}은(는) 중립 성지 불가침 구역입니다. 다른 부두의 NPC를 노리세요!` };
  }
  if (s.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };

  s.ap -= 2;
  const sect = SECT_MAP[s.sectId];
  const isNemesis = s.nemesisNpcIds.includes(npc.id);
  const myPower = 56 + Math.min(38, Math.floor((s.fame || 0) / 35)) + (sect?.attackMult ? Math.round((sect.attackMult - 1) * 40) : 0) + (isNemesis ? 14 : 0) + randInt(-10, 18);
  const npcPower = npc.power + randInt(-12, 12);
  const won = myPower >= npcPower;

  if (!won) {
    const loss = Math.min(s.silver || 0, 220);
    s.silver = Math.max(0, (s.silver || 0) - loss);
    s.hp = Math.max(5, s.hp - randInt(16, 26));
    s.hospitalUntil = now + 10 * 60 * 1000;
    s.hospitalReason = `${npc.districtName}에서 ${npc.role} ${npc.name}에게 역관광당해 백약의원 10분 입원!`;
    const msg = `🚑 [NPC 역관광!] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 습격 실패 → 백약의원 10분 후송!`;
    pushKillFeed(state, { kind: 'blood', text: msg });
    helpers.addSystemChat(state, 'all', msg, s.sectId);
    return { ok: true, won: false, message: `🚑 ${npc.name}의 반격에 쓰러졌습니다! (-${loss}냥 · 체력 ${s.hp}/${s.maxHp} · 백약의원 10분 입원)` };
  }

  const revengeMult = (isNemesis || s.revengeBuffUntil > now) ? 1.35 : 1.0;
  const lootSilver = Math.round(clamp(Math.round(npc.silver * 0.4), 260, 1100) * revengeMult);
  npc.silver = Math.max(200, npc.silver - lootSilver);
  s.silver += lootSilver;
  s.fame += 36;
  s.heat = clamp((s.heat || 0) + 10, 0, 100);
  s.npcKills = (s.npcKills || 0) + 1;

  let cargoNote = '';
  const cargoItem = COMMODITY_MAP[npc.cargoId];
  if (cargoItem) {
    const qty = Math.min(2, npc.cargoQty || 1);
    s.inventory[npc.cargoId] = (s.inventory[npc.cargoId] || 0) + qty;
    cargoNote = ` + ${cargoItem.name} ×${qty}`;
  }

  let bountyNote = '';
  if (npc.bounty > 0) {
    s.silver += npc.bounty;
    bountyNote = ` + 현상금 ${npc.bounty.toLocaleString()}냥`;
    npc.bounty = 0;
  }

  npc.status = 'hospital';
  npc.statusUntil = now + 20 * 60 * 1000;
  npc.lastActionBy = user.displayName;
  if (s.npcKills >= 3) grantEpithet(user, '부두의 사신');

  // 조직 현상수배 등록 + 40% 확률로 동료 NPC 다굴 반격!
  markSectWanted(user, npc);
  const ambush = triggerSectMobAmbush(state, user, npc.sectId, npc.districtId, helpers, { chance: 0.4 });

  const dState = state.districts?.[npc.districtId];
  if (dState && sect && (sect.side === 'baek' || sect.side === 'heuk') && npc.side !== sect.side) {
    if (sect.side === 'baek') dState.baekScore = clamp((dState.baekScore || 50) + 8, 0, 100);
    else dState.heukScore = clamp((dState.heukScore || 50) + 8, 0, 100);
  }

  const refill = maybeRefillNpcWave(state, helpers);
  const refillNote = refill.refilled ? ` 🚢 (생존 5명 이하 돌파 → 신규 ${refill.added}명 충원!)` : '';
  const ambushNote = ambush.ambushText ? `\n${ambush.ambushText}` : '';

  const msg = `⚔️ [NPC 강탈] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 피떡 제압! (+${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote})`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, s.sectId);
  return {
    ok: true,
    won: true,
    died: Boolean(ambush.died),
    ambush,
    message: `⚔️ ${npc.name} (${npc.role}) 제압 성공! 은화 +${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote} · 명성 +36${refillNote}${ambushNote}`,
  };
}

/* ==================== ② 살수막 화끈한 즉결 처단 (5명 이하 시 100명 충원 + 조직 현상수배 & 우르르 다굴!) ==================== */
export function assassinateNpc(state, user, { npcId }, helpers) {
  const now = Date.now();
  const s = ensureUserVitalState(user);
  if (s.dead) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
  if (s.detainedUntil > now || s.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 살수막 처단을 실행할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc || npc.status !== 'active') {
    return { ok: false, error: '처단 가능한 활동 중 NPC를 선택해 주세요.' };
  }
  if (s.ap < 2) return { ok: false, error: '화끈한 즉결 처단에는 행동력(AP) 2가 필요합니다.' };
  if (s.silver < 120) return { ok: false, error: '암살 도구·살수막 비용 120냥이 부족합니다.' };

  s.ap -= 2;
  s.silver -= 120;
  s.heat = clamp((s.heat || 0) + 18, 0, 100);

  const isNemesis = s.nemesisNpcIds.includes(npc.id);
  const hasRevengeBuff = s.revengeBuffUntil > now;
  const revengeMult = (isNemesis || hasRevengeBuff) ? 1.4 : 1.0;

  s.npcKills = (s.npcKills || 0) + 1;
  const streakBonus = Math.min(500, (s.npcKills % 5 === 0 ? 500 : s.npcKills % 3 === 0 ? 250 : 0));
  const baseLoot = clamp(Math.round(npc.silver * 0.65), 480, 1800);
  const loot = Math.round(baseLoot * revengeMult) + (npc.bounty || 0) + streakBonus;
  s.silver += loot;
  s.fame += isNemesis ? 110 : 60;

  let dropNote = '';
  const cargoItem = COMMODITY_MAP[npc.cargoId];
  if (cargoItem) {
    const qty = Math.min(2, npc.cargoQty || 1);
    s.inventory[npc.cargoId] = (s.inventory[npc.cargoId] || 0) + qty;
    dropNote = ` + ${cargoItem.name} ×${qty}`;
  }

  let revengeNote = '';
  if (isNemesis) {
    s.nemesisNpcIds = s.nemesisNpcIds.filter((id) => id !== npc.id);
    s.hp = clamp(s.hp + 25, 0, s.maxHp);
    grantEpithet(user, '피의 복수자');
    revengeNote = ' 🩸 [원수 처단! 복수 +40% · 체력 +25 회복!]';
  }

  npc.bounty = 0;
  npc.status = 'dead';
  npc.statusUntil = 0; // 영구 처단 (5명 이하 웨이브 충원 시 새 인물로 교체!)
  npc.lastActionBy = user.displayName;
  grantEpithet(user, '살수막 청부업자');
  if (s.npcKills >= 5) grantEpithet(user, '제0부두 학살자');
  if (s.npcKills >= 15) grantEpithet(user, '흑야의 사신왕');

  const flavor = KILL_FLAVORS[randInt(0, KILL_FLAVORS.length - 1)];
  const streakTag = streakBonus > 0 ? ` 🔥 [${s.npcKills}킬 보너스 +${streakBonus}냥!]` : '';

  const activeLeftBeforeRefill = npcs.filter((x) => x.status === 'active').length;
  const msg = isNemesis
    ? `🩸 [피의 복수 완수! · 생존 ${activeLeftBeforeRefill}/100] ${user.displayName}, 전생의 원수 「${npc.name}」 직접 처단! (+${loot.toLocaleString()}냥${dropNote})`
    : `☠️ [즉결 처단 · 생존 ${activeLeftBeforeRefill}/100] ${user.displayName}, ${npc.districtName} ${npc.role} 「${npc.name}」 처형! (+${loot.toLocaleString()}냥${dropNote}${streakTag})`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, s.sectId);
  helpers.addNews(state, {
    category: isNemesis ? '복수' : '처단',
    headline: formatKr(isNemesis ? '[피의 복수] {user}, 전생의 원수 {npc} 끝내 참수!' : '[심야 처형] {dist} {role} {npc}, {user} 손에 흔적 없이 제거!', {
      dist: npc.districtName,
      role: npc.role,
      npc: npc.name,
      user: user.displayName,
    }),
    subhead: `항구 생존 NPC ${activeLeftBeforeRefill}/100명 · 전리품 ${loot.toLocaleString()}냥 탈취`,
    body: formatKr('{user|이/가} {npc|을/를} {flavor}', {
      user: user.displayName,
      npc: npc.name,
      flavor,
    }),
    authorName: '흑야판 사건부',
    authorSect: s.sectId,
  });

  // 1) 조직 현상수배 등록 & 같은 조직 동료 NPC들 우르르 보복 다굴!
  const wanted = markSectWanted(user, npc);
  const ambush = triggerSectMobAmbush(state, user, npc.sectId, npc.districtId, helpers);

  // 2) 생존 NPC 5명 이하 체크 → 100명 대규모 자동 충원!
  const refill = maybeRefillNpcWave(state, helpers);
  const refillNote = refill.refilled ? ` 🚢 [생존 5명 이하 돌파! 신규 조직원 ${refill.added}명 100명 정원 긴급 충원!]` : '';
  const ambushNote = ambush.ambushText ? `\n${ambush.ambushText}` : '';

  return {
    ok: true,
    killed: true,
    isNemesis,
    died: Boolean(ambush.died),
    wantedSect: wanted.sectName,
    wantedStacks: wanted.kills,
    ambush,
    activeLeft: refill.activeCount,
    message: `☠️ ${npc.name} 즉결 처단! ${flavor} (+${loot.toLocaleString()}냥${dropNote}${streakTag}${revengeNote} · 남은 활동 NPC ${refill.activeCount}/100명)${refillNote}${ambushNote}`,
  };
}

/* ==================== ③ 법정/밀정 심문 (평정심 균열 게이지 5단계!) ==================== */
export function interrogateNpc(state, user, { npcId, tactic }, helpers) {
  const now = Date.now();
  const s = ensureUserVitalState(user);
  if (s.dead) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
  if (s.detainedUntil > now || s.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 심문할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc || npc.status !== 'active') {
    return { ok: false, error: '심문 가능한 활동 중 NPC를 선택해 주세요.' };
  }
  if (s.ap < 1) return { ok: false, error: '심문에는 행동력(AP) 1이 필요합니다.' };

  s.ap -= 1;
  const mode = tactic === 'present' ? 'present' : 'press';
  const dmg = mode === 'present' ? randInt(34, 48) : randInt(22, 32);
  npc.composure = Math.max(0, (npc.composure ?? 100) - dmg);

  const stage =
    npc.composure <= 0 ? '💥 완전 붕괴 (자백!)'
      : npc.composure <= 25 ? '⚡ 균열 직전'
        : npc.composure <= 50 ? '👁️ 동공지진'
          : npc.composure <= 75 ? '💧 식은땀'
            : '😐 평온';

  if (npc.composure > 0) {
    const clueText = mode === 'present'
      ? `「이의 제기!」 ${npc.contradiction}`
      : `「추궁!」 알리바이: "${npc.alibi}"`;
    return {
      ok: true,
      cracked: false,
      composure: npc.composure,
      stage,
      message: `⚖️ ${npc.name} 심문 (${stage} · 평정심 ${npc.composure}%) — ${clueText}`,
    };
  }

  // 💥 평정심 0 -> 완전 자백!
  if (npc.isSpy && !npc.spyExposed) {
    npc.spyExposed = true;
    npc.status = 'jailed';
    npc.statusUntil = now + 30 * 60 * 1000;
    s.silver += 950;
    s.fame += 75;
    s.intelUnlockedRound = state.market.round;
    grantEpithet(user, '백야의 심문관');

    const msg = `⚖️ [밀정 자백!] ${user.displayName}, 심문 끝에 ${npc.sectName} 이중첩자 「${npc.name}」 정체 폭로! (+950냥 · 기밀 시세 해금)`;
    pushKillFeed(state, { kind: 'purge', text: msg });
    helpers.addSystemChat(state, 'all', msg, s.sectId);
    helpers.addNews(state, {
      category: '심문',
      headline: formatKr('[충격 자백] {user}, 심문실서 이중첩자 {npc} 평정심 완전 붕괴시켜!', {
        user: user.displayName,
        npc: npc.name,
      }),
      subhead: `"${npc.contradiction}" 결정적 모순에 무릎 꿇어 · 유치장 즉각 압송`,
      body: formatKr('{user|이/가} 치밀한 알리바이 추궁 끝에 {sect} 내부에 암약하던 밀정 {npc|을/를} 색출해냈다.', {
        user: user.displayName,
        sect: npc.sectName,
        npc: npc.name,
      }),
      authorName: '흑야판 정치부',
      authorSect: s.sectId,
    });
    maybeRefillNpcWave(state, helpers);
    return {
      ok: true,
      cracked: true,
      wasSpy: true,
      message: `💥 [진짜 밀정 자백 성공!] ${npc.name}은 적 진영 스파이였다! 포상 +950냥 · 명성 +75 · 다음 라운드 시세 기밀 해금!`,
    };
  }

  npc.composure = 100;
  const hushSilver = 320;
  s.silver += hushSilver;
  s.fame += 22;
  const hiddenSpy = npcs.find((x) => x.isSpy && !x.spyExposed && x.status === 'active');
  const spyHint = hiddenSpy
    ? `밀정 제보: "${hiddenSpy.districtName} 쪽 ${hiddenSpy.role}을(를) 유심히 보시오…"`
    : '현재 활동 중인 밀정은 거의 소탕된 듯하다.';

  return {
    ok: true,
    cracked: true,
    wasSpy: false,
    message: `⚖️ ${npc.name} 평정심 붕괴! 스파이는 아니었으나 입막음 320냥과 결정적 단서를 털어놨다: ${spyHint}`,
  };
}

/* ==================== ④ NPC 스파이 포섭 ==================== */
export function recruitNpcSpy(state, user, { npcId }, helpers) {
  const now = Date.now();
  const s = ensureUserVitalState(user);
  if (s.dead) return { ok: false, error: '☠️ 사망 상태입니다! 먼저 [🔥 복수귀로 환생하기]를 눌러 부활하세요!' };
  if (s.detainedUntil > now || s.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 정보원을 포섭할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId && x.status === 'active');
  if (!npc) return { ok: false, error: '포섭할 활동 중 NPC를 선택해 주세요.' };
  if (npc.recruitedBy === user.id) return { ok: false, error: '이미 당신의 비밀 정보원으로 포섭된 NPC입니다.' };
  if (s.ap < 2) return { ok: false, error: '정보원 포섭에는 행동력(AP) 2가 필요합니다.' };
  const cost = 350;
  if (s.silver < cost) return { ok: false, error: `매수 공작금 ${cost}냥이 부족합니다.` };

  s.ap -= 2;
  s.silver -= cost;
  npc.recruitedBy = user.id;
  s.intelUnlockedRound = state.market.round;
  s.fame += 30;
  grantEpithet(user, '그림자 정보상');

  const kickback = Math.round(npc.silver * 0.28);
  s.silver += kickback;
  return {
    ok: true,
    message: `🕵️ ${npc.districtName} ${npc.role} 「${npc.name}」을(를) 비밀 정보원으로 포섭했습니다! (상납금 +${kickback.toLocaleString()}냥 · 시세 기밀 해금)`,
  };
}

/** 공개 스냅샷용 초경량 NPC 목록 (isSpy 정체 비공개 · 카탈로그 복원 가능 필드 및 기본값 생략으로 Egress 60%+ 절감!) */
export function buildPublicNpcSnapshot(state) {
  const npcs = ensureNpcs(state);
  return npcs.map((npc) => {
    const o = {
      id: npc.id,
      name: npc.name,
      role: npc.role,
      sectId: npc.sectId,
      districtId: npc.districtId,
      power: npc.power,
      silver: npc.silver,
    };
    if (npc.bounty > 0) o.bounty = npc.bounty;
    if ((npc.composure ?? 100) < 100) o.composure = npc.composure;
    if (npc.status && npc.status !== 'active') o.status = npc.status;
    if (npc.spyExposed) o.spyExposed = true;
    if (npc.recruitedBy) o.recruited = true;
    if (npc.playerKills > 0) o.playerKills = npc.playerKills;
    return o;
  });
}
