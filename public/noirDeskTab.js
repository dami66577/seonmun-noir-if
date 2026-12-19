/**
 * 선문야사: 흑야 IF — 「암흑 공작소」 전용 탭 (보물상자 1·2티어 + 50인 NPC + 위장업소 세탁)
 */
import { noirSfx } from './noirSound.js';

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

let npcFilterDist = 'mine'; // 'mine' | 'all' | 'bounty' | districtId
let radioFreq = 90.4;
let lastRadioResult = null;
let selectedBarIngs = new Set(['liquor', 'sugar_syrup']);

export function renderNoirDeskTab(container, { state, catalog, callRpc, toast }) {
  const me = state.me;
  const noir = state.noir || {};
  const districts = catalog.districts || [];
  const sectNameById = Object.fromEntries((catalog.sects || []).map((s) => [s.id, s.name]));
  const distNameById = Object.fromEntries(districts.map((d) => [d.id, d.shortName || d.name]));
  const npcs = (noir.npcs || []).map((x) => ({
    ...x,
    status: x.status || 'active',
    composure: x.composure ?? 100,
    bounty: x.bounty || 0,
    sectName: x.sectName || sectNameById[x.sectId] || x.sectId,
    districtName: x.districtName || distNameById[x.districtId] || x.districtId,
  }));
  const myDistId = me?.currentDistrictId || 'hwahu_bakery';
  const now = Date.now();

  const nemesisSet = new Set(me?.nemesisNpcIds || []);
  const wantedSectMap = Object.fromEntries((me?.sectWanted || []).map((w) => [w.sectId, w]));
  const activeNpcCount = npcs.filter((x) => x.status === 'active').length;
  const activeNemesisCount = npcs.filter((x) => x.status === 'active' && nemesisSet.has(x.id)).length;
  const wantedNpcCount = npcs.filter((x) => x.status === 'active' && wantedSectMap[x.sectId]).length;

  const filteredNpcs = npcs.filter((x) => {
    if (npcFilterDist === 'nemesis') return nemesisSet.has(x.id) && x.status === 'active';
    if (npcFilterDist === 'wanted') return Boolean(wantedSectMap[x.sectId]) && x.status === 'active';
    if (npcFilterDist === 'mine') return x.districtId === myDistId;
    if (npcFilterDist === 'bounty') return (x.bounty || 0) > 0 && x.status === 'active';
    if (npcFilterDist === 'all') return true;
    return x.districtId === npcFilterDist;
  });

  const visitor = me?.myDeskVisitor || null;
  const breach = me?.myBreach || null;
  const patron = noir.barPatron || { name: '안개 속 손님', mood: '한 잔 주문하려 한다' };
  const barIngs = noir.barIngredients || [];
  const fronts = noir.frontBusinesses || [];
  const myFronts = me?.fronts || {};
  const myEpithets = me?.epithets || [];
  const hp = me?.hp ?? 100;
  const maxHp = me?.maxHp ?? 100;
  const isDead = Boolean(me?.dead);
  const nextLife = (me?.reincarnations || 0) + 2;
  const revengeActive = (me?.revengeBuffUntil || 0) > now;

  container.innerHTML = `
    ${isDead ? `
      <section class="panel" style="margin-bottom:16px;border:2px solid var(--seal);background:linear-gradient(135deg, color-mix(in srgb, var(--seal) 26%, var(--surface)), color-mix(in srgb, #14080c 92%, var(--surface)))" role="alert">
        <div class="section-head">
          <h2 style="color:#ff7b7b">☠️ [제${me.dead.lifeNumber || 1}생 비명횡사!] ${esc(me.dead.sectName)} 다굴에 사망했습니다!</h2>
          <button type="button" id="deskReincarnateBtn" class="btn-danger-sm" style="padding:10px 16px;font-size:0.96rem">🔥 제${nextLife}생 복수귀로 환생하기</button>
        </div>
        <p class="muted-line" style="margin:0">
          ${esc(me.dead.cause)} · 강탈 은화 <strong style="color:#ff9494">-${(me.dead.droppedSilver || 0).toLocaleString()}냥</strong>이 가해 원수 NPC들의 현상금으로 적립됐습니다!
          지금 바로 환생하면 <strong>체력 100% + AP +4 + 15분 복수의 피 버프(원수 처단 +40% · 다굴 피해 -35%)</strong>를 받고 원수들을 사냥할 수 있습니다!
        </p>
      </section>
    ` : ''}

    ${myEpithets.length ? `
      <div class="intel-callout" style="margin-bottom:14px">
        <strong>🏅 내 해금 별호(칭호):</strong> ${myEpithets.map((e) => `<span class="flap-item" style="margin-right:4px">${esc(e)}</span>`).join('')}
      </div>
    ` : ''}

    <!-- ① 살아있는 항구 100인 NPC 명단 (5명 이하 시 100명 충원 · 조직 현상수배 다굴 · 사망/복수 환생) -->
    <section class="panel" style="margin-bottom:16px;border-top:3px solid var(--seal)">
      <div class="section-head">
        <h2>👥 항구 암흑가 100인 NPC 명단 (생존 ${activeNpcCount}/100명 · 5명 이하 시 100명 자동 충원!)</h2>
        <div class="trade-controls">
          <select id="npcFilterSelect" style="padding:6px 10px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
            <option value="mine" ${npcFilterDist === 'mine' ? 'selected' : ''}>📍 내 현재 부두 NPC</option>
            <option value="nemesis" ${npcFilterDist === 'nemesis' ? 'selected' : ''}>🩸 나를 죽인 원수 NPC (${activeNemesisCount}명)</option>
            <option value="wanted" ${npcFilterDist === 'wanted' ? 'selected' : ''}>🚨 나를 수배 중인 조직원 (${wantedNpcCount}명)</option>
            <option value="bounty" ${npcFilterDist === 'bounty' ? 'selected' : ''}>🎯 현상금 걸린 NPC</option>
            <option value="all" ${npcFilterDist === 'all' ? 'selected' : ''}>🌐 항구 전체 100명 보기</option>
            ${districts.map((d) => `<option value="${d.id}" ${npcFilterDist === d.id ? 'selected' : ''}>⚓ ${esc(d.shortName || d.name)}</option>`).join('')}
          </select>
        </div>
      </div>

      ${me && !isDead ? `
        <div class="intel-callout" style="margin-bottom:10px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px">
          <div style="flex:1;min-width:min(220px,100%)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
              <span>❤️ 내 체력 <strong>${hp}/${maxHp}</strong> ${(me.reincarnations || 0) > 0 ? `· 🔥 제${me.reincarnations + 1}생` : ''} ${revengeActive ? '· <strong style="color:#ff9494">🩸 복수의 피 활성 (+40% 보상 · 다굴 -35%)</strong>' : ''}</span>
              <span class="muted-line">${hp <= 35 ? '⚠️ 빈사! 다굴 맞으면 사망!' : '5분마다 +10 자연 회복'}</span>
            </div>
            <div class="faction-bar"><div class="${hp <= 35 ? 'bar-heuk' : 'bar-baek'}" style="width:${Math.round((hp / Math.max(1, maxHp)) * 100)}%"></div></div>
            ${(me.sectWanted || []).length ? `
              <div style="margin-top:6px">
                ${(me.sectWanted || []).map((w) => `<span class="customs-flag" style="margin-right:4px">🚨 ${esc(w.sectName)} 현상수배 ×${w.kills} (다굴 위험!)</span>`).join('')}
              </div>
            ` : '<div class="muted-line" style="margin-top:4px;font-size:0.84rem">현재 나를 현상수배 중인 조직이 없습니다. NPC를 처단하면 해당 조직이 우르르 몰려와 다굴칩니다!</div>'}
          </div>
          <div class="trade-controls">
            ${hp < maxHp ? `<button type="button" id="deskClinicRestBtn" class="btn-amber-sm">🩺 응급 치료 (${me.sectId === 'baekyak' ? '무료' : '250냥'})</button>` : ''}
            ${activeNemesisCount > 0 ? `<button type="button" id="deskFilterNemesisBtn" class="btn-danger-sm">🩸 원수 ${activeNemesisCount}명 보기</button>` : ''}
          </div>
        </div>
      ` : ''}

      <p class="muted-line" style="margin-bottom:10px">
        부두마다 10명씩 총 <strong>100명</strong>이 활동합니다. 한 명을 즉결 처단(2AP·120냥)하면 <strong>그 조직에 현상수배</strong>로 찍혀 동료 NPC들이 우르르 몰려와 다굴칩니다! 체력이 0이 되면 실제로 <strong>사망</strong>하고 빼앗긴 은화가 원수들 현상금에 얹어지며, <strong>🔥 복수귀로 환생</strong>해 복수 버프로 원수들을 찢어놓을 수 있습니다! 생존 NPC가 <strong>5명 이하</strong>가 되면 즉시 100명까지 대규모 충원됩니다.
      </p>
      <div class="grid-cards" style="max-height:480px;overflow-y:auto;padding-right:4px;padding-bottom:52px">
        ${filteredNpcs.length ? filteredNpcs.map((npc) => {
          const isDown = npc.status !== 'active';
          const isNemesis = nemesisSet.has(npc.id);
          const wantedInfo = wantedSectMap[npc.sectId];
          const statusLabel = npc.status === 'dead' ? '☠️ 처형됨' : npc.status === 'jailed' ? '🚔 수감됨' : npc.status === 'hospital' ? '🏥 입원 중' : '🟢 활동 중';
          const comp = npc.composure ?? 100;
          const compStage = comp <= 25 ? '균열 직전' : comp <= 50 ? '동공지진' : comp <= 75 ? '식은땀' : '평온';
          return `
            <article class="news-item" style="${isDown ? 'opacity:0.48' : isNemesis ? 'border:1px solid var(--seal);box-shadow:0 0 0 1px color-mix(in srgb, var(--seal) 40%, transparent)' : ''}">
              <div class="news-item-head" style="margin-bottom:4px">
                <strong>${isNemesis ? '🩸 ' : ''}${esc(npc.name)} · ${esc(npc.role)}</strong>
                <span>${statusLabel}</span>
              </div>
              <div class="muted-line" style="margin-bottom:6px">
                ${esc(npc.sectName)} · 📍 ${esc(npc.districtName)} · 전투력 <strong>${npc.power}</strong> · 은화 <strong class="price-tag">${(npc.silver || 0).toLocaleString()}냥</strong>
                ${isNemesis ? '<br><span class="customs-flag" style="background:color-mix(in srgb, var(--seal) 32%, transparent)">🩸 나를 죽인 전생의 원수! (처단 시 보상 +40% · 체력 +25)</span>' : ''}
                ${!isNemesis && wantedInfo && !isDown ? `<br><span class="customs-flag">🚨 나를 현상수배 중인 조직 (${esc(npc.sectName)} ×${wantedInfo.kills})</span>` : ''}
                ${npc.bounty > 0 ? `<br><span class="customs-flag">🎯 현상금 ${npc.bounty.toLocaleString()}냥</span>` : ''}
                ${npc.playerKills > 0 ? `<br><span class="muted-line">☠️ 유저 처치 전적 ${npc.playerKills}회</span>` : ''}
                ${npc.spyExposed ? '<br><span class="customs-flag">⚖️ 밀정 자백 완료!</span>' : ''}
                ${npc.recruited ? '<br><span class="owner-baek">🕵️ 포섭된 정보원</span>' : ''}
              </div>
              <div style="margin-bottom:8px">
                <div style="display:flex;justify-content:space-between;font-size:0.8rem" class="muted-line">
                  <span>심문 평정심 (${compStage})</span><strong>${comp}%</strong>
                </div>
                <div class="faction-bar"><div class="bar-heuk" style="width:${comp}%"></div></div>
              </div>
              <div class="trade-controls">
                <button type="button" class="btn-danger-sm" data-npc-act="npc.assassinate" data-npc-id="${npc.id}" ${!me || isDown || isDead ? 'disabled' : ''}>${isNemesis ? '🩸 원수 처단' : '☠️ 즉결 처단'}</button>
                <button type="button" class="btn-amber-sm" data-npc-act="npc.duel" data-npc-id="${npc.id}" ${!me || isDown || isDead ? 'disabled' : ''}>⚔️ 강탈</button>
                <button type="button" class="btn-ghost-sm" data-npc-int="press" data-npc-id="${npc.id}" ${!me || isDown || isDead ? 'disabled' : ''}>⚖️ 추궁</button>
                <button type="button" class="btn-ghost-sm" data-npc-int="present" data-npc-id="${npc.id}" ${!me || isDown || isDead ? 'disabled' : ''}>⚡ 이의</button>
                <button type="button" class="btn-ghost-sm" data-npc-act="npc.recruit_spy" data-npc-id="${npc.id}" ${!me || isDown || isDead ? 'disabled' : ''}>🕵️ 포섭</button>
              </div>
            </article>
          `;
        }).join('') : '<p class="muted-line">선택한 조건에 해당하는 NPC가 없습니다. 위 필터에서 "항구 전체 100명 보기"를 선택해 보세요!</p>'}
      </div>
    </section>

    <!-- ② 위장 업소(약국 · 국수집 · 심야 다방) 자금 세탁 -->
    <section class="panel" style="margin-bottom:16px;border-top:3px solid var(--jade)">
      <div class="section-head">
        <h2>💊🍜 위장 업소 자금 세탁 (약국 · 국수집 · 심야 다방)</h2>
        <span class="muted-line">큰손 자금 세탁 (500~15,000냥) + 매일 자정 수익</span>
      </div>
      <div class="pixel-scene-banner is-wide">
        <img src="/assets/pixel/scene_backalley_fronts.png" alt="유명골목 위장업소 거리 — 백약 약국, 심야 국수집, 낙하가 다방" loading="lazy">
        <span class="pixel-scene-caption">유명골목 심야 위장업소 거리 · 백약 약국 / 국수집 / 낙하가 다방</span>
      </div>
      <div class="grid-cards" style="margin-bottom:12px">
        ${fronts.map((fb) => {
          const lv = myFronts[fb.id] || 0;
          const nextCost = lv === 0 ? fb.buyCost : fb.upgradeCost * lv;
          const iconSrc = `/assets/pixel/icons/${encodeURIComponent(fb.id)}.png`;
          return `
            <div class="news-item">
              <div class="news-item-head" style="margin-bottom:6px;align-items:center">
                <div class="front-head-with-icon">
                  <img class="pixel-icon-lg" src="${iconSrc}" alt="${esc(fb.name)}" loading="lazy">
                  <strong>${esc(fb.name)}</strong>
                </div>
                <span>${lv > 0 ? `<strong style="color:var(--jade)">보유 Lv.${lv}</strong>` : '미보유'}</span>
              </div>
              <p class="muted-line" style="margin:0 0 8px">${esc(fb.bonusDesc)}<br>매일 자정 수익: <strong>${(Math.max(1, lv) * fb.dailyPassive).toLocaleString()}냥</strong></p>
              <div class="trade-controls">
                ${lv < 3 ? `<button type="button" class="btn-amber-sm" data-front-buy="${fb.id}" ${!me ? 'disabled' : ''}>${lv === 0 ? `인수 (${nextCost.toLocaleString()}냥)` : `Lv.${lv + 1} 확장 (${nextCost.toLocaleString()}냥)`}</button>` : '<span class="muted-line">MAX Lv.3</span>'}
                ${lv > 0 ? `<button type="button" class="btn-ghost-sm" data-front-launder="${fb.id}" ${!me ? 'disabled' : ''}>🧼 2,000냥 세탁 (1AP)</button>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${Object.values(myFronts).some((v) => v > 0) ? `
        <form id="frontLaunderForm" class="chat-form">
          <select name="frontId" style="padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
            ${fronts.filter((f) => (myFronts[f.id] || 0) > 0).map((f) => `<option value="${f.id}">${f.icon} ${esc(f.name)} (Lv.${myFronts[f.id]})</option>`).join('')}
          </select>
          <input type="number" name="amount" value="3000" min="500" max="15000" step="500" style="max-width:160px" placeholder="세탁 원금 (500~15,000)">
          <button type="submit" class="btn-amber-sm" ${!me ? 'disabled' : ''}>🧼 자금 세탁 실행 (1AP)</button>
        </form>
      ` : ''}
    </section>

    <div class="grid-equal" style="margin-bottom:16px">
      <!-- ③ 제0부두 세관 검문소 서류 심사 -->
      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>🛂 제0부두 세관 검문소 (서류 대조 심사)</h2>
          <span class="muted-line">1AP · 모순 적발 또는 뒷돈 수령</span>
        </div>
        <div class="pixel-scene-banner">
          <img src="/assets/pixel/scene_customs_checkpoint.png" alt="제0부두 세관 검문소와 한빙보세창고" loading="lazy">
          <span class="pixel-scene-caption">SCENE 00 · 제0부두 세관 검문소 &amp; 보세창고</span>
        </div>
        ${visitor ? `
          <div class="intel-callout" style="margin-bottom:10px">
            <strong>입항객: ${esc(visitor.name)}</strong> (${esc(visitor.sectName)} · 출항: ${esc(visitor.originPort)})<br>
            화물: <strong>${esc(visitor.cargoLabel)}</strong><br>
            관인: <strong>${esc(visitor.seal)}</strong><br>
            통행증 만료: <strong>${visitor.expiryDay}일차</strong> (오늘: <strong>${visitor.currentDay}일차</strong>)<br>
            신고 중량: <strong>${visitor.declaredKg}kg</strong> / 저울 실측: <strong>${visitor.actualKg}kg</strong>
            ${visitor.bribeOffer > 0 ? `<br><span class="customs-flag">💵 은밀한 뒷돈 제안: ${visitor.bribeOffer.toLocaleString()}냥</span>` : ''}
          </div>
          <div class="trade-controls">
            <button type="button" class="btn-amber-sm" data-customs-judge="approve">✅ 통과 승인</button>
            <button type="button" class="btn-ghost-sm" data-customs-judge="deny">🚫 입항 거부</button>
            <button type="button" class="btn-danger-sm" data-customs-judge="detain">🚔 현장 구금</button>
            ${visitor.bribeOffer > 0 ? `<button type="button" class="btn-danger-sm" data-customs-judge="bribe">💵 뒷돈 ${visitor.bribeOffer}냥</button>` : ''}
          </div>
        ` : `
          <p class="muted-line" style="margin-bottom:10px">입항객의 관인·만료일·신고 중량·밀수품을 대조해 통과/거부/구금을 판정하거나 뒷돈을 챙기세요!</p>
          <button type="button" id="customsNextBtn" class="btn-amber-sm" ${!me ? 'disabled' : ''}>📋 다음 입항객 호출</button>
        `}
      </section>

      <!-- ④ 심야 FM 주파수 도청 튜너 -->
      <section class="panel" style="border-top:3px solid var(--jade)">
        <div class="section-head">
          <div class="front-head-with-icon">
            <img class="pixel-icon" src="/assets/pixel/icons/noir_radio.png" alt="심야 단파 라디오" loading="lazy">
            <h2>심야 FM 주파수 도청 튜너</h2>
          </div>
          <span class="muted-line" id="radioFreqLabel">${radioFreq.toFixed(1)} MHz</span>
        </div>
        <p class="muted-line" style="margin-bottom:8px">88.0~108.0 MHz 대역을 탐색해 신호 감도 <strong>78% 이상</strong>을 맞추면 세관·시세·밀정 암호 방송이 해독됩니다! (해독 시 1AP)</p>
        <div class="trade-controls" style="margin-bottom:8px">
          <button type="button" class="btn-ghost-sm" data-freq-step="-1.0">-1.0</button>
          <button type="button" class="btn-ghost-sm" data-freq-step="-0.2">-0.2</button>
          <input type="range" id="radioSlider" min="88" max="108" step="0.1" value="${radioFreq.toFixed(1)}" style="flex:1;min-width:140px">
          <button type="button" class="btn-ghost-sm" data-freq-step="0.2">+0.2</button>
          <button type="button" class="btn-ghost-sm" data-freq-step="1.0">+1.0</button>
          <button type="button" id="radioTuneBtn" class="btn-amber-sm" ${!me ? 'disabled' : ''}>📡 수신</button>
        </div>
        ${lastRadioResult ? `
          <div class="intel-callout" style="margin:0">
            <strong>[${lastRadioResult.freq.toFixed(1)} MHz · 감도 ${lastRadioResult.snr}%] ${esc(lastRadioResult.stationLabel)}</strong><br>
            <code style="display:block;margin-top:4px;white-space:pre-wrap;font-family:inherit">${esc(lastRadioResult.signalText)}</code>
          </div>
        ` : '<p class="muted-line">다이얼을 맞추고 [📡 수신]을 눌러 숨겨진 4개 암호 채널을 찾아보세요! (힌트: 90대 / 94대 / 99대 / 104대)</p>'}
      </section>
    </div>

    <div class="grid-equal" style="margin-bottom:16px">
      <!-- ⑤ 심야 밀실 주점 · 바텐딩 첩보 -->
      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>🍸 심야 밀실 주점 (바텐딩 첩보 · 1AP)</h2>
          <span class="muted-line">취향 저격 시 기밀·밀정 단서 유출</span>
        </div>
        <div class="pixel-scene-banner">
          <img src="/assets/pixel/scene_speakeasy_bar.png" alt="심야 밀실 주점 바 카운터" loading="lazy">
          <span class="pixel-scene-caption">심야 밀실 주점 · 바텐딩 &amp; 단파 밀담</span>
        </div>
        <div class="intel-callout" style="margin-bottom:10px">
          <strong>현재 손님: ${esc(patron.name)}</strong><br>
          손님 혼잣말: "${esc(patron.mood)}"
        </div>
        <div class="trade-controls" style="margin-bottom:10px">
          ${barIngs.map((ing) => `
            <button type="button" class="mission-chip ${selectedBarIngs.has(ing.id) ? 'is-ready' : ''}" data-bar-ing="${ing.id}">
              ${ing.emoji} ${esc(ing.name)}
            </button>
          `).join('')}
        </div>
        <button type="button" id="serveDrinkBtn" class="btn-amber-sm" ${!me ? 'disabled' : ''}>🍸 선택한 재료(2~3종)로 특제 잔 서빙</button>
      </section>

      <!-- ⑥ 5×5 세관 금고 암호 격자 해독 -->
      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>🔐 세관 금고 5×5 암호 격자 해독 (2AP)</h2>
          <span class="muted-line">성공 시 520~780냥 + 위조 통행증</span>
        </div>
        ${breach ? `
          <p class="muted-line" style="margin-bottom:6px">
            목표 암호: <strong class="price-tag">${breach.targetSeq.join(' → ')}</strong> ·
            입력 버퍼(${breach.buffer.length}/${breach.maxBuffer}): <strong>[${breach.buffer.join(' ') || '-'}]</strong> ·
            현재 선택 가능: <strong class="customs-flag">${breach.axis === 'row' ? `${breach.activeIndex + 1}번 가로줄` : `${breach.activeIndex + 1}번 세로줄`}</strong>
          </p>
          <div class="breach-grid">
            ${breach.grid.map((rowArr, r) => rowArr.map((glyph, c) => {
              const key = `${r},${c}`;
              const used = breach.used.includes(key);
              const legal = !used && ((breach.axis === 'row' && r === breach.activeIndex) || (breach.axis === 'col' && c === breach.activeIndex));
              return `<button type="button" class="breach-cell ${legal ? 'is-legal' : ''} ${used ? 'is-used' : ''}" data-breach-r="${r}" data-breach-c="${c}" ${legal ? '' : 'disabled'}>${esc(glyph)}</button>`;
            }).join('')).join('')}
          </div>
        ` : `
          <p class="muted-line" style="margin-bottom:10px">가로줄과 세로줄을 번갈아 고르는 5×5 암호 격자 퍼즐! 5수 안에 목표 한자 3개를 연속 완성하면 세관 금고를 털어냅니다.</p>
          <button type="button" id="breachStartBtn" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🔐 세관 금고 접속 (2AP)</button>
        `}
      </section>
    </div>

    <!-- ⑦ 픽서 의뢰·표국 호송(이중배신) & ⑧ 밀실 죄수의 딜레마 -->
    <div class="grid-equal">
      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>🔪 픽서 의뢰 · 표국 호송 · 의뢰인 이중배신 (2AP)</h2>
          <span class="muted-line">정직 완수 vs 보수 ×1.95 배신</span>
        </div>
        <p class="muted-line" style="margin-bottom:10px">의뢰를 정직하게 완수해 명성을 쌓을지, <strong>의뢰인을 적 진영에 팔아넘기고 두 배 가까이 챙길지</strong> 선택하세요!</p>
        <form id="fixerJobForm" class="stack-form">
          <select name="jobType" style="padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
            <option value="convoy">🐎 표국 심야 백당 화물 호송 (기본 420냥)</option>
            <option value="fixer_heist">📁 픽서 의뢰 — 세관 비자금 장부 탈취 (기본 520냥)</option>
            <option value="smuggle_run">🚢 안개 밀수선 야간 하역 호위 (기본 460냥)</option>
          </select>
          <div class="trade-controls">
            <button type="submit" name="mode" value="honest" class="btn-amber-sm" ${!me ? 'disabled' : ''}>🤝 정직하게 완수</button>
            <button type="submit" name="mode" value="betray" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🔪 의뢰인 이중배신 (×1.95!)</button>
          </div>
        </form>
      </section>

      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>🎲 밀실 죄수의 딜레마 심리전 (1AP)</h2>
          <span class="muted-line">협력 +35% · 단독 배신 +110%!</span>
        </div>
        <p class="muted-line" style="margin-bottom:10px">뒷골목 경쟁자와 판돈(100~5,000냥)을 걸고 동시에 카드를 깝니다. 둘 다 협력이면 +35%, 나만 배신이면 +110% 독식, 나만 속으면 전액 몰수!</p>
        <form id="dilemmaForm" class="chat-form">
          <input type="number" name="stake" value="500" min="100" max="5000" step="100" style="max-width:150px" placeholder="판돈 (100~5,000)">
          <button type="submit" name="choice" value="cooperate" class="btn-amber-sm" ${!me ? 'disabled' : ''}>🤝 협력 선택</button>
          <button type="submit" name="choice" value="betray" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🔪 배신 선택</button>
        </form>
      </section>
    </div>
  `;

  // 이벤트 바인딩
  container.querySelector('#deskReincarnateBtn')?.addEventListener('click', async () => {
    const res = await callRpc('npc.reincarnate');
    if (res.ok) {
      noirSfx.siren();
      npcFilterDist = 'nemesis';
    }
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#deskClinicRestBtn')?.addEventListener('click', async () => {
    const res = await callRpc('npc.clinic_rest');
    if (res.ok) noirSfx.sip();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#deskFilterNemesisBtn')?.addEventListener('click', () => {
    npcFilterDist = 'nemesis';
    renderNoirDeskTab(container, { state, catalog, callRpc, toast });
  });
  container.querySelector('#npcFilterSelect')?.addEventListener('change', (e) => {
    npcFilterDist = e.target.value;
    renderNoirDeskTab(container, { state, catalog, callRpc, toast });
  });
  container.querySelectorAll('[data-npc-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.npcAct;
      const res = await callRpc(act, { npcId: btn.dataset.npcId });
      if (res.ok) {
        if (act === 'npc.assassinate' || act === 'npc.duel') noirSfx.gunshot();
        else noirSfx.typewriter();
      }
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelectorAll('[data-npc-int]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('npc.interrogate', { npcId: btn.dataset.npcId, tactic: btn.dataset.npcInt });
      if (res.ok) noirSfx.typewriter();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelectorAll('[data-front-buy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('front.buy', { frontId: btn.dataset.frontBuy });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelectorAll('[data-front-launder]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('front.launder', { frontId: btn.dataset.frontLaunder, amount: 2000 });
      if (res.ok) noirSfx.coin();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelector('#frontLaunderForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('front.launder', { frontId: fd.get('frontId'), amount: Number(fd.get('amount')) });
    if (res.ok) noirSfx.coin();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#customsNextBtn')?.addEventListener('click', async () => {
    const res = await callRpc('customs.next');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelectorAll('[data-customs-judge]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('customs.judge', { decision: btn.dataset.customsJudge });
      if (res.ok) noirSfx.typewriter();
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  const slider = container.querySelector('#radioSlider');
  const freqLabel = container.querySelector('#radioFreqLabel');
  const syncFreq = (val) => {
    radioFreq = Math.round(Math.max(88, Math.min(108, Number(val))) * 10) / 10;
    if (slider) slider.value = radioFreq.toFixed(1);
    if (freqLabel) freqLabel.textContent = `${radioFreq.toFixed(1)} MHz`;
  };
  slider?.addEventListener('input', (e) => syncFreq(e.target.value));
  container.querySelectorAll('[data-freq-step]').forEach((btn) => {
    btn.addEventListener('click', () => syncFreq(radioFreq + Number(btn.dataset.freqStep)));
  });
  container.querySelector('#radioTuneBtn')?.addEventListener('click', async () => {
    const res = await callRpc('radio.tune', { freq: radioFreq });
    if (res.ok) {
      lastRadioResult = res;
      if (res.decoded) noirSfx.coin();
      else noirSfx.typewriter();
      renderNoirDeskTab(container, { state, catalog, callRpc, toast });
    }
    toast(res.ok ? res.message : res.error, !res.ok);
  });

  container.querySelectorAll('[data-bar-ing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.barIng;
      if (selectedBarIngs.has(id)) selectedBarIngs.delete(id);
      else if (selectedBarIngs.size < 3) selectedBarIngs.add(id);
      renderNoirDeskTab(container, { state, catalog, callRpc, toast });
    });
  });
  container.querySelector('#serveDrinkBtn')?.addEventListener('click', async () => {
    const res = await callRpc('bar.serve', { ingredients: [...selectedBarIngs] });
    if (res.ok) noirSfx.sip();
    toast(res.ok ? res.message : res.error, !res.ok);
  });

  container.querySelector('#breachStartBtn')?.addEventListener('click', async () => {
    const res = await callRpc('breach.start');
    if (res.ok) noirSfx.typewriter();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelectorAll('[data-breach-r]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('breach.pick', { row: Number(btn.dataset.breachR), col: Number(btn.dataset.breachC) });
      if (res.ok) {
        if (res.solved) noirSfx.coin();
        else if (res.failed) noirSfx.siren();
        else noirSfx.typewriter();
      }
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  container.querySelector('#fixerJobForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const jobType = new FormData(e.currentTarget).get('jobType');
    const doubleCross = e.submitter?.value === 'betray';
    const res = await callRpc('fixer.run', { jobType, doubleCross });
    if (res.ok) {
      if (doubleCross) noirSfx.gunshot();
      else noirSfx.coin();
    }
    toast(res.ok ? res.message : res.error, !res.ok);
  });

  container.querySelector('#dilemmaForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const stake = Number(new FormData(e.currentTarget).get('stake'));
    const choice = e.submitter?.value === 'betray' ? 'betray' : 'cooperate';
    const res = await callRpc('dilemma.play', { stake, choice });
    if (res.ok) noirSfx.coin();
    toast(res.ok ? res.message : res.error, !res.ok);
  });
}
