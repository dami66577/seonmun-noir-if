/**
 * 운영자(GM) 통합 관제센터 5탭 렌더러
 * ① 현황·긴급공지·전서버보상·시즌제어·영속볼륨상태
 * ② 초대 코드 발급실 (개수/인원 최대 10,000명·커스텀·일괄복사·폐기·ON/OFF 토글)
 * ③ 건의·버그·신고함 (답변 시 작성자 DM 자동 발송 + 미처리 빨간 뱃지)
 * ④ 유저 관리 (검색·보상·비번초기화·차단)
 * ⑤ 채팅·기사·거래판 1클릭 청소
 */

function esc(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmtTime(ts) {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export function createGmController({ callRpc, toast, gmDialog, gmBody, gmTicketTabBadge }) {
  let activeTab = 'overview';
  let gmData = null;
  let userSearch = '';
  let lastCreatedCodes = [];

  async function refresh() {
    const res = await callRpc('gm.action', { action: 'dashboard' });
    if (!res.ok) {
      toast(res.error || '관제 데이터를 불러오지 못했습니다.', true);
      return;
    }
    gmData = res.data;
    const openCount = (gmData.tickets || []).filter((t) => t.status === 'open').length;
    if (gmTicketTabBadge) {
      gmTicketTabBadge.textContent = String(openCount);
      gmTicketTabBadge.classList.toggle('hidden', openCount === 0);
    }
    render();
  }

  async function runGm(action, params = {}) {
    const res = await callRpc('gm.action', { action, params });
    if (!res.ok) {
      toast(res.error || '처리 실패', true);
      return res;
    }
    if (res.created) lastCreatedCodes = res.created;
    toast(res.message || '완료되었습니다.');
    await refresh();
    return res;
  }

  function render() {
    if (!gmData) {
      gmBody.innerHTML = '<p class="muted-line">관제 데이터를 불러오는 중…</p>';
      return;
    }

    if (activeTab === 'overview') {
      const st = gmData.storage || {};
      const ss = gmData.season || {};
      const cfg = gmData.config || {};
      gmBody.innerHTML = `
        <div class="gm-card" style="border-color:color-mix(in srgb, var(--amber) 45%, var(--border))">
          <div class="section-head">
            <h3>🏮 선문야사 시즌 1 실시간 연동 & 전용 모드</h3>
            <button type="button" class="btn-accent-sm" data-gm-btn="toggle_s1_only">
              ${cfg.s1Only ? '시즌 1 전용 ON (신규가입 숨김)' : '신규가입 허용 중 (전용 모드 켜기)'}
            </button>
          </div>
          <p class="muted-line" style="margin-bottom:8px">
            실시간 API 서버: <strong>${esc(cfg.s1AuthUrl || '미설정')}</strong> ·
            백업 JSON 명부: <strong>${cfg.legacyDirectoryCount ?? 0}명</strong>
          </p>
          <form id="gmS1UrlForm" class="stack-form">
            <label class="field">
              <span>시즌 1 서버 주소 (Railway URL · 저장 즉시 연결 점검)</span>
              <input type="url" name="s1AuthUrl" value="${esc(cfg.s1AuthUrl || '')}" placeholder="예: https://seonmun-yasa-production.up.railway.app">
            </label>
            <div class="trade-controls">
              <button type="submit" class="btn-accent-sm">주소 저장 · 연결 테스트</button>
              <button type="button" class="btn-ghost-sm" data-gm-btn="test_s1_url">현재 서버 연결 점검</button>
            </div>
          </form>
          <form id="gmS1BackupSyncForm" class="stack-form" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--border)">
            <strong style="font-size:13px">⚡ 시즌 1 서버 점검 중에도 전체 계정 1클릭 무가입 동기화</strong>
            <p class="muted-line" style="margin:0;font-size:12px">시즌 1 서버가 점검(문 닫기) 중이어도 열려 있는 관리자 백업 API에서 전체 아이디·비밀번호 해시·도호·선문을 3초 만에 가져와 즉시 무가입 로그인을 개통합니다.</p>
            <div class="field-row">
              <label class="field">
                <span>시즌 1 서버 주소</span>
                <input type="url" name="s1AuthUrl" value="${esc(cfg.s1AuthUrl || '')}" placeholder="https://시즌1주소">
              </label>
              <label class="field">
                <span>시즌 1 ADMIN_KEY</span>
                <input type="password" name="s1AdminKey" required placeholder="시즌 1 관리자 키 입력">
              </label>
            </div>
            <div><button type="submit" class="btn-amber-sm">⚡ 시즌 1 전체 계정 1클릭 동기화 (무가입 즉시 개통)</button></div>
          </form>
        </div>

        <div class="gm-card">
          <h3>영속 볼륨 & 시즌 현황</h3>
          <p class="muted-line">
            저장소: <strong>${esc(st.source || '-')}</strong> (${st.persistent ? '영속 볼륨 활성 ✅' : '로컬 .data'}) ·
            상태 크기: <strong>${st.stateSizeKB ?? 0} KB</strong> ·
            저장 횟수: ${st.saveCount ?? 0}회 (최근 ${fmtTime(st.lastSavedAt)})
          </p>
          <p class="muted-line">
            현재 <strong>제${ss.number}시즌 ${ss.day}/${ss.totalDays}일차</strong> (매일 <strong>00:00 KST</strong> 자동 정산) ·
            가입 계정 <strong>${(gmData.users || []).length}명</strong> ·
            코드배포제 <strong>${gmData.config?.inviteOnly ? 'ON' : 'OFF'}</strong>
          </p>
          <div class="trade-controls" style="margin-top:10px">
            <button type="button" class="btn-accent-sm" data-gm-btn="advance_round">다음 일차(라운드) 정산</button>
            <button type="button" class="btn-ghost-sm" data-gm-btn="settle_auction">블라인드 경매 즉시 마감</button>
            <button type="button" class="btn-danger-sm" data-gm-btn="reset_season">2주 시즌 즉시 결산 & 차기 시즌 개막</button>
            <button type="button" class="btn-danger-sm" data-gm-btn="reboot_season1">🔄 시즌 1 리부트 초기화 (계정 유지)</button>
            <button type="button" class="btn-danger-sm" data-gm-btn="full_wipe_server">🧹 서버 완전 백지 초기화 (체류자 0명)</button>
          </div>
        </div>

        <div class="gm-card" style="border-color:color-mix(in srgb, var(--amber) 55%, var(--border))">
          <h3>📢 큰 전체 공지사항 작성 (최대 4,000자 · 줄바꿈 · 전 유저 팝업!)</h3>
          <form id="gmBigAnnouncementForm" class="stack-form">
            <input type="hidden" name="editId" value="">
            <label class="field">
              <span>공지 제목</span>
              <input type="text" name="title" required maxlength="120" placeholder="예: [그랜드 오픈] 선문야사 흑야 IF 도트 대격변 안내">
            </label>
            <label class="field">
              <span>공지 본문 (엔터로 자유롭게 줄바꿈 가능 · 최대 4,000자)</span>
              <textarea name="body" required rows="8" maxlength="4000" placeholder="전체 유저에게 알릴 공지 내용을 길게 자유롭게 작성하세요."></textarea>
            </label>
            <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center">
              <label class="check-row" style="margin:0">
                <input type="checkbox" name="popup" checked>
                <span>전 유저 화면에 큰 공지 팝업 즉시 띄우기</span>
              </label>
              <label class="check-row" style="margin:0">
                <input type="checkbox" name="pinned" checked>
                <span>📌 상단 고정 공지</span>
              </label>
            </div>
            <div class="trade-controls">
              <button type="submit" id="gmAnnSubmitBtn" class="btn-amber-sm">📢 전체 공지 게시 (전원 즉시 반영)</button>
              <button type="button" id="gmAnnCancelEditBtn" class="btn-ghost-sm hidden">수정 취소</button>
            </div>
          </form>

          ${(gmData.announcements || []).length ? `
            <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:8px">
              <strong style="font-size:0.9rem">게시된 전체 공지 목록 (${(gmData.announcements || []).length}건)</strong>
              ${(gmData.announcements || []).map((a) => `
                <div class="news-item" style="margin:0">
                  <div class="news-item-head" style="margin-bottom:4px">
                    <strong>${a.pinned ? '📌 ' : ''}${esc(a.title)}</strong>
                    <span class="muted-line">${fmtTime(a.updatedAt || a.createdAt)}</span>
                  </div>
                  <p class="muted-line" style="margin:0 0 8px;white-space:pre-wrap;max-height:90px;overflow:hidden">${esc(a.body)}</p>
                  <div class="trade-controls">
                    <button type="button" class="btn-ghost-sm" data-edit-ann="${a.id}">✏️ 수정</button>
                    <button type="button" class="btn-danger-sm" data-del-ann="${a.id}">🗑️ 삭제</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : '<p class="muted-line" style="margin:10px 0 0">아직 등록된 큰 전체 공지가 없습니다. 위에서 작성하면 유저 상단 [📢 공지] 및 팝업으로 바로 뜹니다!</p>'}
        </div>

        <div class="gm-card">
          <h3>한 줄 긴급 공지 배너 (상단 빨간 띠)</h3>
          <form id="gmNoticeForm" class="stack-form">
            <input type="text" name="text" maxlength="160" value="${esc(gmData.config?.bannerNotice || '')}" placeholder="비우고 저장하면 상단 한 줄 배너가 내려갑니다.">
            <div><button type="submit" class="btn-accent-sm">한 줄 배너 반영</button></div>
          </form>
        </div>

        <div class="gm-card">
          <h3>전서버 특별 보급</h3>
          <form id="gmRewardAllForm" class="stack-form">
            <div class="field-row">
              <label class="field"><span>은화 지급</span><input type="number" name="silver" value="300" min="0" max="100000"></label>
              <label class="field"><span>행동력(AP) 지급</span><input type="number" name="ap" value="4" min="0" max="20"></label>
            </div>
            <label class="field"><span>사유</span><input type="text" name="reason" value="운영진 제0부두 특별 보급"></label>
            <div><button type="submit" class="btn-accent-sm">전체 유저 지급</button></div>
          </form>
        </div>
      `;
    } else if (activeTab === 'invites') {
      const invites = gmData.invites || [];
      gmBody.innerHTML = `
        <div class="gm-card">
          <div class="section-head">
            <h3>🎟️ 코드배포제 상태: ${gmData.config?.inviteOnly ? 'ON (초대 코드 필수)' : 'OFF (자유 가입)'}</h3>
            <button type="button" class="btn-accent-sm" data-gm-btn="toggle_invite_only">
              ${gmData.config?.inviteOnly ? '자유 가입(OFF)으로 전환' : '코드배포제(ON) 켜기'}
            </button>
          </div>
          <form id="gmInviteForm" class="stack-form">
            <div class="field-row">
              <label class="field"><span>발급 개수 (1~50)</span><input type="number" name="count" value="5" min="1" max="50"></label>
              <label class="field"><span>코드당 사용 인원 (최대 10,000)</span><input type="number" name="maxUses" value="1" min="1" max="10000"></label>
            </div>
            <div class="field-row">
              <label class="field"><span>커스텀 코드 (입력 시 단일 발급)</span><input type="text" name="customCode" placeholder="예: SEONMUN-VIP-2026"></label>
              <label class="field"><span>메모 라벨</span><input type="text" name="label" value="시즌1 동문 배포용"></label>
            </div>
            <div class="trade-controls">
              <button type="submit" class="btn-accent-sm">초대 코드 발급</button>
              <button type="button" id="gmCopyCodesBtn" class="btn-ghost-sm">발급/활성 코드 일괄 복사</button>
            </div>
          </form>
          ${lastCreatedCodes.length ? `<p class="muted-line" style="margin-top:8px">방금 발급: <code>${esc(lastCreatedCodes.join(', '))}</code></p>` : ''}
        </div>

        <div class="gm-card table-wrap">
          <table class="data-table">
            <thead><tr><th>코드</th><th>라벨</th><th>사용/최대</th><th>상태</th><th>관리</th></tr></thead>
            <tbody>
              ${invites.map((inv) => `
                <tr>
                  <td><strong>${esc(inv.code)}</strong></td>
                  <td>${esc(inv.label)}</td>
                  <td>${inv.usedCount} / ${Number(inv.maxUses).toLocaleString()}</td>
                  <td>${inv.revoked ? '폐기됨' : inv.usedCount >= inv.maxUses ? '소진' : '활성'}</td>
                  <td>${inv.revoked ? '-' : `<button type="button" class="btn-danger-sm" data-revoke-code="${esc(inv.code)}">폐기</button>`}</td>
                </tr>
              `).join('') || '<tr><td colspan="5">발급된 코드가 없습니다.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeTab === 'tickets') {
      const tickets = gmData.tickets || [];
      gmBody.innerHTML = tickets.length
        ? tickets.map((t) => `
            <div class="gm-card">
              <div class="section-head">
                <strong>[${esc(t.category)}] ${esc(t.title)}</strong>
                <span class="muted-line">${esc(t.displayName)} · ${fmtTime(t.createdAt)} · ${t.status === 'open' ? '🔴 미처리' : '✅ 답변 완료'}</span>
              </div>
              <p style="margin:6px 0">${esc(t.body)}</p>
              ${t.status === 'resolved'
                ? `<p class="muted-line">답변: ${esc(t.reply)} (${fmtTime(t.repliedAt)})</p>`
                : `<form class="chat-form" data-reply-ticket="${esc(t.id)}">
                     <input type="text" name="reply" required placeholder="답변 입력 (작성자에게 1:1 밀담 DM 자동 발송)">
                     <button type="submit" class="btn-accent-sm">답변·DM 발송</button>
                   </form>`}
            </div>
          `).join('')
        : '<div class="gm-card"><p class="muted-line">접수된 건의·버그·신고가 없습니다.</p></div>';
    } else if (activeTab === 'users') {
      const q = userSearch.trim().toLowerCase();
      const list = (gmData.users || []).filter(
        (u) => !q || u.username.toLowerCase().includes(q) || u.displayName.toLowerCase().includes(q) || u.sectName.includes(q)
      );
      gmBody.innerHTML = `
        <div class="gm-card">
          <h3>🏮 선문야사 시즌 1 무가입 로그인 계정 일괄 등록</h3>
          <p class="muted-line">v1 DB 덤프 JSON (<code>[{"username":"...","displayName":"...","passwordHash":"scrypt:...","sectId":"baekyak"}]</code>)을 붙여넣으면 시즌 1 유저가 가입·초대 코드 없이 원래 아이디/비번으로 즉시 입장합니다.</p>
          <form id="gmLegacyImportForm" class="stack-form" style="margin-top:8px">
            <textarea name="usersJson" rows="3" placeholder='[{"username":"s1user","displayName":"도호","passwordHash":"scrypt:...","sectId":"baekyak"}]'></textarea>
            <div><button type="submit" class="btn-accent-sm">시즌 1 계정 명부 등록</button></div>
          </form>
        </div>
        <div class="gm-card">
          <div class="chat-form">
            <input type="search" id="gmUserSearchInput" value="${esc(userSearch)}" placeholder="아이디 · 도호 · 선문 검색">
          </div>
        </div>
        <div class="gm-card table-wrap">
          <table class="data-table">
            <thead><tr><th>도호(ID)</th><th>선문</th><th>은화/명성</th><th>상태</th><th>관리</th></tr></thead>
            <tbody>
              ${list.map((u) => `
                <tr>
                  <td><strong>${esc(u.displayName)}</strong><br><small class="muted-line">@${esc(u.username)}</small></td>
                  <td>${esc(u.sectName)}</td>
                  <td>${u.silver.toLocaleString()}냥 / ${u.fame}</td>
                  <td>${u.banned ? '차단됨' : '정상'}</td>
                  <td>
                    <div class="trade-controls">
                      <button type="button" class="btn-ghost-sm" data-u-reward="${esc(u.id)}">+500냥</button>
                      <button type="button" class="btn-ghost-sm" data-u-resetpw="${esc(u.id)}">비번초기화</button>
                      <button type="button" class="btn-danger-sm" data-u-ban="${esc(u.id)}">${u.banned ? '해제' : '차단'}</button>
                    </div>
                  </td>
                </tr>
              `).join('') || '<tr><td colspan="5">검색 결과가 없습니다.</td></tr>'}
            </tbody>
          </table>
        </div>
      `;
    } else if (activeTab === 'purge') {
      gmBody.innerHTML = `
        <div class="gm-card">
          <h3>채팅 · 기사 · 암시장 1클릭 청소</h3>
          <p class="muted-line">거래판 청소 시 등록된 물품과 예치 은화는 등록자에게 안전하게 반환됩니다.</p>
          <div class="trade-controls" style="margin-top:12px">
            <button type="button" class="btn-danger-sm" data-purge="chat">전체 담소 채팅 청소</button>
            <button type="button" class="btn-danger-sm" data-purge="news">이전 흑야판 기사 청소</button>
            <button type="button" class="btn-danger-sm" data-purge="orders">암시장 거래판 청소</button>
          </div>
        </div>
      `;
    }

    bindBodyEvents();
  }

  function bindBodyEvents() {
    gmBody.querySelectorAll('[data-gm-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.gmBtn;
        if (act === 'reset_season' && !confirm('정말 현재 시즌을 마감하고 명예의 전당 기록 후 차기 2주 시즌을 시작할까요?')) return;
        if (act === 'reboot_season1' && !confirm('계정은 유지하고 제1시즌 1일차로 리부트 초기화할까요?')) return;
        if (act === 'full_wipe_server' && !confirm('정말 기존 체류자·유저·세션·기록을 모두 삭제하고 완전 백지 개장할까요? (시즌1 연동·초대코드는 유지)')) return;
        runGm(act);
      });
    });

    const s1UrlForm = gmBody.querySelector('#gmS1UrlForm');
    s1UrlForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      runGm('set_s1_url', { s1AuthUrl: new FormData(s1UrlForm).get('s1AuthUrl') });
    });

    const s1BackupForm = gmBody.querySelector('#gmS1BackupSyncForm');
    s1BackupForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(s1BackupForm);
      runGm('sync_s1_backup', {
        s1AuthUrl: fd.get('s1AuthUrl'),
        s1AdminKey: fd.get('s1AdminKey'),
      });
    });

    const bigAnnForm = gmBody.querySelector('#gmBigAnnouncementForm');
    const annSubmitBtn = gmBody.querySelector('#gmAnnSubmitBtn');
    const annCancelBtn = gmBody.querySelector('#gmAnnCancelEditBtn');
    bigAnnForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(bigAnnForm);
      const editId = String(fd.get('editId') || '').trim();
      const payload = {
        title: fd.get('title'),
        body: fd.get('body'),
        popup: Boolean(bigAnnForm.querySelector('input[name="popup"]')?.checked),
        pinned: Boolean(bigAnnForm.querySelector('input[name="pinned"]')?.checked),
      };
      if (editId) {
        runGm('edit_announcement', { id: editId, ...payload });
      } else {
        runGm('publish_announcement', payload);
      }
    });
    annCancelBtn?.addEventListener('click', () => {
      if (!bigAnnForm) return;
      bigAnnForm.reset();
      bigAnnForm.querySelector('input[name="editId"]').value = '';
      if (annSubmitBtn) annSubmitBtn.textContent = '📢 전체 공지 게시 (전원 즉시 반영)';
      annCancelBtn.classList.add('hidden');
    });
    gmBody.querySelectorAll('[data-edit-ann]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = (gmData.announcements || []).find((a) => a.id === btn.dataset.editAnn);
        if (!target || !bigAnnForm) return;
        bigAnnForm.querySelector('input[name="editId"]').value = target.id;
        bigAnnForm.querySelector('input[name="title"]').value = target.title || '';
        bigAnnForm.querySelector('textarea[name="body"]').value = target.body || '';
        const popEl = bigAnnForm.querySelector('input[name="popup"]');
        if (popEl) popEl.checked = Boolean(target.popup);
        const pinEl = bigAnnForm.querySelector('input[name="pinned"]');
        if (pinEl) pinEl.checked = Boolean(target.pinned);
        if (annSubmitBtn) annSubmitBtn.textContent = '💾 공지 수정 저장';
        annCancelBtn?.classList.remove('hidden');
        bigAnnForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });
    gmBody.querySelectorAll('[data-del-ann]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('이 공지사항을 삭제할까요?')) return;
        runGm('delete_announcement', { id: btn.dataset.delAnn });
      });
    });

    const noticeForm = gmBody.querySelector('#gmNoticeForm');
    noticeForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      runGm('set_notice', { text: new FormData(noticeForm).get('text') });
    });

    const rewardAllForm = gmBody.querySelector('#gmRewardAllForm');
    rewardAllForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(rewardAllForm);
      runGm('reward_all', { silver: fd.get('silver'), ap: fd.get('ap'), reason: fd.get('reason') });
    });

    const inviteForm = gmBody.querySelector('#gmInviteForm');
    inviteForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(inviteForm);
      runGm('create_invites', {
        count: fd.get('count'),
        maxUses: fd.get('maxUses'),
        customCode: fd.get('customCode'),
        label: fd.get('label'),
      });
    });

    gmBody.querySelector('#gmCopyCodesBtn')?.addEventListener('click', async () => {
      const codes = lastCreatedCodes.length
        ? lastCreatedCodes
        : (gmData.invites || []).filter((i) => !i.revoked && i.usedCount < i.maxUses).map((i) => i.code);
      if (!codes.length) return toast('복사할 활성 코드가 없습니다.', true);
      try {
        await navigator.clipboard.writeText(codes.join('\n'));
        toast(`초대 코드 ${codes.length}건을 클립보드에 복사했습니다.`);
      } catch {
        toast('클립보드 복사를 지원하지 않는 환경입니다.', true);
      }
    });

    gmBody.querySelectorAll('[data-revoke-code]').forEach((btn) => {
      btn.addEventListener('click', () => runGm('revoke_invite', { code: btn.dataset.revokeCode }));
    });

    gmBody.querySelectorAll('[data-reply-ticket]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const reply = new FormData(form).get('reply');
        runGm('reply_ticket', { ticketId: form.dataset.replyTicket, reply });
      });
    });

    const legacyForm = gmBody.querySelector('#gmLegacyImportForm');
    legacyForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      runGm('import_legacy_users', { users: new FormData(legacyForm).get('usersJson') });
    });

    const searchInput = gmBody.querySelector('#gmUserSearchInput');
    searchInput?.addEventListener('input', () => {
      userSearch = searchInput.value;
      render();
      const again = gmBody.querySelector('#gmUserSearchInput');
      again?.focus();
      again?.setSelectionRange(userSearch.length, userSearch.length);
    });

    gmBody.querySelectorAll('[data-u-reward]').forEach((btn) => {
      btn.addEventListener('click', () => runGm('user_reward', { userId: btn.dataset.uReward, silver: 500, fame: 30 }));
    });
    gmBody.querySelectorAll('[data-u-resetpw]').forEach((btn) => {
      btn.addEventListener('click', () => runGm('user_reset_pw', { userId: btn.dataset.uResetpw, newPassword: 'noir1234' }));
    });
    gmBody.querySelectorAll('[data-u-ban]').forEach((btn) => {
      btn.addEventListener('click', () => runGm('user_toggle_ban', { userId: btn.dataset.uBan }));
    });
    gmBody.querySelectorAll('[data-purge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!confirm('선택한 항목을 청소할까요?')) return;
        runGm('purge_content', { target: btn.dataset.purge });
      });
    });
  }

  gmDialog.querySelectorAll('[data-gm-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      activeTab = tabBtn.dataset.gmTab;
      gmDialog.querySelectorAll('[data-gm-tab]').forEach((b) => b.classList.toggle('is-active', b === tabBtn));
      render();
    });
  });

  return {
    open() {
      if (!gmDialog.open) gmDialog.showModal();
      refresh();
    },
    refresh,
  };
}
