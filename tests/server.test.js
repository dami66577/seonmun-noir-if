import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createNoirServer } from '../server/index.js';
import { createInitialState, checkKstMidnightRollover, getKstDateKey } from '../server/engine.js';
import { signSsoToken } from '../server/auth.js';
import { createWebSocketClient } from '../vendor/ws/wsServer.js';

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const ws = createWebSocketClient(url);
    const inbox = [];
    const waiters = new Map();
    let seq = 1;
    let initPacket = null;

    ws.on('message', (raw) => {
      const msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      inbox.push(msg);
      if (msg.type === 'connected' && !initPacket) {
        initPacket = msg;
        resolve({ ws, inbox, initPacket, call });
        return;
      }
      if (msg.type === 'reply' && msg.reqId && waiters.has(msg.reqId)) {
        const fn = waiters.get(msg.reqId);
        waiters.delete(msg.reqId);
        fn(msg);
      }
    });
    ws.on('error', reject);

    function call(type, payload = {}) {
      return new Promise((res) => {
        const reqId = `t_${seq++}`;
        waiters.set(reqId, res);
        ws.send(JSON.stringify({ type, reqId, ...payload }));
      });
    }
  });
}

test('선문야사: 흑야 IF 통합 테스트 (인증·코드배포제·밀수·구역·GM·2주 시즌 계승·HTTP 캐시)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seonmun-noir-test-'));
  const srv = createNoirServer({
    env: {
      DATA_DIR: tmpDir,
      ADMIN_KEY: 'super-secret-gm-key',
      SSO_SECRET: 'shared-seonmun-sso-secret',
      INITIAL_INVITE_CODE: 'S1-TEST-OPEN',
      S1_ONLY: '0',
    },
  });

  const addr = await srv.listen(0, '[::]'); // Railway [::] HOST 폴백 방어 동시 검증!
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  try {
    // 1. /healthz + 정적 파일 gzip & ETag 304 + /vendor 장기 캐시
    const hz = await fetch(`${baseUrl}/healthz`).then((r) => r.json());
    assert.equal(hz.ok, true);
    assert.equal(hz.season, 1);

    const htmlRes = await fetch(`${baseUrl}/`, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(htmlRes.status, 200);
    const etag = htmlRes.headers.get('etag');
    assert.ok(etag);
    const notMod = await fetch(`${baseUrl}/`, { headers: { 'If-None-Match': etag } });
    assert.equal(notMod.status, 304);

    const vendorRes = await fetch(`${baseUrl}/vendor/share_card/index.js`);
    assert.equal(vendorRes.status, 200);
    assert.match(vendorRes.headers.get('cache-control') || '', /immutable/);

    const isoRes = await fetch(`${baseUrl}/vendor/tilemap_iso/index.js`);
    assert.equal(isoRes.status, 200);
    const chartRes = await fetch(`${baseUrl}/vendor/ui_kit/lineChart.js`);
    assert.equal(chartRes.status, 200);

    // 2. WebSocket 접속 + 정적 catalog 1회 전송 + 주식판 히스토리 워밍업 + 게스트 차단 확인
    const c1 = await connectClient(wsUrl);
    assert.equal(c1.initPacket.catalog.sects.length, 12);
    assert.ok(c1.initPacket.state.market.history.length >= 10);
    assert.ok(c1.initPacket.state.market.rumors.length >= 1);
    assert.equal(c1.initPacket.state.config.inviteOnly, true);

    const guestBlocked = await c1.call('market.trade', { action: 'buy', commodityId: 'raw_sugar', qty: 1 });
    assert.equal(guestBlocked.ok, false);

    // 3. 코드배포제 ON 상태에서 초대 코드 없이 가입 차단 확인
    const noInvite = await c1.call('auth.register', {
      username: 'baek01',
      displayName: '백운도사',
      password: 'password123',
      sectId: 'baekyak',
    });
    assert.equal(noInvite.ok, false);

    // 4. 초대 코드 + 선문야사 시즌 1 동문 연동 회원가입
    const reg1 = await c1.call('auth.register', {
      inviteCode: 'S1-TEST-OPEN',
      username: 'baek01',
      displayName: '섭약사',
      password: 'password123',
      sectId: 'baekyak',
      legacyS1Name: '섭약동',
      legacyS1SectId: 'baekyak',
    });
    assert.equal(reg1.ok, true);
    assert.ok(reg1.token);

    // 5. 두 번째 유저(화후각) 가입 + 백당 밀수/정제/구역 항쟁/에스크로 거래
    const c2 = await connectClient(wsUrl);
    const reg2 = await c2.call('auth.register', {
      inviteCode: 'S1-TEST-OPEN',
      username: 'hwahu01',
      displayName: '백율석제자',
      password: 'password123',
      sectId: 'hwahugak',
    });
    assert.equal(reg2.ok, true);

    const refine = await c1.call('guild.action', { action: 'refine_sugar' });
    assert.equal(refine.ok, true);

    const orderCreate = await c1.call('order.create', {
      kind: 'sell',
      itemId: 'white_sugar',
      qty: 1,
      price: 250,
    });
    assert.equal(orderCreate.ok, true);

    const orderFill = await c2.call('order.fulfill', { orderId: orderCreate.order.id });
    assert.equal(orderFill.ok, true);

    const distAct = await c2.call('district.action', { districtId: 'hanbing', action: 'attack' });
    assert.equal(distAct.ok, true);

    // 5-2. 심야 위치 이동 (travel.start) + 중립 성지 불가침 방어 검증
    const trRes = await c2.call('travel.start', { districtId: 'hanbing' });
    assert.equal(trRes.ok, true);
    assert.equal(trRes.travel.toId, 'hanbing');

    const sanctuaryAttack = await c2.call('district.action', { districtId: 'hwahu_bakery', action: 'attack' });
    assert.equal(sanctuaryAttack.ok, false);

    // 5-3. 기문 홍차 매입(평단가 기록) + 화후 특제 밀크티 블렌딩 검증
    const buyTea = await c2.call('market.trade', { action: 'buy', commodityId: 'black_tea', qty: 1 });
    assert.equal(buyTea.ok, true);
    assert.ok(srv.state.users[reg2.userId].season.avgCosts.black_tea > 0);
    const blend = await c2.call('guild.action', { action: 'blend_milktea' });
    assert.equal(blend.ok, true);
    assert.equal(srv.state.users[reg2.userId].season.inventory.milk_tea_set, 1);

    // 5-4. 1시간 세관 유치장 수감 -> 거래/이동 차단 -> 타 유저 보석 구출 & 본인 보석 석방 검증
    srv.state.users[reg1.userId].season.detainedUntil = Date.now() + 60 * 60 * 1000;
    srv.state.users[reg1.userId].season.bailAmount = 450;
    const jailedTrade = await c1.call('market.trade', { action: 'buy', commodityId: 'raw_sugar', qty: 1 });
    assert.equal(jailedTrade.ok, false);

    srv.state.users[reg2.userId].season.silver = 2000;
    const rescue = await c2.call('bail.rescue', { targetUserId: reg1.userId });
    assert.equal(rescue.ok, true);
    assert.equal(srv.state.users[reg1.userId].season.detainedUntil, 0);

    srv.state.users[reg1.userId].season.detainedUntil = Date.now() + 60 * 60 * 1000;
    srv.state.users[reg1.userId].season.bailAmount = 300;
    srv.state.users[reg1.userId].season.silver = 1000;
    const selfBail = await c1.call('bail.pay');
    assert.equal(selfBail.ok, true);
    assert.equal(srv.state.users[reg1.userId].season.detainedUntil, 0);

    // 5-5. 선문야사 시즌 1 무가입 즉시 로그인 (v1 scrypt: 해시 & HMAC SSO 1클릭 점프) 검증
    const s1Salt = 'abcdef1234567890';
    const s1Derived = crypto.scryptSync('s1pass99', s1Salt, 64).toString('hex');
    await c1.call('gm.auth', { adminKey: 'super-secret-gm-key' });
    const imp = await c1.call('gm.action', {
      action: 'import_legacy_users',
      params: {
        users: [
          { username: 's1master', displayName: '화양고수', passwordHash: `scrypt:${s1Salt}:${s1Derived}`, sectId: 'hwayang' },
          { username: 's1old', displayName: '청검선배', passwordHash: `sha256:${crypto.createHash('sha256').update('oldpw').digest('hex')}`, sectId: 'cheonggeom' },
        ],
      },
    });
    assert.equal(imp.ok, true);

    const cS1 = await connectClient(wsUrl);
    // 코드배포제 ON 상태에서도 회원가입 없이 원래 시즌1 아이디/비번으로 1방 입장!
    const s1Login = await cS1.call('auth.login', { username: 's1master', password: 's1pass99' });
    assert.equal(s1Login.ok, true);
    assert.equal(s1Login.provisionedFromS1, true);
    assert.equal(srv.state.users[s1Login.userId].legacy.s1Name, '화양고수');

    const cS1Old = await connectClient(wsUrl);
    const s1OldLogin = await cS1Old.call('auth.login', { username: 's1old', password: 'oldpw' });
    assert.equal(s1OldLogin.ok, true);

    // 본편 -> 흑야 IF 1클릭 SSO 점프 토큰 로그인
    const cSso = await connectClient(wsUrl);
    const ssoTok = signSsoToken({ username: 's2jumper', displayName: '운각도사', sectId: 'ungak', exp: Date.now() + 60000 }, 'shared-seonmun-sso-secret');
    const ssoLogin = await cSso.call('auth.sso', { ssoToken: ssoTok });
    assert.equal(ssoLogin.ok, true);

    // 5-6. 6대 마피아 암투 전체 검증 (보스/집결령/쿠데타 · 밀정/감찰 · 현상수배 · 의형제/배신 · 경매 · 공중전화 · 전당포)
    assert.equal((await cS1.call('boss.claim')).ok, true);
    assert.equal((await cS1.call('boss.rally', { districtId: 'hanbing' })).ok, true);
    assert.equal((await cS1Old.call('spy.enlist')).ok, true);
    assert.equal((await cS1Old.call('spy.sabotage', { districtId: 'hanbing' })).ok, true);
    assert.equal((await cS1.call('spy.accuse', { targetUserId: s1OldLogin.userId })).ok, true);
    const spyCaught = await cSso.call('spy.accuse', { targetUserId: s1OldLogin.userId });
    assert.equal(spyCaught.ok, true);
    assert.equal(spyCaught.caughtSpy, true);
    assert.ok(srv.state.users[s1OldLogin.userId].season.detainedUntil > Date.now());

    // 쿠데타 연판장
    assert.equal((await cSso.call('boss.coup')).ok, true);
    const coupWin = await cS1Old.call('boss.coup');
    assert.equal(coupWin.ok, true);
    assert.equal(coupWin.coupSuccess, true);

    // 현상수배 + 의형제/배신 + 블라인드 경매 + 익명 공중전화 + 전당포
    srv.state.users[s1Login.userId].season.silver = 3000;
    const bnt = await cS1.call('bounty.post', { targetUserId: reg2.userId, amount: 300, reason: '밀크티 독점' });
    assert.equal(bnt.ok, true);
    const oathReq = await c1.call('oath.propose', { targetUsername: 'hwahu01' });
    assert.equal(oathReq.ok, true);
    assert.equal((await c2.call('oath.accept', { requestId: oathReq.request.id })).ok, true);
    const betray = await c1.call('oath.betray');
    assert.equal(betray.ok, true);
    assert.equal(srv.state.users[reg1.userId].season.betrayerMark, true);

    assert.equal((await cS1.call('auction.bid', { amount: 600 })).ok, true);
    assert.equal((await c1.call('gm.action', { action: 'settle_auction' })).ok, true);
    assert.equal((await cS1.call('phone.rumor', { text: '오늘 밤 한빙부두에 큰손 뜬다!' })).ok, true);
    const pawn = await cS1.call('pawn.pledge', { commodityId: 'raw_sugar', qty: 1 });
    assert.equal(pawn.ok, true);
    assert.equal((await cS1.call('pawn.redeem', { loanId: pawn.loan.id })).ok, true);

    // 5-7. 본편 계승 1:1 3합 비무 강탈전 검증 (중립 성지 불가침 + 방어 덱 저장 + 3합 결투 리포트)
    srv.state.users[s1Login.userId].season.currentDistrictId = 'hwahu_bakery';
    srv.state.users[reg2.userId].season.currentDistrictId = 'hwahu_bakery';
    srv.state.users[s1Login.userId].season.ap = 12;
    const robSanctuary = await cS1.call('rob.player', { targetUserId: reg2.userId, tactic: 'rush', slots: ['strike', 'sig', 'guard'] });
    assert.equal(robSanctuary.ok, false);

    const saveDef = await c2.call('duel.loadout', { tactic: 'counter', slots: ['guard', 'sig', 'strike'] });
    assert.equal(saveDef.ok, true);

    srv.state.users[s1Login.userId].season.currentDistrictId = 'hanbing';
    srv.state.users[reg2.userId].season.currentDistrictId = 'hanbing';
    srv.state.users[reg2.userId].season.travel = null;
    srv.state.users[reg2.userId].season.gear.bodyguard_kit = 1;
    const duelRes = await cS1.call('rob.player', { targetUserId: reg2.userId, tactic: 'feint', slots: ['trick', 'sig', 'strike'] });
    assert.equal(duelRes.ok, true);
    assert.ok(duelRes.duelReport);
    assert.ok(duelRes.duelReport.rounds.length >= 1);
    assert.equal(duelRes.duelReport.defender.kitUsed, true);

    // 5-8. 비무 패배자 백약의원 강제 입원 -> 백약곡 의원(c1) 왕진 치료 즉시 퇴원 검증
    const loserId = duelRes.duelReport.attackerWon ? reg2.userId : s1Login.userId;
    assert.ok(srv.state.users[loserId].season.hospitalUntil > Date.now());
    const docHeal = await c1.call('clinic.heal', { targetUserId: loserId });
    assert.equal(docHeal.ok, true);
    assert.equal(srv.state.users[loserId].season.hospitalUntil, 0);

    // 5-9. 4대 세부 RP 채널 (부두전체 / 현재부두 / 진영RP / 단체RP) 전송 검증
    assert.equal((await c1.call('chat.send', { channel: 'rp_all', text: '비 오는 항구 전체 RP' })).channel, 'rp_all');
    assert.equal((await c1.call('chat.send', { channel: 'rp_dist', text: '현재 부두 현장 RP' })).ok, true);
    assert.equal((await c1.call('chat.send', { channel: 'rp_side', text: '진영 전용 RP' })).ok, true);
    assert.equal((await c1.call('chat.send', { channel: 'rp_sect', text: '선문 단체 RP' })).channel, 'rp_sect:baekyak');

    cS1.ws.close();
    cS1Old.ws.close();
    cSso.ws.close();

    // 6. 아바타 업로드 -> GET /api/avatar/:key + 304 확인
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';
    const avUp = await fetch(`${baseUrl}/api/avatar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: reg1.token, dataUrl: tinyPng }),
    }).then((r) => r.json());
    assert.equal(avUp.ok, true);
    assert.match(avUp.avatarUrl, /^\/api\/avatar\//);

    const avGet = await fetch(`${baseUrl}${avUp.avatarUrl}`);
    assert.equal(avGet.status, 200);
    const avEtag = avGet.headers.get('etag');
    const av304 = await fetch(`${baseUrl}${avUp.avatarUrl}`, { headers: { 'If-None-Match': avEtag } });
    assert.equal(av304.status, 304);

    // 7. 온디맨드 호외 공유 카드 RPC
    const cardRes = await c1.call('card.get');
    assert.equal(cardRes.ok, true);
    assert.equal(cardRes.card.templateId, 'newspaper');
    assert.equal(cardRes.card.data.paper, '선문야사 흑야판');

    // 8. 건의함 접수 -> GM 인증 -> 답변(DM 자동 발송) -> 10,000명 코드 발급 -> 2주 시즌 결산 & 영구 계승 확인
    const tkt = await c1.call('ticket.submit', { category: '건의', title: '화후각 카스텔라 맛있어요', body: '각설탕도 추가해 주세요!' });
    assert.equal(tkt.ok, true);

    const badGm = await c1.call('gm.auth', { adminKey: 'wrong-key' });
    assert.equal(badGm.ok, false);

    const okGm = await c1.call('gm.auth', { adminKey: 'super-secret-gm-key' });
    assert.equal(okGm.ok, true);

    const replyRes = await c1.call('gm.action', {
      action: 'reply_ticket',
      params: { ticketId: tkt.ticket.id, reply: '확인했습니다! 다음 시즌에 반영하겠습니다.' },
    });
    assert.equal(replyRes.ok, true);
    assert.equal(replyRes.dmTargetId, reg1.userId);

    const bigCode = await c1.call('gm.action', {
      action: 'create_invites',
      params: { count: 1, maxUses: 10000, customCode: 'MASS-10K', label: '대규모 배포' },
    });
    assert.equal(bigCode.ok, true);

    const resetRes = await c1.call('gm.action', { action: 'reset_season', params: { reason: '테스트 결산' } });
    assert.equal(resetRes.ok, true);
    assert.equal(srv.state.season.number, 2);
    assert.equal(srv.state.hallOfFame.length, 1);

    // 시즌 2 전환 후에도 기존 계정 로그인/토큰 복원 & 시즌1 동문 인장 영구 계승 확인!
    const c3 = await connectClient(wsUrl);
    const hello = await c3.call('auth.hello', { token: reg1.token, adminKey: 'super-secret-gm-key' });
    assert.equal(hello.ok, true);
    assert.equal(hello.authed, true);
    assert.equal(hello.isGm, true);
    assert.equal(srv.state.users[reg1.userId].legacy.s1Name, '섭약동');
    assert.equal(srv.state.users[reg1.userId].season.needsSectChoice, true);

    c1.ws.close();
    c2.ws.close();
    c3.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('선문야사 시즌 1 실시간 API 무가입 연동 로그인 및 전용 모드 통합 테스트', async () => {
  // Mock 선문야사 시즌 1 서버 (dami66577/seonmun-yasa 스펙 100% 재현)
  let s1Password = 's1pass2026';
  let logoutCalled = 0;
  const mockS1 = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url === '/api/health') {
      res.end(JSON.stringify({ ok: true, db: true, ready: true }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/login') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const { username, password } = JSON.parse(body || '{}');
        if (username === '청풍도인' && password === s1Password) {
          res.end(JSON.stringify({ token: 'mock-s1-bearer-token', username: '청풍도인' }));
        } else {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: '아이디 또는 비밀번호가 맞지 않습니다.' }));
        }
      });
      return;
    }
    if (req.method === 'GET' && req.url === '/api/save/main') {
      if (req.headers.authorization !== 'Bearer mock-s1-bearer-token') {
        res.statusCode = 401;
        res.end(JSON.stringify({ error: '로그인이 필요합니다.' }));
        return;
      }
      res.end(JSON.stringify({
        state: { name: '청풍화', sect: 'cheonggeom', realm: 3, merit: 4200 },
        rev: 12,
        updatedAt: Date.now(),
        resetAt: 0,
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/logout') {
      logoutCalled += 1;
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise((r) => mockS1.listen(0, '127.0.0.1', r));
  const mockPort = mockS1.address().port;
  const mockUrl = `http://127.0.0.1:${mockPort}`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seonmun-noir-s1bridge-'));
  const srv = createNoirServer({
    env: {
      DATA_DIR: tmpDir,
      ADMIN_KEY: 'gm-key-s1',
      S1_AUTH_URL: mockUrl,
    },
  });
  const addr = await srv.listen(0, '127.0.0.1');
  const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

  try {
    const c = await connectClient(wsUrl);
    assert.equal(c.initPacket.state.config.s1Only, true);
    assert.equal(c.initPacket.state.config.s1Linked, true);

    // 1. 시즌 1 전용 모드에서는 신규 가입 차단
    const regBlocked = await c.call('auth.register', {
      username: 'outsider01',
      displayName: '외부인',
      password: 'password123',
      sectId: 'hwayang',
    });
    assert.equal(regBlocked.ok, false);

    // 2. 잘못된 비밀번호 차단
    const badLogin = await c.call('auth.login', { username: '청풍도인', password: 'wrong' });
    assert.equal(badLogin.ok, false);

    // 3. 시즌 1 한글 아이디 + 비밀번호로 회원가입 없이 즉시 로그인 & 도호/선문 자동 동기화
    const s1Login = await c.call('auth.login', { username: '청풍도인', password: s1Password });
    assert.equal(s1Login.ok, true);
    assert.equal(s1Login.provisionedFromS1, true);
    const createdUser = srv.state.users[s1Login.userId];
    assert.equal(createdUser.displayName, '청풍화');
    assert.equal(createdUser.season.sectId, 'cheonggeom');
    assert.equal(createdUser.legacy.s1Name, '청풍화');
    assert.ok(createdUser.career.medals.some((m) => m.label === '선문야사 시즌1 동문'));

    // 임시 세션 회수(/api/logout) 비동기 호출 대기 확인
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(logoutCalled >= 1);

    // 4. 시즌 1에서 비밀번호를 변경한 뒤 새 비밀번호로 로그인 시 실시간 재검증 + 로컬 해시 갱신
    s1Password = 'newS1Pass999';
    const syncedLogin = await c.call('auth.login', { username: '청풍도인', password: s1Password });
    assert.equal(syncedLogin.ok, true);
    assert.equal(syncedLogin.userId, s1Login.userId);

    // 5. GM 연결 테스트 & 전용 모드 토글 검증
    const gmAuth = await c.call('gm.auth', { adminKey: 'gm-key-s1' });
    assert.equal(gmAuth.ok, true);
    const probeRes = await c.call('gm.action', { action: 'test_s1_url' });
    assert.equal(probeRes.ok, true);
    assert.equal(probeRes.probe.ok, true);

    const toggleRes = await c.call('gm.action', { action: 'toggle_s1_only' });
    assert.equal(toggleRes.ok, true);
    assert.equal(srv.state.config.s1Only, false);

    // 6. 서버비 최적화 델타 패킷 검증 (chat_append ~200B & market_tick 경량 전송)
    const beforeLen = c.inbox.length;
    const chatRes = await c.call('chat.send', { channel: 'rp_all', text: '경량 델타 채팅 테스트' });
    assert.equal(chatRes.ok, true);
    const chatPacket = c.inbox.slice(beforeLen).find((m) => m.type === 'chat_append');
    assert.ok(chatPacket, 'chat.send 시 풀 스냅샷 대신 chat_append 경량 델타가 전송되어야 함');
    assert.equal(chatPacket.msg.text, '경량 델타 채팅 테스트');

    const beforeTick = c.inbox.length;
    const tickRes = await c.call('market.tick_now');
    assert.equal(tickRes.ok, true);
    const tickPacket = c.inbox.slice(beforeTick).find((m) => m.type === 'market_tick');
    assert.ok(tickPacket, '시세 틱 시 풀 스냅샷 대신 market_tick 경량 델타가 전송되어야 함');
    assert.ok(tickPacket.market.prices.white_sugar > 0);

    // 7. RP /주사위 서버 판정 + 오늘의 부두 지령 3종 수령 + 머그샷/입원증/비무전보 공유 카드 검증
    const beforeDice = c.inbox.length;
    const diceRes = await c.call('chat.send', { channel: 'rp_all', text: '/주사위 20 세관원 회피' });
    assert.equal(diceRes.ok, true);
    assert.equal(diceRes.isDice, true);
    const dicePacket = c.inbox.slice(beforeDice).find((m) => m.type === 'chat_append' && m.msg?.isDice);
    assert.ok(dicePacket);
    assert.match(dicePacket.msg.text, /세관원 회피 · 1d20 판정/);

    const buyForMission = await c.call('market.trade', { action: 'buy', commodityId: 'raw_sugar', qty: 1 });
    assert.equal(buyForMission.ok, true);
    const opForMission = await c.call('district.action', { districtId: 'hanbing', action: 'search' });
    assert.equal(opForMission.ok, true);

    const cl1 = await c.call('mission.claim', { kind: 'trade' });
    const cl2 = await c.call('mission.claim', { kind: 'op' });
    const cl3 = await c.call('mission.claim', { kind: 'chat' });
    assert.equal(cl1.ok, true);
    assert.equal(cl2.ok, true);
    assert.equal(cl3.ok, true);
    assert.match(cl3.message, /올클리어 보너스/);

    const mugCard = await c.call('card.get', { mode: 'mugshot' });
    assert.equal(mugCard.ok, true);
    assert.equal(mugCard.card.data.paper, '제0부두 세관 머그샷');
    assert.match(mugCard.card.tweetText, /#선문야사IF/);

    const duelCard = await c.call('card.get', { mode: 'duel', summary: { won: true, opponentName: '혈련객', message: '3합 완승' } });
    assert.equal(duelCard.ok, true);
    assert.equal(duelCard.card.data.edition, '完勝');

    // 8. 심야 항쟁(구역 전면전) 선포 + 심야 숙청 재판 개시/투표 + 킬피드 검증
    const turfRes = await c.call('turf.declare', { districtId: 'hanbing' });
    assert.equal(turfRes.ok, true);
    assert.equal(srv.state.noir.turfWar.districtId, 'hanbing');
    assert.ok(srv.state.noir.killFeed.length >= 1);

    // 같은 백도 진영 유저 2명 추가해 3분 숙청 재판(찬성 2 : 반대 1 -> 즉시 가결 집행!) 검증
    const c2 = await connectClient(wsUrl);
    const r2 = await c2.call('auth.register', { username: 'baek_mate2', displayName: '청검둘', password: 'password123', sectId: 'hwayang', inviteCode: 'NOIR-S1-OPEN' });
    assert.equal(r2.ok, true);
    const c3 = await connectClient(wsUrl);
    const r3 = await c3.call('auth.register', { username: 'baek_mate3', displayName: '운각셋', password: 'password123', sectId: 'ungak', inviteCode: 'NOIR-S1-OPEN' });
    assert.equal(r3.ok, true);
    const c4 = await connectClient(wsUrl);
    const r4 = await c4.call('auth.register', { username: 'baek_spy4', displayName: '수상한넷', password: 'password123', sectId: 'jaha', inviteCode: 'NOIR-S1-OPEN' });
    assert.equal(r4.ok, true);

    const spyEnlist = await c4.call('spy.enlist');
    assert.equal(spyEnlist.ok, true);

    const purgeStart = await c.call('purge.start', { targetUserId: r4.userId, reason: '한빙부두 밀정 의심' });
    assert.equal(purgeStart.ok, true);
    assert.equal(srv.state.noir.purgeTrials.baek.targetUserId, r4.userId);

    const voteNo = await c2.call('purge.vote', { vote: 'no' });
    assert.equal(voteNo.ok, true);
    const voteYes = await c3.call('purge.vote', { vote: 'yes' });
    assert.equal(voteYes.ok, true);
    assert.equal(voteYes.finalized, true);
    assert.equal(srv.state.noir.purgeTrials.baek, null);
    assert.equal(srv.state.users[r4.userId].season.isSpy, false);
    assert.ok(srv.state.users[r4.userId].season.hospitalUntil > Date.now());

    c2.ws.close();
    c3.ws.close();
    c4.ws.close();
    c.ws.close();
  } finally {
    await srv.close();
    await new Promise((r) => mockS1.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('느와르 패치 2탄 통합 테스트 (협박장·보호비금고·탈옥/습격/면회·밀실의뢰·시세조작·독배룰렛)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seonmun-noir-v2-'));
  const srv = createNoirServer({
    env: {
      DATA_DIR: tmpDir,
      ADMIN_KEY: 'test-admin',
      INVITE_ONLY: '0',
      S1_ONLY: '0',
      AUTO_ROUND_MINUTES: '0',
      MARKET_TICK_SECONDS: '0',
    },
  });
  const addr = await srv.listen(0, '127.0.0.1');

  try {
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
    const c1 = await connectClient(wsUrl);
    const c2 = await connectClient(wsUrl);

    const r1 = await c1.call('auth.register', { username: 'noir_boss', displayName: '백도대부', password: 'password123', sectId: 'hwayang' });
    const r2 = await c2.call('auth.register', { username: 'noir_whale', displayName: '낙하큰손', password: 'password123', sectId: 'jaryeon' });
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);

    // 1. 주식판 큰손 협박장 발송 & 거절(폭로 + 주의도 +25% + 혈채 복수권)
    srv.state.users[r2.userId].season.silver = 3000;
    const extRes = await c1.call('extort.send', { targetUserId: r2.userId, reason: '소금 섞은 장부 사본 확보' });
    assert.equal(extRes.ok, true);
    assert.ok(extRes.extortion.amount >= 200);

    const heatBefore = srv.state.users[r2.userId].season.heat || 0;
    const refRes = await c2.call('extort.respond', { extortionId: extRes.extortion.id, accept: false });
    assert.equal(refRes.ok, true);
    assert.equal(srv.state.users[r2.userId].season.heat, Math.min(100, heatBefore + 25));
    assert.ok(srv.state.users[r2.userId].season.bloodDebts[r1.userId]);

    // 2. 점령 구역 보호비(자릿세) 자동 징수 & 보스 수금
    const bossClaim = await c1.call('boss.claim');
    assert.equal(bossClaim.ok, true);
    srv.state.districts.hanbing.owner = 'baek';
    srv.state.users[r2.userId].season.currentDistrictId = 'hanbing';
    srv.state.users[r2.userId].season.inventory.black_tea = 25;
    srv.state.users[r2.userId].season.customsImmunityUntil = Date.now() + 60 * 60 * 1000;
    const sellRival = await c2.call('market.trade', { action: 'sell', commodityId: 'black_tea', qty: 25 });
    assert.equal(sellRival.ok, true);
    assert.ok(srv.state.noir.racketVault.baek >= 100);

    const collectRes = await c1.call('racket.collect');
    assert.equal(collectRes.ok, true);
    assert.equal(srv.state.noir.racketVault.baek, 0);

    // 3. 유치장 면회·사식(-5분) & 탈옥 & 호송차 습격
    const detainEnd = Date.now() + 60 * 60 * 1000;
    srv.state.users[r2.userId].season.detainedUntil = detainEnd;
    srv.state.users[r2.userId].season.bailAmount = 500;
    srv.state.users[r1.userId].season.silver = 1000;
    const visitRes = await c1.call('jail.visit', { targetUserId: r2.userId, note: '두부 먹어라' });
    assert.equal(visitRes.ok, true);
    assert.ok(srv.state.users[r2.userId].season.detainedUntil < detainEnd);

    const breakRes = await c2.call('jail.breakout');
    assert.equal(breakRes.ok, true);

    // 호송차 습격 테스트 (재수감 후)
    srv.state.users[r2.userId].season.detainedUntil = Date.now() + 60 * 60 * 1000;
    srv.state.users[r1.userId].season.ap = 12;
    const ambushRes = await c1.call('jail.ambush', { targetUserId: r2.userId });
    assert.equal(ambushRes.ok, true);
    srv.state.users[r1.userId].season.hospitalUntil = 0;
    srv.state.users[r2.userId].season.detainedUntil = 0;

    // 4. 암흑가 밀실 의뢰 게시판 수행
    const latestSnap1 = [...c1.inbox].reverse().find((m) => m.type === 'state')?.state || c1.initPacket.state;
    assert.ok(latestSnap1.noir.contracts.length >= 1);
    const jobId = latestSnap1.noir.contracts[0].id;
    srv.state.users[r1.userId].season.ap = 12;
    const jobRes = await c1.call('contract.execute', { contractId: jobId });
    assert.equal(jobRes.ok, true);

    // 5. 작전세력 시세조작 (펌핑)
    srv.state.users[r1.userId].season.silver = 1500;
    srv.state.users[r1.userId].season.ap = 12;
    const priceBefore = srv.state.market.prices.white_sugar;
    const manipRes = await c1.call('market.manipulate', { commodityId: 'white_sugar', direction: 'pump' });
    assert.equal(manipRes.ok, true);
    assert.ok(srv.state.market.prices.white_sugar >= priceBefore);

    // 6. 독배(소금물 밀크티) 러시안 룰렛 (poisonIndex 비공개 검증)
    srv.state.users[r1.userId].season.silver = 2000;
    srv.state.users[r2.userId].season.silver = 2000;
    const rltStart = await c1.call('roulette.start', { ante: 200 });
    assert.equal(rltStart.ok, true);
    await new Promise((r) => setTimeout(r, 25));
    const rltSnap = [...c2.inbox].reverse().find((m) => m.type === 'state')?.state;
    assert.ok(rltSnap?.noir?.roulette);
    assert.equal(rltSnap.noir.roulette.poisonIndex, undefined);

    let exploded = false;
    for (let i = 0; i < 6 && !exploded; i++) {
      const actor = i % 2 === 0 ? c2 : c1;
      const pull = await actor.call('roulette.pull');
      assert.equal(pull.ok, true);
      if (pull.poisoned) exploded = true;
    }
    assert.equal(exploded, true);
    assert.equal(srv.state.noir.roulette, null);

    c1.ws.close();
    c2.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('한국시간(KST) 00:00 자정 고정 일차 정산 테스트 (중복/재배포 밀림 방지)', () => {
  const st = createInitialState({});
  // 2026-12-18 23:59:30 KST = 2026-12-18T14:59:30Z
  const beforeMidnight = Date.parse('2026-12-18T14:59:30Z');
  // 2026-12-19 00:00:05 KST = 2026-12-18T15:00:05Z
  const afterMidnight = Date.parse('2026-12-18T15:00:05Z');

  assert.equal(getKstDateKey(beforeMidnight), '2026-12-18');
  assert.equal(getKstDateKey(afterMidnight), '2026-12-19');

  st.season.day = 3;
  st.season.lastRolloverKstDate = '2026-12-18';

  // 자정 30초 전에는 정산되지 않아야 함
  const r1 = checkKstMidnightRollover(st, beforeMidnight);
  assert.equal(r1.rolled, false);
  assert.equal(st.season.day, 3);

  // 한국시간 00:00 넘으면 정확히 1회 일차 정산 (3일차 -> 4일차)
  const r2 = checkKstMidnightRollover(st, afterMidnight);
  assert.equal(r2.rolled, true);
  assert.equal(st.season.day, 4);
  assert.equal(st.season.lastRolloverKstDate, '2026-12-19');

  // 같은 날 재시작/재체크 시 중복 정산되지 않아야 함
  const r3 = checkKstMidnightRollover(st, afterMidnight + 60 * 60 * 1000);
  assert.equal(r3.rolled, false);
  assert.equal(st.season.day, 4);
});

test('느와르 대격변 v3 통합 테스트 (50인 NPC·세관검문·FM도청·바텐딩·5x5금고·이중배신·약국/음식점 세탁·공매도·상회경영권·시즌1 리부트)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seonmun-noir-v3-'));
  const srv = createNoirServer({
    env: {
      DATA_DIR: tmpDir,
      ADMIN_KEY: 'test-admin',
      INVITE_ONLY: '0',
      S1_ONLY: '0',
      AUTO_ROUND_MINUTES: '0',
      MARKET_TICK_SECONDS: '0',
    },
  });
  const addr = await srv.listen(0, '127.0.0.1');

  try {
    const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
    const c1 = await connectClient(wsUrl);
    const r1 = await c1.call('auth.register', { username: 'v3_master', displayName: '흑야지배자', password: 'password123', sectId: 'hwayang' });
    assert.equal(r1.ok, true);

    // 1. 100인 NPC 존재 및 isSpy 비공개 검증
    assert.equal(srv.state.noir.npcs.length, 100);
    const snap1 = [...c1.inbox].reverse().find((m) => m.type === 'state')?.state || c1.initPacket.state;
    assert.equal(snap1.noir.npcs.length, 100);
    assert.equal(snap1.noir.npcs[0].isSpy, undefined);

    // NPC 심문 -> 평정심 감소, 포섭, 화끈한 즉결 처단 & 조직 현상수배 검증
    const targetNpc = srv.state.noir.npcs.find((x) => x.status === 'active' && x.districtId !== 'hwahu_bakery');
    srv.state.users[r1.userId].season.ap = 12;
    srv.state.users[r1.userId].season.silver = 25000;
    const intRes = await c1.call('npc.interrogate', { npcId: targetNpc.id, tactic: 'present' });
    assert.equal(intRes.ok, true);
    const recRes = await c1.call('npc.recruit_spy', { npcId: targetNpc.id });
    assert.equal(recRes.ok, true);
    const assRes = await c1.call('npc.assassinate', { npcId: targetNpc.id });
    assert.equal(assRes.ok, true);
    assert.equal(targetNpc.status, 'dead');
    assert.ok(srv.state.users[r1.userId].season.sectWanted[targetNpc.sectId]);

    // 1-2. 같은 조직 NPC 2차 처단 + 빈사 상태에서 조직원 우르르 다굴 → 실제 사망 → 복수귀 환생 → 원수 처단 검증!
    const secondSameSect = srv.state.noir.npcs.find(
      (x) => x.status === 'active' && x.sectId === targetNpc.sectId && x.id !== targetNpc.id
    );
    assert.ok(secondSameSect);
    srv.state.users[r1.userId].season.ap = 12;
    srv.state.users[r1.userId].season.hp = 10; // 빈사 상태로 다굴 맞으면 확정 사망
    const lethalKill = await c1.call('npc.assassinate', { npcId: secondSameSect.id });
    assert.equal(lethalKill.ok, true);
    assert.equal(lethalKill.died, true);
    assert.ok(srv.state.users[r1.userId].season.dead);
    assert.ok(srv.state.users[r1.userId].season.nemesisNpcIds.length >= 1);

    // 사망 중 행동 차단 검증
    const blockedWhileDead = await c1.call('npc.clinic_rest');
    assert.equal(blockedWhileDead.ok, false);

    // 복수귀 환생 → 체력 100, 제2생, 복수 버프, 수배 초기화, 원수 목록 유지
    const reincRes = await c1.call('npc.reincarnate');
    assert.equal(reincRes.ok, true);
    assert.equal(reincRes.reincarnated, true);
    assert.equal(srv.state.users[r1.userId].season.dead, null);
    assert.equal(srv.state.users[r1.userId].season.hp, 100);
    assert.equal(srv.state.users[r1.userId].season.reincarnations, 1);
    assert.ok(srv.state.users[r1.userId].season.revengeBuffUntil > Date.now());

    // 원수 NPC 직접 처단 → 피의 복수 완수!
    const nemesisId = srv.state.users[r1.userId].season.nemesisNpcIds[0];
    srv.state.users[r1.userId].season.ap = 12;
    srv.state.users[r1.userId].season.hp = 100;
    const revKill = await c1.call('npc.assassinate', { npcId: nemesisId });
    assert.equal(revKill.ok, true);
    assert.equal(revKill.isNemesis, true);
    assert.equal(srv.state.users[r1.userId].season.nemesisNpcIds.includes(nemesisId), false);

    // 1-3. 생존 NPC가 5명 이하로 떨어지면 즉시 100명으로 자동 충원 검증! (6명일 땐 유지 → 5명 도달 시 100명 충원)
    const activeNow = srv.state.noir.npcs.filter((x) => x.status === 'active');
    for (let i = 0; i < activeNow.length - 6; i++) {
      activeNow[i].status = 'dead';
    }
    assert.equal(srv.state.noir.npcs.filter((x) => x.status === 'active').length, 6);
    const triggerNpc = srv.state.noir.npcs.find((x) => x.status === 'active');
    srv.state.users[r1.userId].season.ap = 12;
    srv.state.users[r1.userId].season.hp = 100;
    srv.state.users[r1.userId].season.dead = null;
    const refillKill = await c1.call('npc.assassinate', { npcId: triggerNpc.id });
    assert.equal(refillKill.ok, true);
    assert.equal(srv.state.noir.npcs.length, 100);
    assert.equal(srv.state.noir.npcs.filter((x) => x.status === 'active').length, 100);
    // 후속 테스트를 위해 사망/체력 상태 복구
    srv.state.users[r1.userId].season.dead = null;
    srv.state.users[r1.userId].season.hp = 100;

    // 2. 세관 검문소 서류 호출 & 판정
    srv.state.users[r1.userId].season.ap = 12;
    const cNext = await c1.call('customs.next');
    assert.equal(cNext.ok, true);
    assert.ok(cNext.visitor?.name);
    const cJudge = await c1.call('customs.judge', { decision: 'approve' });
    assert.equal(cJudge.ok, true);

    // 3. FM 주파수 도청 튜너
    const targetFreq = srv.state.noir.radioStations[0].freq;
    const rTune = await c1.call('radio.tune', { freq: targetFreq });
    assert.equal(rTune.ok, true);
    assert.equal(rTune.decoded, true);

    // 4. 심야 밀실 주점 바텐딩
    const barRes = await c1.call('bar.serve', { ingredients: ['liquor', 'sugar_syrup'] });
    assert.equal(barRes.ok, true);

    // 5. 5×5 세관 금고 암호 격자 해독
    srv.state.users[r1.userId].season.ap = 12;
    const brStart = await c1.call('breach.start');
    assert.equal(brStart.ok, true);
    assert.equal(brStart.breach.grid.length, 5);
    const brPick = await c1.call('breach.pick', { row: 0, col: 0 });
    assert.equal(brPick.ok, true);

    // 6. 픽서 의뢰 · 의뢰인 이중배신
    srv.state.users[r1.userId].season.ap = 12;
    const fxRes = await c1.call('fixer.run', { jobType: 'fixer_heist', doubleCross: true });
    assert.equal(fxRes.ok, true);
    assert.equal(fxRes.doubleCross, true);

    // 7. 위장 업소(약국 3500냥 · 국수집 5500냥) 인수 및 고액 자금 세탁
    srv.state.users[r1.userId].season.silver = 25000;
    srv.state.users[r1.userId].season.ap = 12;
    srv.state.users[r1.userId].season.heat = 40;
    const buyPharm = await c1.call('front.buy', { frontId: 'pharmacy' });
    assert.equal(buyPharm.ok, true);
    const buyRest = await c1.call('front.buy', { frontId: 'restaurant' });
    assert.equal(buyRest.ok, true);
    const launderRes = await c1.call('front.launder', { frontId: 'pharmacy', amount: 3000 });
    assert.equal(launderRes.ok, true);
    assert.ok(srv.state.users[r1.userId].season.heat < 40);

    // 8. 죄수의 딜레마 심리전 (고액 판돈)
    const dilRes = await c1.call('dilemma.play', { stake: 1500, choice: 'betray' });
    assert.equal(dilRes.ok, true);

    // 9. 공매도(숏) 진입/청산 & 상회 지분 매입
    srv.state.users[r1.userId].season.silver = 30000;
    const shOpen = await c1.call('short.open', { commodityId: 'white_sugar', qty: 2 });
    assert.equal(shOpen.ok, true);
    const shClose = await c1.call('short.close', { positionId: shOpen.position.id });
    assert.equal(shClose.ok, true);

    const corpBuy = await c1.call('corp.trade', { corpId: 'hanbing_logi', action: 'buy', shares: 10 });
    assert.equal(corpBuy.ok, true);
    assert.equal(srv.state.noir.corpHoldings.hanbing_logi[r1.userId], 10);

    // 10. GM 시즌 1 리부트 초기화 (계정 보존 + 시즌1 1일차 + 100인 NPC 리셋)
    const gmAuth = await c1.call('gm.auth', { adminKey: 'test-admin' });
    assert.equal(gmAuth.ok, true);
    srv.state.season.day = 9;
    const rebootRes = await c1.call('gm.action', { action: 'reboot_season1', params: { reason: '테스트 리부트' } });
    assert.equal(rebootRes.ok, true);
    assert.equal(srv.state.season.number, 1);
    assert.equal(srv.state.season.day, 1);
    assert.ok(srv.state.users[r1.userId]); // 계정 보존 확인!
    assert.equal(srv.state.users[r1.userId].season.silver, 600);
    assert.equal(srv.state.noir.npcs.length, 100);

    // 11. GM 큰 전체 공지사항 작성·수정·삭제 검증
    const pubAnn = await c1.call('gm.action', {
      action: 'publish_announcement',
      params: { title: '그랜드 오픈 안내', body: '첫째 줄\n둘째 줄 공지 본문입니다.', popup: true, pinned: true },
    });
    assert.equal(pubAnn.ok, true);
    assert.equal(srv.state.announcements.length, 1);
    assert.ok(srv.state.announcements[0].body.includes('\n'));
    assert.equal(srv.state.config.latestPopupAnnouncementId, pubAnn.announcement.id);
    const editAnn = await c1.call('gm.action', {
      action: 'edit_announcement',
      params: { id: pubAnn.announcement.id, title: '그랜드 오픈 안내 (수정)', body: '수정된 본문', popup: true, pinned: true },
    });
    assert.equal(editAnn.ok, true);
    assert.equal(srv.state.announcements[0].title, '그랜드 오픈 안내 (수정)');
    const delAnn = await c1.call('gm.action', { action: 'delete_announcement', params: { id: pubAnn.announcement.id } });
    assert.equal(delAnn.ok, true);
    assert.equal(srv.state.announcements.length, 0);

    // 12. GM 서버 완전 백지 초기화(full_wipe_server) — 체류자/유저/세션 0명, S1 연동부·초대코드 보존, 100인 NPC 리셋!
    srv.state.legacyDirectory['tester_s1'] = { username: 'tester_s1', displayName: '시즌1동문', sectId: 'hwayang' };
    const wipeRes = await c1.call('gm.action', { action: 'full_wipe_server', params: { reason: '전면 백지 테스트' } });
    assert.equal(wipeRes.ok, true);
    assert.equal(Object.keys(srv.state.users).length, 0);
    assert.equal(Object.keys(srv.state.sessions).length, 0);
    assert.ok(srv.state.legacyDirectory['tester_s1']);
    assert.equal(srv.state.noir.npcs.length, 100);
    assert.equal(srv.state.rebootVersion, 4);

    c1.ws.close();
  } finally {
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});



