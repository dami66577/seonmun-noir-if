/**
 * 선문야사: 흑야 IF — 6대 마피아·느와르 암투 UI 렌더러
 * ① 조직·암투 본부 (보스/쿠데타 · 무간도 밀정/감찰 · 현상수배/해결사 · 의형제/배신)
 * ② 낙하가 블라인드 비밀 경매장
 * ③ 유명골목 전당포 (급전 대출/상환)
 * ④ 익명 공중전화 (발신자 익명 찌라시 살포)
 */

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderSyndicateTab(container, { state, catalog, callRpc, toast, openDuelModal }) {
  const me = state.me;
  const noir = state.noir || {};
  const roster = state.roster || [];
  const mySide = me?.side || 'neutral';
  const myBoss = mySide === 'baek' ? noir.bosses?.baek : mySide === 'heuk' ? noir.bosses?.heuk : null;
  const isBoss = Boolean(me && myBoss && myBoss.userId === me.id);
  const myCoup = mySide === 'baek' ? noir.coups?.baek : mySide === 'heuk' ? noir.coups?.heuk : null;
  const combatDistricts = (catalog.districts || []).filter((d) => !d.isSanctuary);
  const myRally = combatDistricts.find((d) => d.id === noir.rallyDistrict?.[mySide]);

  const sameSideMembers = roster.filter((u) => u.side === mySide && u.id !== me?.id);
  const otherUsers = roster.filter((u) => u.id !== me?.id);

  const bounties = noir.bounties || [];
  const incomingOaths = me?.incomingOaths || [];
  const turfWar = noir.turfWar || null;
  const myTrial = (mySide === 'baek' || mySide === 'heuk') ? noir.purgeTrials?.[mySide] : null;
  const killFeed = noir.killFeed || [];
  const contracts = noir.contracts || [];
  const completedContracts = new Set(me?.completedContractIds || []);
  const roulette = noir.roulette || null;
  const curfewActive = Boolean(noir.curfewActive);
  const racketVault = noir.racketVault || { baek: 0, heuk: 0 };
  const myVaultAmt = mySide === 'baek' ? racketVault.baek : mySide === 'heuk' ? racketVault.heuk : 0;
  const richTargets = otherUsers.filter((u) => (u.silver || 0) >= 1200).sort((a, b) => (b.silver || 0) - (a.silver || 0));

  const rouletteRemain = roulette ? Math.max(1, roulette.chamberSize - roulette.currentCup) : 6;
  const rouletteRiskPct = roulette ? Math.round(100 / rouletteRemain) : 17;

  container.innerHTML = `
    <!-- 🕶️ 암흑가 밀실 의뢰 & 🍵 독배(소금물 밀크티) 룰렛 -->
    <div class="grid-equal" style="margin-bottom:16px">
      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>🕶️ 암흑가 밀실 의뢰 게시판</h2>
          <span class="muted-line">${curfewActive ? '<strong style="color:var(--seal)">🌙 심야 통금 보수 +20%!</strong>' : '주식판보다 짭짤한 뒷세계 한탕'}</span>
        </div>
        <div class="commodity-list">
          ${contracts.length ? contracts.map((c) => {
            const done = completedContracts.has(c.id);
            const bonusTag = c.gearReward === 'forged_pass' ? ' + 위조통행증' : c.gearReward === 'wiretap_report' ? ' + 도청보고서' : c.kind === 'arson' ? ' + 적 점령 -12%' : '';
            return `
              <div class="commodity-row">
                <div class="commodity-info">
                  <strong>${esc(c.title)}</strong> <span class="muted-line">(잔여 ${c.slotsLeft}건)</span>
                  <span class="sub">${esc(c.desc)}</span>
                  <span class="sub">보수 <strong class="price-tag">${c.silverMin}~${c.silverMax}냥</strong> · 명성 +${c.fameReward}${bonusTag} · AP ${c.apCost}</span>
                </div>
                <button type="button" class="btn-amber-sm" data-exec-contract="${c.id}" ${!me || done ? 'disabled' : ''}>${done ? '수행 완료' : '의뢰 수행'}</button>
              </div>
            `;
          }).join('') : '<p class="muted-line">새 암흑가 의뢰를 준비 중입니다…</p>'}
        </div>
      </section>

      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>🍵 독배(소금물 밀크티) 러시안 룰렛</h2>
          <span class="muted-line">${roulette ? `누적 판돈 ${roulette.pot.toLocaleString()}냥` : '6잔 중 1잔은 김장 소금물!'}</span>
        </div>
        ${roulette ? `
          <p class="muted-line" style="margin-bottom:6px">
            개장: <strong>${esc(roulette.hostName)}</strong> · 참가비 <strong>${roulette.ante.toLocaleString()}냥</strong> · 다음 잔 독배 확률 <strong class="customs-flag">${rouletteRiskPct}%</strong>
          </p>
          <div class="roulette-cups" aria-label="밀크티 6잔 상태">
            ${Array.from({ length: roulette.chamberSize }).map((_, i) => {
              const cls = i < roulette.currentCup ? 'is-safe' : i === roulette.currentCup ? 'is-next' : '';
              return `<div class="roulette-cup ${cls}" title="${i + 1}번 잔">${i < roulette.currentCup ? '✓' : '🍵'}</div>`;
            }).join('')}
          </div>
          <p class="muted-line" style="margin-bottom:10px">생존자(${roulette.survivorCount}명): ${esc((roulette.survivors || []).join(', '))} — 독배 당첨 시 생존자 전원 판돈 분배 + 당첨자 백약의원 10분!</p>
          <button type="button" id="pullRouletteBtn" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🍵 ${roulette.currentCup + 1}번째 잔 원샷 도전 (${roulette.ante.toLocaleString()}냥)</button>
          ${(roulette.history || []).length ? `
            <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">
              ${roulette.history.slice(0, 3).map((h) => `<div style="font-size:12px;margin-bottom:2px" class="muted-line">• ${esc(h)}</div>`).join('')}
            </div>
          ` : ''}
        ` : `
          <p class="muted-line" style="margin-bottom:10px">6잔의 특제 밀크티 중 1잔에 극강의 김장 소금물을 섞어 돌려 마십니다. 끝까지 살아남으면 누적 판돈을 독식!</p>
          <form id="startRouletteForm" class="chat-form">
            <input type="number" name="ante" value="500" min="100" max="5000" step="100" style="max-width:150px" placeholder="판돈 (100~5,000냥)">
            <button type="submit" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🍵 독배 룰렛 판 열기</button>
          </form>
        `}
      </section>
    </div>

    <!-- ✉️ 주식판 큰손 협박장 & 💰 점령 구역 보호비 금고 -->
    <div class="grid-equal" style="margin-bottom:16px">
      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>✉️ 주식판 큰손 협박장 (2AP · 100냥)</h2>
          <span class="muted-line">1,200냥 이상 보유 큰손 저격</span>
        </div>
        <p class="muted-line" style="margin-bottom:10px">주식판에서 돈 좀 번 큰손에게 은화 12%(300~5,000냥) 입막음 떡값을 요구합니다! 거절 시 흑야판 비리 폭로 + 세관 주의도 +25% + 혈채 발동!</p>
        <form id="extortSendForm" class="stack-form">
          <div class="chat-form">
            <select name="targetUserId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px" ${richTargets.length ? '' : 'disabled'}>
              ${richTargets.length
                ? richTargets.map((u) => `<option value="${u.id}">${esc(u.displayName)} (${(u.silver || 0).toLocaleString()}냥 · ${esc(u.sectName)})</option>`).join('')
                : '<option value="">1,200냥 이상 보유한 큰손 없음</option>'}
            </select>
            <button type="submit" class="btn-danger-sm" ${!me || !richTargets.length ? 'disabled' : ''}>✉️ 협박장 발송</button>
          </div>
          <input type="text" name="reason" maxlength="56" placeholder="협박 사유 (예: 낙하가 거래소 비밀 장부 사본을 쥐고 있다)">
        </form>
      </section>

      <section class="panel" style="border-top:3px solid var(--jade)">
        <div class="section-head">
          <h2>💰 점령 구역 보호비(자릿세) 금고</h2>
          <span class="muted-line">타 진영 매도액 4% 자동 징수</span>
        </div>
        <div class="commodity-list" style="margin-bottom:10px">
          <div class="pipe-row">
            <span>백도 연합 보호비 금고</span>
            <strong class="price-tag">${(racketVault.baek || 0).toLocaleString()}냥</strong>
          </div>
          <div class="pipe-row">
            <span>흑도 연합 보호비 금고</span>
            <strong class="price-tag">${(racketVault.heuk || 0).toLocaleString()}냥</strong>
          </div>
        </div>
        <p class="muted-line" style="margin-bottom:10px">진영 보스가 수금하면 보스 50% + 같은 진영 조직원 전원 50% 균등 배당됩니다. (최소 100냥)</p>
        <button type="button" id="collectRacketBtn" class="btn-amber-sm" ${!isBoss || myVaultAmt < 100 ? 'disabled' : ''}>
          ${isBoss ? `💰 보호비 금고 수금 (${myVaultAmt.toLocaleString()}냥)` : '보스 취임 후 수금 가능'}
        </button>
      </section>
    </div>

    <div class="grid-equal" style="margin-bottom:16px">
      <!-- 🔥 심야 항쟁(구역 전면전 15분) -->
      <section class="panel" style="border-top:3px solid var(--seal)">
        <div class="section-head">
          <h2>🔥 심야 항쟁 (15분 구역 전면전)</h2>
          <span class="muted-line">${turfWar ? `진행 중: ${esc(turfWar.districtName)}` : '휴전 중'}</span>
        </div>
        ${turfWar ? `
          <div class="intel-callout" style="margin-bottom:10px">
            <strong>🔥 [${esc(turfWar.districtName)}] 항쟁 진행 중!</strong> (선포: ${esc(turfWar.startedByName)})<br>
            현재 킬스코어 <strong>백도 ${turfWar.baekKills} : 흑도 ${turfWar.heukKills}</strong> · 항쟁 부두 비무 <strong>AP 1 (반값)</strong> · 적 격파 시 구역 점령 <strong>-18%</strong>!
          </div>
        ` : (mySide === 'baek' || mySide === 'heuk') ? `
          <p class="muted-line" style="margin-bottom:10px">부두 1곳에 15분 전면 항쟁을 선포해 비무 AP 반값 & 적 격파 시 점령도 -18% 피바람을 일으킵니다! (보스 100냥 / 일반 200냥)</p>
          <form id="turfDeclareForm" class="chat-form">
            <select name="districtId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
              ${combatDistricts.map((d) => `<option value="${d.id}">${esc(d.name)}</option>`).join('')}
            </select>
            <button type="submit" class="btn-danger-sm" ${!me ? 'disabled' : ''}>🔥 항쟁 선포</button>
          </form>
        ` : '<p class="muted-line">중립 4길드는 항쟁 구역에서 양 진영에 물자를 공급하거나 백약의원 치료로 대박을 노릴 수 있습니다.</p>'}
        ${killFeed.length ? `
          <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--border)">
            <small class="muted-line" style="display:block;margin-bottom:4px">🩸 최근 항구 사건 킬피드</small>
            ${killFeed.slice(0, 3).map((k) => `<div style="font-size:12px;margin-bottom:3px">${esc(k.text)}</div>`).join('')}
          </div>
        ` : ''}
      </section>

      <!-- ⚖️ 조직 내부 심야 숙청 재판 (3분 실시간 투표) -->
      <section class="panel" style="border-top:3px solid var(--amber)">
        <div class="section-head">
          <h2>⚖️ 심야 숙청 재판 (3분 청문회)</h2>
          <span class="muted-line">${myTrial ? '투표 진행 중' : '소집비 200냥'}</span>
        </div>
        ${myTrial ? `
          <div class="intel-callout" style="margin-bottom:10px">
            <strong>피고인: ${esc(myTrial.targetName)} (${esc(myTrial.targetSect)})</strong> · 발의: ${esc(myTrial.initiatorName)}<br>
            혐의: "${esc(myTrial.reason)}" · 찬성 <strong>${myTrial.yesCount}</strong> : 반대 <strong>${myTrial.noCount}</strong><br>
            가결 시 은화 25% 몰수 + 백약의원 30분 후송! (진짜 스파이 적중 시 찬성파 전원 포상 250냥)
          </div>
          <div class="trade-controls">
            <button type="button" class="btn-danger-sm" data-purge-vote="yes" ${!me || myTrial.targetUserId === me.id ? 'disabled' : ''}>⚖️ 숙청 찬성</button>
            <button type="button" class="btn-ghost-sm" data-purge-vote="no" ${!me || myTrial.targetUserId === me.id ? 'disabled' : ''}>🛡️ 결백 변호 (반대)</button>
          </div>
        ` : (mySide === 'baek' || mySide === 'heuk') ? `
          <p class="muted-line" style="margin-bottom:10px">같은 진영 내 이중 스파이·배신 의심자를 3분 실시간 찬반 투표에 회부합니다. (3표 이상 찬성 과반 또는 시간 만료 시 즉시 집행)</p>
          <form id="purgeStartForm" class="stack-form">
            <div class="chat-form">
              <select name="targetUserId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px" ${sameSideMembers.length ? '' : 'disabled'}>
                ${sameSideMembers.length
                  ? sameSideMembers.map((u) => `<option value="${u.id}">${esc(u.displayName)} (${esc(u.sectName)})</option>`).join('')
                  : '<option value="">회부할 같은 진영 구성원 없음</option>'}
              </select>
              <button type="submit" class="btn-danger-sm" ${!me || !sameSideMembers.length ? 'disabled' : ''}>⚖️ 재판 회부 (200냥)</button>
            </div>
            <input type="text" name="reason" maxlength="48" placeholder="기소 혐의 (예: 한빙부두 밀정 공작 의심)">
          </form>
        ` : '<p class="muted-line">백도 연합 또는 흑도 연합 소속만 내부 숙청 재판을 열 수 있습니다.</p>'}
      </section>
    </div>

    <div class="grid-equal">
      <!-- ① 진영 보스 & 쿠데타 연판장 -->
      <section class="panel">
        <div class="section-head">
          <h2>👑 진영 보스 & 쿠데타 (하극상)</h2>
          <span class="muted-line">${mySide === 'baek' ? '백도 연합 의장' : mySide === 'heuk' ? '흑도 연합 대부' : '중립 길드'}</span>
        </div>
        <div class="commodity-list" style="margin-bottom:12px">
          <div class="pipe-row">
            <span>백도 의장: <strong>${esc(noir.bosses?.baek?.displayName || '공석')}</strong></span>
            <small class="muted-line">집결: ${esc(combatDistricts.find((d) => d.id === noir.rallyDistrict?.baek)?.shortName || '-')}</small>
          </div>
          <div class="pipe-row">
            <span>흑도 대부: <strong>${esc(noir.bosses?.heuk?.displayName || '공석')}</strong></span>
            <small class="muted-line">집결: ${esc(combatDistricts.find((d) => d.id === noir.rallyDistrict?.heuk)?.shortName || '-')}</small>
          </div>
        </div>
        ${mySide === 'baek' || mySide === 'heuk' ? `
          ${!myBoss ? `
            <p class="muted-line" style="margin-bottom:10px">현재 진영 보스 자리가 비어 있습니다! 지금 취임해 집결령 권한을 쥐세요.</p>
            <button type="button" id="claimBossBtn" class="btn-amber-sm">보스 취임 신청</button>
          ` : isBoss ? `
            <p class="muted-line" style="margin-bottom:8px">당신은 현재 보스입니다! 집결 구역을 지정하면 아군 작전 효율이 <strong>×1.35</strong> 상승합니다. (현재: ${esc(myRally?.name || '-')})</p>
            <form id="bossRallyForm" class="chat-form">
              <select name="districtId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
                ${combatDistricts.map((d) => `<option value="${d.id}" ${noir.rallyDistrict?.[mySide] === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
              </select>
              <button type="submit" class="btn-amber-sm">집결령 선포</button>
            </form>
          ` : `
            <p class="muted-line" style="margin-bottom:10px">
              현재 보스: <strong>${esc(myBoss.displayName)}</strong> · 집결 구역: <strong>${esc(myRally?.shortName || '-')}</strong>
              ${myCoup ? `<br><span class="customs-flag">🔥 쿠데타 연판장 진행 중 (${myCoup.count}명 서명)</span>` : ''}
            </p>
            <button type="button" id="signCoupBtn" class="btn-danger-sm">🔥 쿠데타 연판장 발의 / 서명</button>
          `}
        ` : '<p class="muted-line">중립 4길드 소속은 양 진영 보스 정치의 관찰자이자 킹메이커입니다.</p>'}
      </section>

      <!-- ② 무간도: 이중첩자(밀정) & 내부 감찰 투표 -->
      <section class="panel">
        <div class="section-head">
          <h2>🕵️ 무간도 — 밀정 & 내부 감찰</h2>
          <span class="muted-line">${me?.isSpy ? '비밀 암약 중' : '정체 비공개'}</span>
        </div>
        ${me?.isSpy ? `
          <div class="intel-callout" style="margin-bottom:10px">
            <strong>🕶️ 이중첩자(밀정) 비밀 지령</strong><br>
            충성 대상: <strong>${me.spyForSide === 'baek' ? '백도 연합' : '흑도 연합'}</strong> · 현재 의심도 <strong>${me.spySuspicion}%</strong><br>
            몰래 구역 영향력을 적 진영으로 넘기고 공작비 260냥을 챙길 수 있습니다 (AP 2).
          </div>
          <form id="spySabotageForm" class="chat-form" style="margin-bottom:12px">
            <select name="districtId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
              ${combatDistricts.map((d) => `<option value="${d.id}">${esc(d.shortName)}</option>`).join('')}
            </select>
            <button type="submit" class="btn-danger-sm">비밀 공작 (2AP)</button>
          </form>
        ` : (mySide === 'baek' || mySide === 'heuk') ? `
          <p class="muted-line" style="margin-bottom:10px">적 진영에 몰래 충성하는 이중첩자(밀정)로 서약하거나, 아군 중 수상한 자를 내부 감찰로 색출하세요.</p>
          <button type="button" id="enlistSpyBtn" class="btn-ghost-sm" style="margin-bottom:12px" ${!me || isBoss ? 'disabled' : ''}>🕶️ 이중첩자(밀정) 비밀 서약</button>
        ` : '<p class="muted-line" style="margin-bottom:10px">중립 길드는 내부 감찰 대상에서 제외됩니다.</p>'}

        ${(mySide === 'baek' || mySide === 'heuk') ? `
          <form id="spyAccuseForm" class="chat-form">
            <select name="targetUserId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px" ${sameSideMembers.length ? '' : 'disabled'}>
              ${sameSideMembers.length
                ? sameSideMembers.map((u) => `<option value="${u.id}">${esc(u.displayName)} (${esc(u.sectName)})</option>`).join('')
                : '<option value="">지목할 같은 진영 구성원 없음</option>'}
            </select>
            <button type="submit" class="btn-amber-sm" ${!me || !sameSideMembers.length ? 'disabled' : ''}>감찰 지목</button>
          </form>
          <small class="hint" style="display:block;margin-top:6px">진짜 밀정 적발 시 1시간 유치장 송치 + 포상 300냥 / 오인 지목 시 내분 보도!</small>
        ` : ''}
      </section>

      <!-- ③ 현상수배 전단 & 뒷골목 해결사 청부 -->
      <section class="panel">
        <h2>🎯 현상수배 전단 & 해결사 청부</h2>
        <div class="commodity-list" style="margin-bottom:12px">
          ${bounties.length ? bounties.map((b) => `
            <div class="commodity-row">
              <div class="commodity-info">
                <strong>${esc(b.targetName)}</strong> · <strong class="price-tag">${b.amount.toLocaleString()}냥</strong>
                <span class="sub">사유: ${esc(b.reason)} · 의뢰 ${b.posters.length}건</span>
              </div>
              <button type="button" class="btn-danger-sm" data-hunt-bounty="${b.id}" ${!me || me.id === b.targetUserId ? 'disabled' : ''}>추격 제압 (2AP)</button>
            </div>
          `).join('') : '<p class="muted-line">현재 걸려 있는 현상수배가 없습니다.</p>'}
        </div>
        <form id="bountyPostForm" class="stack-form">
          <div class="field-row">
            <label class="field">
              <span>수배 대상</span>
              <select name="targetUserId" ${otherUsers.length ? '' : 'disabled'}>
                ${otherUsers.length
                  ? otherUsers.map((u) => `<option value="${u.id}">${esc(u.displayName)} (${esc(u.sectName)})</option>`).join('')
                  : '<option value="">대상 없음</option>'}
              </select>
            </label>
            <label class="field"><span>현상금 (200~50,000냥)</span><input type="number" name="amount" value="500" min="200" max="50000"></label>
          </div>
          <div class="chat-form">
            <input type="text" name="reason" maxlength="44" placeholder="수배 사유 (예: 흰 가루 시세 조작 주범)">
            <button type="submit" class="btn-amber-sm" ${!me || !otherUsers.length ? 'disabled' : ''}>현상수배 게시</button>
          </div>
        </form>

        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)">
          <h3>⚔️ 뒷골목 1:1 비무 강탈전 (이기면 화물 탈취 · 2AP)</h3>
          <p class="muted-line" style="margin-bottom:8px">같은 부두에 있는 유저와 <strong>작전 + 3합 초식</strong>으로 1:1 비무를 붙어 이기면 흰 가루(설탕?)·밀크티·은화를 물리적으로 빼앗습니다! (중립 성지 불가침)</p>
          <form id="robPlayerForm" class="chat-form" style="margin-bottom:10px">
            <select name="targetUserId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px" ${otherUsers.length ? '' : 'disabled'}>
              ${otherUsers.length
                ? otherUsers.map((u) => `<option value="${u.id}">${esc(u.displayName)} — 현재 [${esc(catalog.districts.find((d) => d.id === u.currentDistrictId)?.shortName || '-')}]</option>`).join('')
                : '<option value="">대상 없음</option>'}
            </select>
            <button type="submit" class="btn-danger-sm" ${!me || !otherUsers.length ? 'disabled' : ''}>⚔️ 1:1 비무 걸기</button>
          </form>

          ${me ? `
            <details class="legacy-fold">
              <summary>🛡️ 내 방어 비무 3합 덱 설정 (누가 나를 털러 올 때 자동 응전)</summary>
              <form id="duelLoadoutForm" class="stack-form">
                <label class="field">
                  <span>방어 작전</span>
                  <select name="tactic">
                    ${(catalog.duelTactics || []).map((t) => `<option value="${t.id}" ${me.duelLoadout?.tactic === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
                  </select>
                </label>
                <div class="field-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">
                  ${[0, 1, 2].map((idx) => `
                    <label class="field">
                      <span>${idx + 1}합</span>
                      <select name="slot${idx}">
                        ${(catalog.duelMoves || []).map((m) => `<option value="${m.id}" ${(me.duelLoadout?.slots?.[idx] || 'strike') === m.id ? 'selected' : ''}>${m.id === 'sig' ? `★ ${esc(catalog.sectDuelSigs?.[me.sectId] || m.name)}` : esc(m.name)}</option>`).join('')}
                      </select>
                    </label>
                  `).join('')}
                </div>
                <button type="submit" class="btn-ghost-sm">방어 3합 덱 저장</button>
              </form>
            </details>
          ` : ''}
        </div>
      </section>

      <!-- ④ 관우상 앞 의형제(피의 맹세) & 배신 -->
      <section class="panel">
        <h2>🤝 관우상 앞 의형제 & 배신</h2>
        <p class="muted-line" style="margin-bottom:10px">의형제와 같은 구역에 있으면 거래·항쟁 보너스 <strong>+15%</strong> & 보석 구출 <strong>30% 할인</strong>! 단, 언제든 등에 칼을 꽂을 수 있습니다.</p>
        ${me?.betrayerMark ? '<p class="customs-flag" style="margin-bottom:8px">🔪 배신자 낙인이 찍힌 상태입니다.</p>' : ''}
        ${me?.bloodBrotherId ? `
          <div class="pipe-row" style="margin-bottom:10px">
            <span>피의 맹세 의형제: <strong>${esc(me.bloodBrotherName)}</strong></span>
            <button type="button" id="betrayOathBtn" class="btn-danger-sm">🔪 등에 칼 꽂기 (배신)</button>
          </div>
        ` : `
          ${incomingOaths.length ? incomingOaths.map((r) => `
            <div class="pipe-row" style="margin-bottom:8px">
              <span><strong>${esc(r.fromName)}</strong>님의 의형제 청약</span>
              <button type="button" class="btn-amber-sm" data-accept-oath="${r.id}">피의 맹세 수락</button>
            </div>
          `).join('') : ''}
          <form id="oathProposeForm" class="chat-form">
            <input type="text" name="targetUsername" required placeholder="의형제 청할 아이디 (@제외)">
            <button type="submit" class="btn-amber-sm" ${!me ? 'disabled' : ''}>의형제 청약</button>
          </form>
        `}
      </section>
    </div>
  `;

  container.querySelectorAll('[data-exec-contract]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('contract.execute', { contractId: btn.dataset.execContract });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelector('#startRouletteForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const ante = Number(new FormData(e.currentTarget).get('ante'));
    const res = await callRpc('roulette.start', { ante });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#pullRouletteBtn')?.addEventListener('click', async () => {
    const res = await callRpc('roulette.pull');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#extortSendForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('extort.send', {
      targetUserId: fd.get('targetUserId'),
      reason: fd.get('reason'),
    });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
  container.querySelector('#collectRacketBtn')?.addEventListener('click', async () => {
    const res = await callRpc('racket.collect');
    toast(res.ok ? res.message : res.error, !res.ok);
  });

  container.querySelector('#turfDeclareForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await callRpc('turf.declare', { districtId: new FormData(e.currentTarget).get('districtId') });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#purgeStartForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('purge.start', { targetUserId: fd.get('targetUserId'), reason: fd.get('reason') });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
  container.querySelectorAll('[data-purge-vote]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('purge.vote', { vote: btn.dataset.purgeVote });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });

  container.querySelector('#claimBossBtn')?.addEventListener('click', async () => {
    const res = await callRpc('boss.claim');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#bossRallyForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await callRpc('boss.rally', { districtId: new FormData(e.currentTarget).get('districtId') });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#signCoupBtn')?.addEventListener('click', async () => {
    const res = await callRpc('boss.coup');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#enlistSpyBtn')?.addEventListener('click', async () => {
    if (!confirm('상대 진영 이중첩자(밀정)로 비밀 서약하시겠습니까? 들키면 1시간 유치장행입니다!')) return;
    const res = await callRpc('spy.enlist');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#spySabotageForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await callRpc('spy.sabotage', { districtId: new FormData(e.currentTarget).get('districtId') });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#spyAccuseForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await callRpc('spy.accuse', { targetUserId: new FormData(e.currentTarget).get('targetUserId') });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#bountyPostForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const res = await callRpc('bounty.post', {
      targetUserId: fd.get('targetUserId'),
      amount: Number(fd.get('amount')),
      reason: fd.get('reason'),
    });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
  container.querySelectorAll('[data-hunt-bounty]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('bounty.hunt', { bountyId: btn.dataset.huntBounty });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelector('#robPlayerForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const tid = new FormData(e.currentTarget).get('targetUserId');
    if (openDuelModal && tid) openDuelModal(tid);
  });
  container.querySelector('#duelLoadoutForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('duel.loadout', {
      tactic: fd.get('tactic'),
      slots: [fd.get('slot0'), fd.get('slot1'), fd.get('slot2')],
    });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelector('#oathProposeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const res = await callRpc('oath.propose', { targetUsername: new FormData(form).get('targetUsername') });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
  container.querySelectorAll('[data-accept-oath]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('oath.accept', { requestId: btn.dataset.acceptOath });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
  container.querySelector('#betrayOathBtn')?.addEventListener('click', async () => {
    if (!confirm('정말 의형제 등 뒤에 칼을 꽂고 은화를 가로채시겠습니까? 시즌 내내 🔪배신자 낙인이 찍힙니다!')) return;
    const res = await callRpc('oath.betray');
    toast(res.ok ? res.message : res.error, !res.ok);
  });
}

/* ==================== 낙하가 블라인드 비밀 경매장 카드 ==================== */
export function renderAuctionCardHtml(state) {
  const auc = state.noir?.auction;
  const me = state.me;
  if (!auc) return '';
  return `
    <section class="panel" style="margin-bottom:16px;border-top:3px solid var(--amber)">
      <div class="section-head">
        <h2>🔨 낙하가 심야 블라인드 비밀 경매장 (제${auc.round}회)</h2>
        <span class="muted-line">암흑 입찰자 <strong>${auc.bidderCount}명</strong> · 타인 입찰액 비공개 · 일차 정산 시 자동 낙찰</span>
      </div>
      <p style="margin:0 0 4px"><strong>${esc(auc.title)}</strong></p>
      <p class="muted-line" style="margin:0 0 12px">${esc(auc.desc)} (최소 입찰가 ${auc.minBid.toLocaleString()}냥${me?.myBid ? ` · 내 현재 입찰가 ${me.myBid.toLocaleString()}냥` : ''})</p>
      <form id="blindAuctionForm" class="chat-form">
        <input type="number" name="amount" required min="${Math.max(auc.minBid, (me?.myBid || 0) + 10)}" value="${Math.max(auc.minBid, (me?.myBid || 0) + 50)}" style="max-width:180px">
        <button type="submit" class="btn-amber-sm" ${!me ? 'disabled' : ''}>암흑 입찰 (에스크로 예치)</button>
      </form>
    </section>
  `;
}

export function bindAuctionEvents(container, { callRpc, toast }) {
  container.querySelector('#blindAuctionForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = Number(new FormData(e.currentTarget).get('amount'));
    const res = await callRpc('auction.bid', { amount });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
}

/* ==================== 유명골목 전당포 카드 ==================== */
export function renderPawnshopHtml(state, catalog) {
  const me = state.me;
  const loans = me?.myPawnLoans || [];
  return `
    <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">
      <h3>🏦 유명골목 전당포 (급전 담보 대출)</h3>
      <p class="muted-line" style="margin-bottom:10px">현금이 급할 때 물품을 맡기고 시세의 75%를 즉시 대출합니다 (이자 12% · 3라운드 미상환 시 유찰).</p>
      ${loans.length ? `
        <div class="commodity-list" style="margin-bottom:10px">
          ${loans.map((l) => `
            <div class="pipe-row">
              <span>${esc(l.itemName)} ×${l.qty} (만기 R${l.dueRound} · 상환 ${l.repayAmount.toLocaleString()}냥)</span>
              <button type="button" class="btn-amber-sm" data-redeem-loan="${l.id}">상환·회수</button>
            </div>
          `).join('')}
        </div>
      ` : ''}
      <form id="pawnPledgeForm" class="chat-form">
        <select name="commodityId" style="flex:1;padding:8px;border:1px solid var(--border);background:var(--surface-2);border-radius:6px">
          ${catalog.commodities.map((c) => `<option value="${c.id}">${esc(c.name)} (보유 ${me?.inventory?.[c.id] || 0})</option>`).join('')}
        </select>
        <input type="number" name="qty" value="1" min="1" max="20" style="max-width:72px">
        <button type="submit" class="btn-ghost-sm" ${!me ? 'disabled' : ''}>급전 대출</button>
      </form>
    </div>
  `;
}

export function bindPawnshopEvents(container, { callRpc, toast }) {
  container.querySelector('#pawnPledgeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await callRpc('pawn.pledge', { commodityId: fd.get('commodityId'), qty: Number(fd.get('qty')) });
    toast(res.ok ? res.message : res.error, !res.ok);
  });
  container.querySelectorAll('[data-redeem-loan]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const res = await callRpc('pawn.redeem', { loanId: btn.dataset.redeemLoan });
      toast(res.ok ? res.message : res.error, !res.ok);
    });
  });
}

/* ==================== 익명 공중전화 카드 ==================== */
export function renderPayphoneHtml(state) {
  const me = state.me;
  return `
    <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border)">
      <h3>📞 뒷골목 익명 공중전화 (90냥)</h3>
      <p class="muted-line" style="margin-bottom:10px">발신자 흔적 없이 전체 부두 무전과 찌라시판에 익명 루머·이간질·주가 찌라시를 살포합니다.</p>
      <form id="payphoneForm" class="chat-form" autocomplete="off">
        <input type="text" name="text" required maxlength="160" autocomplete="off" data-1p-ignore="true" data-lpignore="true" placeholder="예: 방금 3번 부두에서 백도 간부가 흑도랑 만나는 걸 봤다…">
        <button type="submit" class="btn-danger-sm" ${!me ? 'disabled' : ''}>익명 발신 (90냥)</button>
      </form>
    </div>
  `;
}

export function bindPayphoneEvents(container, { callRpc, toast }) {
  container.querySelector('#payphoneForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const res = await callRpc('phone.rumor', { text: new FormData(form).get('text') });
    toast(res.ok ? res.message : res.error, !res.ok);
    if (res.ok) form?.reset();
  });
}
