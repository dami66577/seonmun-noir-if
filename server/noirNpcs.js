/**
 * 선문야사: 흑야 IF — 살아있는 항구 NPC 50인 생태계
 * - 10개 부두 구역 × 5명 = 총 50명의 거물·밀수꾼·간부·세관원·정보상·살수 배치
 * - 1:1 비무 강탈 / 살수막 암살 처단 / 평정심 균열 심문(밀정 색출) / 큰손 협박 / 스파이 포섭 지원
 * - 처단/입원된 NPC는 일정 시간 후 부활하며, 매일 00:00 KST 정산 시 상태가 리프레시됩니다.
 */
import crypto from 'node:crypto';
import { formatKr } from '../vendor/narrative_kr/koreanPostposition.js';
import { SECTS, SECT_MAP, DISTRICTS, DISTRICT_MAP, COMMODITY_MAP } from './catalog.js';
import { ensureNoirState, pushKillFeed } from './noirOps.js';

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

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

const GIVEN_NAMES = [
  '무영', '청풍', '적월', '소연', '진호', '하랑', '태산', '은설', '도현', '비화',
  '철웅', '서진', '명월', '강철', '유리', '승우', '화란', '백호', '연우', '지혁',
  '수아', '흑풍', '세준', '가람', '민석', '채린', '건우', '다혜', '시우', '예진',
  '현우', '소희', '재민', '지안', '동혁', '윤서', '성민', '하은', '준호', '나연',
  '경수', '보라', '기철', '수진', '태오', '미란', '영준', '혜원', '상훈', '지영',
];

const ROLES = [
  { role: '보세창고 관리인', power: 42, silver: 780, cargo: 'white_sugar', qty: 2, alibi: '자정 내내 창고 자물쇠를 지키고 있었다고 주장한다.' },
  { role: '밀수선 갑판장', power: 55, silver: 1150, cargo: 'raw_sugar', qty: 4, alibi: '안개 때문에 부두 밖에서 닻을 내리고 있었다고 말한다.' },
  { role: '낙하가 작전 브로커', power: 48, silver: 1650, cargo: 'secret_ledger', qty: 1, alibi: '호가판 마감 정산을 하느라 밖을 나간 적이 없다고 우긴다.' },
  { role: '뒷골목 해결사', power: 68, silver: 950, cargo: 'black_tea', qty: 3, alibi: '밤새 국수집 구석에서 술만 마셨다고 둘러댄다.' },
  { role: '세관 비리 감찰관', power: 58, silver: 1450, cargo: 'pocket_watch', qty: 1, alibi: '정기 순찰 일지를 작성 중이었다며 도장을 내민다.' },
];

const CONTRADICTIONS = [
  '구두 밑창에 한빙부두 특유의 젖은 석탄재와 백당 가루가 묻어 있다!',
  '주머니에서 방금 끊긴 심야 공중전화 영수증과 적 진영 암호표가 떨어졌다!',
  '손목시계가 세관 검문 시각보다 정확히 40분 늦춰져 조작되어 있다!',
  '외투 안쪽에서 위조된 선박 통행증과 검은돈 전표 사본이 발견됐다!',
  '담뱃갑 안쪽에 적대 진영 접선 주파수(97.4 MHz)가 적혀 있다!',
];

/** 50명의 살아있는 항구 NPC 초기 생성 (10개 구역 × 5명, 8명 비밀 밀정) */
export function createInitialNpcs() {
  const npcs = [];
  const spyIndices = new Set([2, 8, 14, 19, 25, 31, 38, 44]);
  for (let i = 0; i < 50; i++) {
    const dist = DISTRICTS[i % DISTRICTS.length];
    const sect = SECTS[i % SECTS.length];
    const tpl = ROLES[i % ROLES.length];
    const isSpy = spyIndices.has(i);
    const spyForSide = isSpy ? (sect.side === 'baek' ? 'heuk' : 'baek') : null;
    npcs.push({
      id: `npc_${String(i + 1).padStart(2, '0')}`,
      name: `${SURNAMES[i]}${GIVEN_NAMES[i]}`,
      role: tpl.role,
      sectId: sect.id,
      sectName: sect.name,
      side: sect.side,
      districtId: dist.id,
      districtName: dist.shortName || dist.name,
      power: tpl.power + ((i * 7) % 24),
      silver: tpl.silver + ((i * 130) % 900),
      cargoId: tpl.cargo,
      cargoQty: tpl.qty,
      bounty: isSpy ? 450 : (i % 6 === 0 ? 300 : 0),
      composure: 100, // 심문 평정심 게이지 (100 -> 0 자백!)
      isSpy, // 서버 비공개!
      spyForSide,
      spyExposed: false,
      recruitedBy: null, // 포섭한 유저 ID
      alibi: tpl.alibi,
      contradiction: CONTRADICTIONS[i % CONTRADICTIONS.length],
      status: 'active', // 'active' | 'hospital' | 'dead' | 'jailed'
      statusUntil: 0,
      lastActionBy: '',
    });
  }
  return npcs;
}

