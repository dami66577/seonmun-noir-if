/**
 * 선문야사: 흑야 IF — 살아있는 항구 NPC 100인 생태계 & 자동 충원(50명 이하 → 100명)
 * - 10개 부두 구역 × 10명 = 총 100명의 거물·밀수꾼·간부·세관원·정보상·살수 상시 활동
 * - 활동 중인 NPC가 50명 이하로 줄어들면 죽거나 쓰러진 자리를 새 조직원으로 즉시 채워 100명 정원 자동 복구!
 * - 화끈한 즉결 처단(살수막 암살 · 연쇄 킬스트릭 · 고액 전리품 & 화물 드랍), 1:1 비무 강탈, 평정심 균열 심문, 스파이 포섭 지원
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import { SECTS, SECT_MAP, DISTRICTS, DISTRICT_MAP, COMMODITY_MAP } from './catalog.js';
import { ensureNoirState, pushKillFeed } from './noirOps.js';

export const NPC_TARGET_COUNT = 100;
export const NPC_REFILL_THRESHOLD = 50;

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
  { role: '세관 비리 감찰관', power: 56, silver: 2100, cargo: 'pocket_watch', qty: 1, alibi: '정기 순찰 일지를 작성 중이었다며 도장을 내민다.' },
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

/** 활동 중인 NPC가 50명 이하로 줄어들면 즉시 새 조직원들을 충원해 100명 정원 복구! */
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

  // 기존 50인 구버전 저장 데이터였다면 즉시 100명으로 확장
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
    const msg = `🚢 [제${n.npcWave}차 암흑가 대규모 충원!] 항구 생존 인원이 ${alive.length}명까지 줄어들어 신규 조직원 ${missing}명이 제0부두에 대거 입항했습니다! (활동 중 100명)`;
    pushKillFeed(state, { kind: 'turf', text: msg });
    helpers?.addSystemChat?.(state, 'all', msg);
    helpers?.addNews?.(state, {
      category: '충원',
      headline: `피바람 분 제0부두 — 생존 ${alive.length}명 붕괴에 신규 조직원 ${missing}명 긴급 증원!`,
      subhead: `제${n.npcWave}차 야간 여객선 입항 · 새 거물·밀수꾼·이중첩자 100인 체제 재편`,
      body: `연이은 심야 처단과 습격으로 항구 인력이 절반 이하로 급감하자, 12선문 본부와 외지 암흑가에서 새 얼굴 ${missing}명을 대거 내려보냈다.`,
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
  // 비무로 입원/수감된 NPC는 시간 경과 시 복귀 (처단된 dead NPC는 50명 이하 충원 웨이브까지 사망 유지!)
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

/* ==================== ① NPC 습격 · 1:1 비무 강탈 ==================== */
export function duelNpc(state, user, { npcId }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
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
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };

  user.season.ap -= 2;
  const sect = SECT_MAP[user.season.sectId];
  const myPower = 56 + Math.min(38, Math.floor((user.season.fame || 0) / 35)) + (sect?.attackMult ? Math.round((sect.attackMult - 1) * 40) : 0) + randInt(-10, 18);
  const npcPower = npc.power + randInt(-12, 12);
  const won = myPower >= npcPower;

  if (!won) {
    const loss = Math.min(user.season.silver || 0, 180);
    user.season.silver = Math.max(0, (user.season.silver || 0) - loss);
    user.season.hospitalUntil = now + 10 * 60 * 1000;
    user.season.hospitalReason = `${npc.districtName}에서 ${npc.role} ${npc.name}에게 역관광당해 백약의원 10분 입원!`;
    const msg = `🚑 [NPC 역관광!] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 습격 실패 → 백약의원 10분 후송!`;
    pushKillFeed(state, { kind: 'blood', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    return { ok: true, won: false, message: `🚑 ${npc.name}의 반격에 쓰러졌습니다! (-${loss}냥 · 백약의원 10분 입원)` };
  }

  const lootSilver = clamp(Math.round(npc.silver * 0.4), 260, 1100);
  npc.silver = Math.max(200, npc.silver - lootSilver);
  user.season.silver += lootSilver;
  user.season.fame += 36;
  user.season.heat = clamp((user.season.heat || 0) + 10, 0, 100);
  user.season.npcKills = (user.season.npcKills || 0) + 1;

  let cargoNote = '';
  const cargoItem = COMMODITY_MAP[npc.cargoId];
  if (cargoItem) {
    const qty = Math.min(2, npc.cargoQty || 1);
    user.season.inventory[npc.cargoId] = (user.season.inventory[npc.cargoId] || 0) + qty;
    cargoNote = ` + ${cargoItem.name} ×${qty}`;
  }

  let bountyNote = '';
  if (npc.bounty > 0) {
    user.season.silver += npc.bounty;
    bountyNote = ` + 현상금 ${npc.bounty.toLocaleString()}냥`;
    npc.bounty = 0;
  }

  npc.status = 'hospital';
  npc.statusUntil = now + 20 * 60 * 1000;
  npc.lastActionBy = user.displayName;
  if (user.season.npcKills >= 3) grantEpithet(user, '부두의 사신');

  const dState = state.districts?.[npc.districtId];
  if (dState && sect && (sect.side === 'baek' || sect.side === 'heuk') && npc.side !== sect.side) {
    if (sect.side === 'baek') dState.baekScore = clamp((dState.baekScore || 50) + 8, 0, 100);
    else dState.heukScore = clamp((dState.heukScore || 50) + 8, 0, 100);
  }

  const refill = maybeRefillNpcWave(state, helpers);
  const refillNote = refill.refilled ? ` 🚢 (생존 50명 돌파 → 신규 ${refill.added}명 충원!)` : '';

  const msg = `⚔️ [NPC 강탈] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 피떡 제압! (+${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote})`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    won: true,
    message: `⚔️ ${npc.name} (${npc.role}) 제압 성공! 은화 +${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote} · 명성 +36${refillNote}`,
  };
}

/* ==================== ② 살수막 화끈한 즉결 처단 (NPC 영구 사망 → 50명 이하 시 100명 충원!) ==================== */
export function assassinateNpc(state, user, { npcId }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 살수막 처단을 실행할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc || npc.status !== 'active') {
    return { ok: false, error: '처단 가능한 활동 중 NPC를 선택해 주세요.' };
  }
  if (user.season.ap < 2) return { ok: false, error: '화끈한 즉결 처단에는 행동력(AP) 2가 필요합니다.' };
  if (user.season.silver < 120) return { ok: false, error: '암살 도구·살수막 비용 120냥이 부족합니다.' };

  user.season.ap -= 2;
  user.season.silver -= 120;
  user.season.heat = clamp((user.season.heat || 0) + 18, 0, 100);

  user.season.npcKills = (user.season.npcKills || 0) + 1;
  const streakBonus = Math.min(500, (user.season.npcKills % 5 === 0 ? 500 : user.season.npcKills % 3 === 0 ? 250 : 0));
  const loot = clamp(Math.round(npc.silver * 0.65), 480, 1800) + (npc.bounty || 0) + streakBonus;
  user.season.silver += loot;
  user.season.fame += 60;

  let dropNote = '';
  const cargoItem = COMMODITY_MAP[npc.cargoId];
  if (cargoItem) {
    const qty = Math.min(2, npc.cargoQty || 1);
    user.season.inventory[npc.cargoId] = (user.season.inventory[npc.cargoId] || 0) + qty;
    dropNote = ` + ${cargoItem.name} ×${qty}`;
  }

  npc.bounty = 0;
  npc.status = 'dead';
  npc.statusUntil = 0; // 영구 처단 (50명 이하 웨이브 충원 시 새 인물로 교체!)
  npc.lastActionBy = user.displayName;
  grantEpithet(user, '살수막 청부업자');
  if (user.season.npcKills >= 5) grantEpithet(user, '제0부두 학살자');
  if (user.season.npcKills >= 15) grantEpithet(user, '흑야의 사신왕');

  const flavor = KILL_FLAVORS[randInt(0, KILL_FLAVORS.length - 1)];
  const streakTag = streakBonus > 0 ? ` 🔥 [${user.season.npcKills}킬 보너스 +${streakBonus}냥!]` : '';

  const activeLeft = npcs.filter((x) => x.status === 'active').length;
  const msg = `☠️ [즉결 처단 · 생존 ${activeLeft}/100] ${user.displayName}, ${npc.districtName} ${npc.role} 「${npc.name}」 처형! (+${loot.toLocaleString()}냥${dropNote}${streakTag})`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  helpers.addNews(state, {
    category: '처단',
    headline: formatKr('[심야 처형] {dist} {role} {npc}, {user} 손에 흔적 없이 제거!', {
      dist: npc.districtName,
      role: npc.role,
      npc: npc.name,
      user: user.displayName,
    }),
    subhead: `항구 생존 NPC ${activeLeft}/100명 · 전리품 ${loot.toLocaleString()}냥 탈취`,
    body: formatKr('{user|이/가} {npc|을/를} {flavor}', {
      user: user.displayName,
      npc: npc.name,
      flavor,
    }),
    authorName: '흑야판 사건부',
    authorSect: user.season.sectId,
  });

  const refill = maybeRefillNpcWave(state, helpers);
  const refillNote = refill.refilled ? ` 🚢 [생존 50명 도달! 신규 조직원 ${refill.added}명 100명 정원 긴급 충원!]` : '';

  return {
    ok: true,
    killed: true,
    activeLeft: refill.activeCount,
    message: `☠️ ${npc.name} 즉결 처단! ${flavor} (+${loot.toLocaleString()}냥${dropNote}${streakTag} · 명성 +60 · 남은 활동 NPC ${refill.activeCount}/100명)${refillNote}`,
  };
}

/* ==================== ③ 법정/밀정 심문 (평정심 균열 게이지 5단계!) ==================== */
export function interrogateNpc(state, user, { npcId, tactic }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 심문할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc || npc.status !== 'active') {
    return { ok: false, error: '심문 가능한 활동 중 NPC를 선택해 주세요.' };
  }
  if (user.season.ap < 1) return { ok: false, error: '심문에는 행동력(AP) 1이 필요합니다.' };

  user.season.ap -= 1;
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
    user.season.silver += 950;
    user.season.fame += 75;
    user.season.intelUnlockedRound = state.market.round;
    grantEpithet(user, '백야의 심문관');

    const msg = `⚖️ [밀정 자백!] ${user.displayName}, 심문 끝에 ${npc.sectName} 이중첩자 「${npc.name}」 정체 폭로! (+950냥 · 기밀 시세 해금)`;
    pushKillFeed(state, { kind: 'purge', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    helpers.addNews(state, {
      category: '심문',
      headline: formatKr('[충격 자백] {user}, 심문실서 이중첩자 {npc} 평정심 완전 붕괴시켜!', {
        user: user.displayName,
        npc: npc.name,
      }),
      subhead: `"{clue}" 결정적 모순에 무릎 꿇어 · 유치장 즉각 압송`,
      body: formatKr('{user|이/가} 치밀한 알리바이 추궁 끝에 {sect} 내부에 암약하던 밀정 {npc|을/를} 색출해냈다.', {
        user: user.displayName,
        sect: npc.sectName,
        npc: npc.name,
      }),
      authorName: '흑야판 정치부',
      authorSect: user.season.sectId,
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
  user.season.silver += hushSilver;
  user.season.fame += 22;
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
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 정보원을 포섭할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state, helpers);
  const npc = npcs.find((x) => x.id === npcId && x.status === 'active');
  if (!npc) return { ok: false, error: '포섭할 활동 중 NPC를 선택해 주세요.' };
  if (npc.recruitedBy === user.id) return { ok: false, error: '이미 당신의 비밀 정보원으로 포섭된 NPC입니다.' };
  if (user.season.ap < 2) return { ok: false, error: '정보원 포섭에는 행동력(AP) 2가 필요합니다.' };
  const cost = 350;
  if (user.season.silver < cost) return { ok: false, error: `매수 공작금 ${cost}냥이 부족합니다.` };

  user.season.ap -= 2;
  user.season.silver -= cost;
  npc.recruitedBy = user.id;
  user.season.intelUnlockedRound = state.market.round;
  user.season.fame += 30;
  grantEpithet(user, '그림자 정보상');

  const kickback = Math.round(npc.silver * 0.28);
  user.season.silver += kickback;
  return {
    ok: true,
    message: `🕵️ ${npc.districtName} ${npc.role} 「${npc.name}」을(를) 비밀 정보원으로 포섭했습니다! (상납금 +${kickback.toLocaleString()}냥 · 시세 기밀 해금)`,
  };
}

/** 공개 스냅샷용 NPC 목록 (isSpy 정체는 절대 비공개!) */
export function buildPublicNpcSnapshot(state) {
  const npcs = ensureNpcs(state);
  return npcs.map((npc) => ({
    id: npc.id,
    name: npc.name,
    role: npc.role,
    sectId: npc.sectId,
    sectName: npc.sectName,
    side: npc.side,
    districtId: npc.districtId,
    districtName: npc.districtName,
    power: npc.power,
    silver: npc.silver,
    cargoId: npc.cargoId,
    cargoQty: npc.cargoQty,
    bounty: npc.bounty,
    composure: npc.composure,
    spyExposed: Boolean(npc.spyExposed),
    recruited: Boolean(npc.recruitedBy),
    status: npc.status,
    statusUntil: npc.statusUntil || 0,
    lastActionBy: npc.lastActionBy || '',
  }));
}