export function ensureNpcs(state) {
  const n = ensureNoirState(state);
  if (!Array.isArray(n.npcs) || n.npcs.length < 50) {
    n.npcs = createInitialNpcs();
  }
  const now = Date.now();
  for (const npc of n.npcs) {
    if (npc.status !== 'active' && npc.statusUntil && npc.statusUntil <= now) {
      npc.status = 'active';
      npc.statusUntil = 0;
      npc.composure = 100;
      npc.silver = Math.max(npc.silver, 650 + randInt(100, 600));
    }
  }
  return n.npcs;
}

/** 매일 자정 정산 시 NPC 생태계 리프레시 (부활 + 자금 보충 + 일부 구역 순환 이동) */
export function refreshNpcsDaily(state) {
  const npcs = ensureNpcs(state);
  for (let i = 0; i < npcs.length; i++) {
    const npc = npcs[i];
    npc.status = 'active';
    npc.statusUntil = 0;
    npc.composure = 100;
    npc.silver = clamp((npc.silver || 700) + randInt(200, 450), 600, 3200);
    if (i % 3 === 0) {
      const nextDist = DISTRICTS[(i + (state.season?.day || 1)) % DISTRICTS.length];
      npc.districtId = nextDist.id;
      npc.districtName = nextDist.shortName || nextDist.name;
    }
  }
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
  const npcs = ensureNpcs(state);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc) return { ok: false, error: '대상 NPC를 찾을 수 없습니다.' };
  if (npc.status !== 'active') {
    return { ok: false, error: `${npc.name}은(는) 현재 행동 불능(${npc.status === 'dead' ? '처단됨' : '입원/수감 중'}) 상태입니다.` };
  }
  const distMeta = DISTRICT_MAP[npc.districtId];
  if (distMeta?.isSanctuary) {
    return { ok: false, error: `${distMeta.name}은(는) 중립 성지 불가침 구역입니다. 다른 부두의 NPC를 노리세요!` };
  }
  if (user.season.ap < 2) return { ok: false, error: '행동력(AP)이 2 필요합니다.' };

  user.season.ap -= 2;
  const sect = SECT_MAP[user.season.sectId];
  const myPower = 52 + Math.min(35, Math.floor((user.season.fame || 0) / 35)) + (sect?.attackMult ? Math.round((sect.attackMult - 1) * 40) : 0) + randInt(-12, 18);
  const npcPower = npc.power + randInt(-10, 14);
  const won = myPower >= npcPower;

  if (!won) {
    const loss = Math.min(user.season.silver || 0, 120);
    user.season.silver = Math.max(0, (user.season.silver || 0) - loss);
    user.season.hospitalUntil = now + 10 * 60 * 1000;
    user.season.hospitalReason = `${npc.districtName}에서 ${npc.role} ${npc.name}에게 역관광당해 백약의원 10분 입원!`;
    const msg = `🚑 [NPC 역관광!] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 습격 실패 → 백약의원 10분 후송!`;
    pushKillFeed(state, { kind: 'blood', text: msg });
    helpers.addSystemChat(state, 'all', msg, user.season.sectId);
    return { ok: true, won: false, message: `🚑 ${npc.name}의 반격에 쓰러졌습니다! (-${loss}냥 · 백약의원 10분 입원)` };
  }

  const lootSilver = clamp(Math.round(npc.silver * 0.35), 180, 650);
  npc.silver = Math.max(200, npc.silver - lootSilver);
  user.season.silver += lootSilver;
  user.season.fame += 32;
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

  // 구역 영향력 반영 (적대 진영 NPC 제압 시 +8)
  const dState = state.districts?.[npc.districtId];
  if (dState && sect && (sect.side === 'baek' || sect.side === 'heuk') && npc.side !== sect.side) {
    if (sect.side === 'baek') dState.baekScore = clamp((dState.baekScore || 50) + 8, 0, 100);
    else dState.heukScore = clamp((dState.heukScore || 50) + 8, 0, 100);
  }

  const msg = `⚔️ [NPC 강탈] ${user.displayName}, ${npc.districtName} ${npc.role} ${npc.name} 제압! (+${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote})`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  return {
    ok: true,
    won: true,
    message: `⚔️ ${npc.name} (${npc.role}) 제압 성공! 은화 +${lootSilver.toLocaleString()}냥${cargoNote}${bountyNote} · 명성 +32`,
  };
}

/* ==================== ② 살수막 암살 처단 (NPC 즉결 제거) ==================== */
export function assassinateNpc(state, user, { npcId }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 살수막 암살을 실행할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state);
  const npc = npcs.find((x) => x.id === npcId);
  if (!npc || npc.status !== 'active') {
    return { ok: false, error: '처단 가능한 활동 중 NPC를 선택해 주세요.' };
  }
  if (user.season.ap < 3) return { ok: false, error: '살수막 암살에는 행동력(AP) 3이 필요합니다.' };
  if (user.season.silver < 180) return { ok: false, error: '암살 도구·살수막 의뢰비 180냥이 부족합니다.' };

  user.season.ap -= 3;
  user.season.silver -= 180;
  user.season.heat = clamp((user.season.heat || 0) + 22, 0, 100);

  const loot = clamp(Math.round(npc.silver * 0.55), 320, 950) + (npc.bounty || 0);
  user.season.silver += loot;
  user.season.fame += 55;
  user.season.npcKills = (user.season.npcKills || 0) + 1;
  npc.bounty = 0;
  npc.status = 'dead';
  npc.statusUntil = now + 35 * 60 * 1000;
  npc.lastActionBy = user.displayName;
  grantEpithet(user, '살수막 청부업자');

  const msg = `☠️ [살수막 처단] ${user.displayName}, ${npc.districtName} ${npc.role} 「${npc.name}」 암살 완료! (전리품 ${loot.toLocaleString()}냥)`;
  pushKillFeed(state, { kind: 'blood', text: msg });
  helpers.addSystemChat(state, 'all', msg, user.season.sectId);
  helpers.addNews(state, {
    category: '암살',
    headline: formatKr('[심야 피살] {dist} {role} {npc}, 뒷골목서 살수막에 당해!', {
      dist: npc.districtName,
      role: npc.role,
      npc: npc.name,
    }),
    subhead: `현장서 검은 비수 발견 · 세관 감찰반 긴급 출동`,
    body: formatKr('빗속 {dist} 골목에서 {sect} 소속 {npc|이/가} 정체불명의 암살자에게 쓰러진 채 발견됐다.', {
      dist: npc.districtName,
      sect: npc.sectName,
      npc: npc.name,
    }),
    authorName: '흑야판 사건부',
    authorSect: user.season.sectId,
  });

  return {
    ok: true,
    message: `☠️ 살수막 암살 완료! ${npc.name} 처단 · 은화 +${loot.toLocaleString()}냥 · 명성 +55 (주의도 +22)`,
  };
}

/* ==================== ③ 법정/밀정 심문 (평정심 균열 게이지 5단계!) ==================== */
export function interrogateNpc(state, user, { npcId, tactic }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 심문할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state);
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
    user.season.silver += 550;
    user.season.fame += 65;
    user.season.intelUnlockedRound = state.market.round;
    grantEpithet(user, '백야의 심문관');

    const msg = `⚖️ [밀정 자백!] ${user.displayName}, 심문 끝에 ${npc.sectName} 이중첩자 「${npc.name}」 정체 폭로! (+550냥 · 기밀 시세 해금)`;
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
    return {
      ok: true,
      cracked: true,
      wasSpy: true,
      message: `💥 [진짜 밀정 자백 성공!] ${npc.name}은 적 진영 스파이였다! 포상 +550냥 · 명성 +65 · 다음 라운드 시세 기밀 해금!`,
    };
  }

  // 결백하지만 뒷골목 비자금/단서 실토
  npc.composure = 100;
  const hushSilver = 200;
  user.season.silver += hushSilver;
  user.season.fame += 20;
  const hiddenSpy = npcs.find((x) => x.isSpy && !x.spyExposed && x.status === 'active');
  const spyHint = hiddenSpy
    ? `밀정 제보: "${hiddenSpy.districtName} 쪽 ${hiddenSpy.role}을(를) 유심히 보시오…"`
    : '현재 활동 중인 밀정은 거의 소탕된 듯하다.';

  return {
    ok: true,
    cracked: true,
    wasSpy: false,
    message: `⚖️ ${npc.name} 평정심 붕괴! 스파이는 아니었으나 입막음 200냥과 결정적 단서를 털어놨다: ${spyHint}`,
  };
}

/* ==================== ④ NPC 스파이 포섭 & NPC 큰손 협박 ==================== */
export function recruitNpcSpy(state, user, { npcId }, helpers) {
  const now = Date.now();
  if (user.season.detainedUntil > now || user.season.hospitalUntil > now) {
    return { ok: false, error: '유치장 수감 또는 입원 중에는 정보원을 포섭할 수 없습니다.' };
  }
  const npcs = ensureNpcs(state);
  const npc = npcs.find((x) => x.id === npcId && x.status === 'active');
  if (!npc) return { ok: false, error: '포섭할 활동 중 NPC를 선택해 주세요.' };
  if (npc.recruitedBy === user.id) return { ok: false, error: '이미 당신의 비밀 정보원으로 포섭된 NPC입니다.' };
  if (user.season.ap < 2) return { ok: false, error: '정보원 포섭에는 행동력(AP) 2가 필요합니다.' };
  const cost = 280;
  if (user.season.silver < cost) return { ok: false, error: `매수 공작금 ${cost}냥이 부족합니다.` };

  user.season.ap -= 2;
  user.season.silver -= cost;
  npc.recruitedBy = user.id;
  user.season.intelUnlockedRound = state.market.round;
  user.season.fame += 28;
  grantEpithet(user, '그림자 정보상');

  const kickback = Math.round(npc.silver * 0.25);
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
