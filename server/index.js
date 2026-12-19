/**
 * 선문야사: 흑야 IF — 무의존성 HTTP + WebSocket 서버
 * - 외부 npm 패키지 0개 (studio-vault vendor/ws + Node 22 내장 모듈)
 * - 정적 파일 메모리 gzip + ETag 304 + /vendor/ 장기 캐시 + /api/avatar/:key 서빙
 * - Railway HOST [::] 크래시 방어 폴백 + SIGTERM/SIGINT 안전 저장
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createWebSocketServer } from '../vendor/ws/wsServer.js';
import {
  GAME_META,
  SEASON_SCENARIOS,
  SECTS,
  SECT_MAP,
  DISTRICTS,
  COMMODITIES,
  GEAR_ITEMS,
  RANKS,
  DUEL_TACTICS,
  DUEL_MOVES,
  SECT_DUEL_SIGS,
} from './catalog.js';
import {
  safeEqualSecret,
  resolveSessionToken,
  verifySsoToken,
  createRateLimiter,
  isInviteRequired,
} from './auth.js';
import { createStorage } from './storage.js';
import { resolveS1AuthUrl, testSeason1Connection, fetchSeason1BackupUsers } from './s1Bridge.js';
import {
  createInitialState,
  ensureStateIntegrity,
  registerAccount,
  loginAccount,
  loginAccountAsync,
  loginViaSsoPayload,
  importLegacyDirectory,
  performMarketTrade,
  performGuildAction,
  useGearItem,
  performDistrictAction,
  startTravel,
  markDailyMission,
  claimDailyMission,
  payBail,
  rescueDetainee,
  tickMarketPrices,
  tickExpiredNoirEvents,
  handleNoirOp,
  publishIntelArticle,
  createMarketOrder,
  fulfillMarketOrder,
  cancelMarketOrder,
  advanceRound,
  checkKstMidnightRollover,
  buildPublicSnapshotBase,
  buildPersonalSnapshot,
  buildShareCardData,
  handleGmAction,
  submitTicket,
  pushDm,
  pruneChatHistory,
} from './engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
});

const COMPRESSIBLE_EXT = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg']);

function buildStaticCache(publicDir) {
  const cache = new Map();
  function walk(dir, relBase = '') {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = `${relBase}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(full, rel);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        const raw = fs.readFileSync(full);
        const gzip = COMPRESSIBLE_EXT.has(ext) ? zlib.gzipSync(raw) : null;
        const etag = `"${crypto.createHash('sha1').update(raw).digest('hex').slice(0, 16)}"`;
        cache.set(rel, {
          raw,
          gzip,
          etag,
          mime: MIME_TYPES[ext] || 'application/octet-stream',
          isVendor: rel.startsWith('/vendor/'),
        });
      }
    }
  }
  walk(publicDir);
  return cache;
}

function readJsonBody(req, maxBytes = 120_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('요청 본문이 너무 큽니다.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON 형식이 올바르지 않습니다.'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeHost(rawHost) {
  if (!rawHost) return '0.0.0.0';
  const trimmed = String(rawHost).trim();
  if (!trimmed || trimmed === '[::]' || trimmed === '::') return '0.0.0.0';
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1) || '0.0.0.0';
  }
  return trimmed;
}

export function createNoirServer(options = {}) {
  const env = options.env || process.env;
  const adminKey = String(env.ADMIN_KEY || '').trim();
  const ssoSecret = String(env.SSO_SECRET || '').trim();
  const isPublicServer = Boolean(adminKey);
  const storage = createStorage(options.rootDir || ROOT_DIR, env);

  const loaded = storage.loadState();
  const prevRebootVer = loaded?.rebootVersion || 0;
  const state = loaded ? ensureStateIntegrity(loaded, env) : createInitialState(env);
  if (!loaded || prevRebootVer !== state.rebootVersion) {
    if (!loaded) state.config.inviteOnly = isInviteRequired(state, env);
    storage.saveNow(state);
  }
  storage.bindStateGetter(() => state);

  const staticCache = buildStaticCache(options.publicDir || PUBLIC_DIR);
  const rateLimiter = createRateLimiter({ windowMs: 10_000, maxEvents: 45 });
  const loginLimiter = createRateLimiter({ windowMs: 60_000, maxEvents: 30 });

  // 정적 카탈로그 (최초 접속 connected 시 1회만 전송)
  const staticCatalog = Object.freeze({
    meta: GAME_META,
    scenarios: SEASON_SCENARIOS,
    sects: SECTS,
    districts: DISTRICTS,
    commodities: COMMODITIES,
    gear: GEAR_ITEMS,
    ranks: RANKS,
    duelTactics: DUEL_TACTICS,
    duelMoves: DUEL_MOVES,
    sectDuelSigs: SECT_DUEL_SIGS,
    isPublicServer,
  });

  // 접속 중인 WS 클라이언트 메타데이터
  const clients = new Map(); // ws -> { id, userId, isGm, ip }

  function sendJson(ws, payload) {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch { /* ignore broken pipe */ }
  }

  let presenceTimer = null;
  function broadcastPresence() {
    if (clients.size === 0 || presenceTimer) return;
    presenceTimer = setTimeout(() => {
      presenceTimer = null;
      if (clients.size === 0) return;
      const packet = JSON.stringify({ type: 'presence', online: clients.size });
      for (const ws of clients.keys()) {
        if (ws.readyState === 1) {
          try { ws.send(packet); } catch { /* ignore */ }
        }
      }
    }, 1200);
    presenceTimer.unref?.();
  }

  function sendStateToOne(ws) {
    const meta = clients.get(ws);
    if (!meta) return;
    const publicBase = buildPublicSnapshotBase(state, clients.size, env);
    const user = meta.userId ? state.users[meta.userId] : null;
    const snap = buildPersonalSnapshot(state, publicBase, user, meta.isGm, meta.isGm ? storage.getStatus() : null);
    sendJson(ws, { type: 'state', state: snap });
  }

  // 폭주 방어 Coalescing 브로드캐스트: 평소엔 0ms 즉시 송출, 250ms 내 연타 폭주 시 1회로 병합해 Egress 90%+ 절감!
  let lastBroadcastAt = 0;
  let broadcastTimer = null;
  function flushBroadcastState() {
    lastBroadcastAt = Date.now();
    if (clients.size === 0) return;
    const publicBase = buildPublicSnapshotBase(state, clients.size, env);
    const storageStatus = storage.getStatus();
    for (const [ws, meta] of clients.entries()) {
      if (ws.readyState !== 1) continue;
      const user = meta.userId ? state.users[meta.userId] : null;
      const snap = buildPersonalSnapshot(state, publicBase, user, meta.isGm, meta.isGm ? storageStatus : null);
      sendJson(ws, { type: 'state', state: snap });
    }
  }

  function broadcastState(forceNow = false) {
    if (clients.size === 0) return;
    const elapsed = Date.now() - lastBroadcastAt;
    if (forceNow || clients.size <= 5 || elapsed >= 250) {
      if (broadcastTimer) {
        clearTimeout(broadcastTimer);
        broadcastTimer = null;
      }
      flushBroadcastState();
      return;
    }
    if (!broadcastTimer) {
      broadcastTimer = setTimeout(() => {
        broadcastTimer = null;
        flushBroadcastState();
      }, 250 - elapsed);
      broadcastTimer.unref?.();
    }
  }

  function broadcastMarketTick() {
    if (clients.size === 0) return;
    // 시세 틱 경량 델타 1회 직렬화 공유 (채팅/명부/뉴스 재전송 차단 -> Egress 90%+ 절감)
    const packet = JSON.stringify({
      type: 'market_tick',
      serverNow: Date.now(),
      market: {
        round: state.market.round,
        tick: state.market.tick || 1,
        day: state.market.day,
        prices: state.market.prices,
        trends: state.market.trends,
        customsDistrictId: state.market.customsDistrictId,
        history: (state.market.history || []).slice(-24),
        rumors: (state.market.rumors || []).slice(0, 6),
        updatedAt: state.market.updatedAt,
      },
    });
    for (const ws of clients.keys()) {
      if (ws.readyState === 1) {
        try { ws.send(packet); } catch { /* ignore */ }
      }
    }
  }

  function canClientSeeChat(meta, chatMsg) {
    if (!chatMsg || chatMsg.hidden) return false;
    const user = meta.userId ? state.users[meta.userId] : null;
    if (user?.blockedIds?.length && user.blockedIds.includes(chatMsg.userId)) return false;
    const ch = chatMsg.channel || 'all';
    if (ch === 'all' || ch === 'rp_all' || ch === 'rp') return true;
    if (meta.isGm) return true;
    const mySide = user ? SECT_MAP[user.season.sectId]?.side : null;
    const mySectId = user?.season?.sectId || null;
    const myDistId = user?.season?.currentDistrictId || 'hwahu_bakery';
    if (ch === 'baek' || ch === 'heuk' || ch === 'neutral') return mySide === ch;
    if (ch.startsWith('rp_side:')) return Boolean(mySide && ch === `rp_side:${mySide}`);
    if (ch.startsWith('rp_sect:')) return Boolean(mySectId && ch === `rp_sect:${mySectId}`);
    if (ch.startsWith('rp_dist:')) return ch === `rp_dist:${myDistId}`;
    return true;
  }

  function broadcastChatAppend(chatMsg) {
    if (clients.size === 0) return;
    // 채팅 1건 경량 델타 1회 직렬화 공유 (25KB 풀 스냅샷 대신 ~200B -> Egress 99% 절감)
    const packet = JSON.stringify({ type: 'chat_append', msg: chatMsg });
    for (const [ws, meta] of clients.entries()) {
      if (ws.readyState !== 1) continue;
      if (!canClientSeeChat(meta, chatMsg)) continue;
      try { ws.send(packet); } catch { /* ignore */ }
    }
  }

  function broadcastChatPatch(type, payloadObj) {
    if (clients.size === 0) return;
    const packet = JSON.stringify({ type, ...payloadObj });
    for (const ws of clients.keys()) {
      if (ws.readyState === 1) {
        try { ws.send(packet); } catch { /* ignore */ }
      }
    }
  }

  function notifyGmsOnly() {
    if (clients.size === 0) return;
    let hasGm = false;
    for (const meta of clients.values()) {
      if (meta.isGm) { hasGm = true; break; }
    }
    if (!hasGm) return;
    const publicBase = buildPublicSnapshotBase(state, clients.size, env);
    const storageStatus = storage.getStatus();
    for (const [ws, meta] of clients.entries()) {
      if (ws.readyState !== 1 || !meta.isGm) continue;
      const user = meta.userId ? state.users[meta.userId] : null;
      const snap = buildPersonalSnapshot(state, publicBase, user, true, storageStatus);
      sendJson(ws, { type: 'state', state: snap });
    }
  }

  function sendStateToUserIds(userIds) {
    const targets = new Set(userIds.filter(Boolean));
    if (!targets.size) return;
    const publicBase = buildPublicSnapshotBase(state, clients.size, env);
    const storageStatus = storage.getStatus();
    for (const [ws, meta] of clients.entries()) {
      if (ws.readyState !== 1) continue;
      if (targets.has(meta.userId) || meta.isGm) {
        const user = meta.userId ? state.users[meta.userId] : null;
        const snap = buildPersonalSnapshot(state, publicBase, user, meta.isGm, meta.isGm ? storageStatus : null);
        sendJson(ws, { type: 'state', state: snap });
      }
    }
  }

  function verifyGmKey(inputKey) {
    if (!isPublicServer) {
      // 로컬 개발 서버(ADMIN_KEY 미설정)에서는 바로 관제센터 진입 허용
      return true;
    }
    return safeEqualSecret(inputKey, adminKey);
  }

  const httpServer = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // 헬스체크 (Railway healthcheckPath)
    if (pathname === '/healthz') {
      const body = JSON.stringify({
        ok: true,
        game: GAME_META.title,
        season: state.season.number,
        day: state.season.day,
        online: clients.size,
        storage: storage.getStatus().source,
      });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }

    // 아바타 GET 서빙 (WS Base64 송출 금지 원칙)
    if (req.method === 'GET' && pathname.startsWith('/api/avatar/')) {
      const key = pathname.slice('/api/avatar/'.length).split('/')[0];
      const avatar = storage.getAvatar(key);
      if (!avatar) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      if (req.headers['if-none-match'] === avatar.etag) {
        res.writeHead(304, {
          ETag: avatar.etag,
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        res.end();
        return;
      }
      res.writeHead(200, {
        'Content-Type': avatar.mime,
        'Content-Length': avatar.buf.length,
        ETag: avatar.etag,
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.end(avatar.buf);
      return;
    }

    // 아바타 업로드 POST (192x192 JPEG 0.78 클라이언트 압축본)
    if (req.method === 'POST' && pathname === '/api/avatar') {
      try {
        const body = await readJsonBody(req, 120_000);
        const token = body.token || req.headers['x-session-token'];
        const userId = resolveSessionToken(state, token);
        if (!userId || !state.users[userId] || state.users[userId].banned) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '로그인이 필요합니다.' }));
          return;
        }
        const saved = storage.saveAvatar(userId, body.dataUrl);
        if (!saved.ok) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(saved));
          return;
        }
        const user = state.users[userId];
        user.avatarVersion = (user.avatarVersion || 0) + 1;
        storage.scheduleSave(2000);
        sendStateToUserIds([user.id]);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, avatarUrl: `/api/avatar/${user.id}?v=${user.avatarVersion}` }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err.message }));
      }
      return;
    }

    // 정적 파일 서빙 (메모리 캐시 gzip + ETag 304 + 픽셀아트 /assets/ 장기 캐시로 Egress 폭탄 차단)
    if (req.method === 'GET' || req.method === 'HEAD') {
      const target = pathname === '/' ? '/index.html' : pathname;
      const asset = staticCache.get(target);
      if (!asset) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const isPixelAsset = target.startsWith('/assets/');
      const cacheControl = asset.isVendor
        ? 'public, max-age=31536000, immutable'
        : isPixelAsset
          ? 'public, max-age=604800, stale-while-revalidate=86400'
          : 'public, max-age=60, must-revalidate';
      if (req.headers['if-none-match'] === asset.etag) {
        res.writeHead(304, { ETag: asset.etag, 'Cache-Control': cacheControl });
        res.end();
        return;
      }
      const acceptGzip = String(req.headers['accept-encoding'] || '').includes('gzip');
      const useGzip = acceptGzip && asset.gzip;
      const body = useGzip ? asset.gzip : asset.raw;
      const headers = {
        'Content-Type': asset.mime,
        'Content-Length': body.length,
        ETag: asset.etag,
        'Cache-Control': cacheControl,
      };
      if (useGzip) headers['Content-Encoding'] = 'gzip';
      res.writeHead(200, headers);
      if (req.method === 'HEAD') res.end();
      else res.end(body);
      return;
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
  });

  // 무의존성 WebSocket 서버 마운트 (maxPayload: 262144 · 기본 동접 상한 3000)
  const wss = createWebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: 262144,
    heartbeatMs: 25_000,
    timeoutMs: 75_000,
    maxConnections: Math.max(200, Number(env.MAX_WS_CONNECTIONS || 3000)),
  });

  wss.on('connection', (ws, req) => {
    if (env.MAINTENANCE_MODE === '1') {
      sendJson(ws, { type: 'error', error: '🚧 현재 대격변 패치 및 초기화 점검 중입니다. 잠시 후 다시 접속해 주세요.' });
      try { ws.close(1013, 'maintenance'); } catch {}
      return;
    }
    const clientId = crypto.randomBytes(6).toString('hex');
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || clientId).split(',')[0].trim();
    const meta = { id: clientId, userId: null, isGm: false, ip };
    clients.set(ws, meta);

    // 최초 접속 시 정적 catalog 1회 전송
    const publicBase = buildPublicSnapshotBase(state, clients.size, env);
    sendJson(ws, {
      type: 'connected',
      catalog: staticCatalog,
      state: buildPersonalSnapshot(state, publicBase, null, false, null),
    });
    broadcastPresence();

    ws.on('message', async (raw) => {
      if (!rateLimiter.allow(meta.userId || meta.id)) {
        sendJson(ws, { type: 'toast', level: 'error', text: '요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요.' });
        return;
      }
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch {
        return;
      }
      const { type, reqId, ...payload } = msg || {};
      const reply = (data) => sendJson(ws, { type: 'reply', reqId, ...data });
      try {

      // 1. 첫 패킷 auth.hello (token + adminKey 동시 검증 → 새로고침 시 로그인 모달 재표시 방지)
      if (type === 'auth.hello') {
        if (payload.token) {
          const uid = resolveSessionToken(state, payload.token);
          if (uid && state.users[uid] && !state.users[uid].banned) {
            meta.userId = uid;
          }
        }
        if (payload.adminKey && verifyGmKey(payload.adminKey)) {
          meta.isGm = true;
        }
        sendStateToOne(ws);
        reply({ ok: true, authed: Boolean(meta.userId), isGm: meta.isGm });
        return;
      }

      // 2. 회원가입 (비동기 디바운스 저장 + 본인만 스냅샷 전송 → 대규모 가입 폭주 시 서버 멈춤/Egress 폭탄 차단!)
      if (type === 'auth.register') {
        if (!loginLimiter.allow(`ip:${meta.ip}`)) {
          return reply({ ok: false, error: '요청이 너무 잦습니다. 1분 후 다시 시도해 주세요.' });
        }
        const res = registerAccount(state, payload, env);
        if (!res.ok) return reply(res);
        meta.userId = res.user.id;
        storage.scheduleSave(2000);
        sendStateToOne(ws);
        return reply({ ok: true, token: res.token, userId: res.user.id });
      }

      // 3. 로그인 (선문야사 시즌 1 실시간 API 연동 + 무가입 자동 전환 포함 · IP+아이디별 60초 30회 제한)
      if (type === 'auth.login') {
        const loginKey = `ip:${meta.ip}:${String(payload?.username || '').trim().toLowerCase().slice(0, 20)}`;
        if (!loginLimiter.allow(loginKey)) {
          return reply({ ok: false, error: '로그인 시도가 너무 잦습니다. 1분 후 다시 시도해 주세요.' });
        }
        const res = await loginAccountAsync(state, payload, env);
        if (!res.ok) return reply(res);
        meta.userId = res.user.id;
        storage.scheduleSave(2000);
        sendStateToOne(ws);
        return reply({ ok: true, token: res.token, userId: res.user.id, provisionedFromS1: Boolean(res.provisionedFromS1) });
      }

      // 3-2. 본편(시즌1/시즌2) 1클릭 SSO 점프 로그인 (?sso=...)
      if (type === 'auth.sso') {
        if (!ssoSecret) return reply({ ok: false, error: 'SSO 연동 키가 설정되지 않았습니다.' });
        const verified = verifySsoToken(payload.ssoToken, ssoSecret);
        if (!verified) return reply({ ok: false, error: '만료되었거나 유효하지 않은 연동 토큰입니다.' });
        const res = loginViaSsoPayload(state, verified);
        if (!res.ok) return reply(res);
        meta.userId = res.user.id;
        storage.scheduleSave(2000);
        sendStateToOne(ws);
        return reply({ ok: true, token: res.token, userId: res.user.id });
      }

      // 4. 로그아웃
      if (type === 'auth.logout') {
        if (payload.token && state.sessions?.[payload.token]) {
          delete state.sessions[payload.token];
          storage.scheduleSave();
        }
        meta.userId = null;
        sendStateToOne(ws);
        return reply({ ok: true });
      }

      // 5. 운영자 비밀 인증 (일반 로그인과 완전 분리)
      if (type === 'gm.auth') {
        if (!verifyGmKey(payload.adminKey)) {
          return reply({ ok: false, error: '운영자 인증 키가 올바르지 않습니다.' });
        }
        meta.isGm = true;
        sendStateToOne(ws);
        return reply({ ok: true, isGm: true });
      }

      if (type === 'gm.logout') {
        meta.isGm = false;
        sendStateToOne(ws);
        return reply({ ok: true, isGm: false });
      }

      // 6. 온디맨드 공유 카드 데이터 (호외 / 유치장 머그샷 / 백약의원 입원 / 비무 승전보)
      if (type === 'card.get') {
        const user = meta.userId ? state.users[meta.userId] : null;
        const card = buildShareCardData(state, user, payload);
        return reply({ ok: true, card });
      }

      // 7. 유저 건의·버그·신고함 접수 (미로그인도 문의 가능)
      if (type === 'ticket.submit') {
        const user = meta.userId ? state.users[meta.userId] : null;
        const res = submitTicket(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave(2000);
        notifyGmsOnly(); // 접속 중인 GM에게만 미처리 뱃지 즉시 푸시 (일반 유저 트래픽 0)
        return reply(res);
      }

      // 8. GM 통합 관제 액션
      if (type === 'gm.action') {
        if (!meta.isGm) return reply({ ok: false, error: '운영자 권한이 필요합니다.' });
        if (payload.action === 'sync_s1_backup') {
          const targetUrl = payload.params?.s1AuthUrl || resolveS1AuthUrl(state, env);
          const s1Key = payload.params?.s1AdminKey || env.S1_ADMIN_KEY || '';
          const fetched = await fetchSeason1BackupUsers(targetUrl, s1Key);
          if (!fetched.ok) return reply({ ok: false, error: fetched.error });
          const res = importLegacyDirectory(state, fetched.rows);
          if (payload.params?.s1AuthUrl) {
            handleGmAction(state, storage, { action: 'set_s1_url', params: { s1AuthUrl: payload.params.s1AuthUrl } }, env);
          }
          storage.saveNow(state);
          broadcastState();
          return reply({
            ok: true,
            imported: res.imported,
            total: res.total,
            message: `⚡ 선문야사 시즌 1 전체 계정 ${res.imported}명 동기화 완료! (누적 ${res.total}명 — 시즌 1 점검 중에도 전원 무가입 즉시 로그인 가능!)`,
          });
        }
        if (payload.action === 'test_s1_url') {
          const targetUrl = payload.params?.s1AuthUrl || resolveS1AuthUrl(state, env);
          const probe = await testSeason1Connection(targetUrl);
          return reply(
            probe.ok
              ? { ok: true, message: `시즌 1 서버 연결 성공! (HTTP ${probe.status}, ${probe.latencyMs}ms, DB ${probe.db ? '정상' : '점검'})`, probe }
              : { ok: false, error: probe.error || '시즌 1 서버 연결 실패', probe }
          );
        }
        const res = handleGmAction(state, storage, payload, env);
        if (!res.ok) return reply(res);
        if (res.saveNow) storage.saveNow(state);
        if (payload.action === 'set_s1_url' && res.s1AuthUrl) {
          const probe = await testSeason1Connection(res.s1AuthUrl);
          res.message = probe.ok
            ? `시즌 1 연동 저장 & 연결 확인 완료! (${probe.latencyMs}ms)`
            : `주소는 저장되었으나 현재 응답 확인 실패 (${probe.error})`;
          res.probe = probe;
        }
        if (payload.action === 'dashboard') {
          return reply(res);
        }
        if (res.dmTargetId) {
          sendStateToUserIds([res.dmTargetId]);
        } else {
          broadcastState();
        }
        return reply(res);
      }

      // --- 이하 모든 게임 액션은 로그인 유저 필수 (미가입 게스트 원천 차단!) ---
      const user = meta.userId ? state.users[meta.userId] : null;
      if (!user || user.banned) {
        return reply({ ok: false, error: '로그인한 구성원만 이용할 수 있습니다.' });
      }

      if (type === 'profile.update') {
        if (payload.displayName) {
          const dn = String(payload.displayName).trim().slice(0, 18);
          if (dn.length >= 2) user.displayName = dn;
        }
        if (typeof payload.bio === 'string') {
          user.bio = payload.bio.trim().slice(0, 90);
        }
        // 선문 변경: 새 시즌 시작 직후(needsSectChoice) 또는 1일차에만 자유 선택/전향 허용
        if (payload.sectId && SECT_MAP[payload.sectId]) {
          if (user.season.needsSectChoice || state.season.day === 1) {
            user.season.sectId = payload.sectId;
            user.lastSectId = payload.sectId;
            user.season.needsSectChoice = false;
          } else if (payload.sectId !== user.season.sectId) {
            return reply({ ok: false, error: '선문 전향은 새 시즌 개막(1일차) 시에만 가능합니다.' });
          }
        }
        if (payload.confirmSeasonSect) {
          user.season.needsSectChoice = false;
        }
        // 시즌 1 동문 도호·선문 연동 (영구 유지)
        if (typeof payload.legacyS1Name === 'string') {
          const s1 = payload.legacyS1Name.trim().slice(0, 18);
          user.legacy.s1Name = s1;
          user.legacy.s1SectId = SECT_MAP[payload.legacyS1SectId] ? payload.legacyS1SectId : user.legacy.s1SectId;
          if (s1 && !user.legacy.verifiedAt) {
            user.legacy.verifiedAt = Date.now();
            if (!user.career.medals.some((m) => m.label === '선문야사 시즌1 동문')) {
              user.career.medals.unshift({ season: 0, label: '선문야사 시즌1 동문', icon: '🏮' });
            }
          }
        }
        storage.scheduleSave();
        broadcastState();
        return reply({ ok: true, message: '구성원 명부를 갱신했습니다.' });
      }

      if (type === 'market.trade') {
        const wasDetained = (user.season.detainedUntil || 0) > Date.now();
        const res = performMarketTrade(state, user, payload);
        if (!res.ok) return reply(res);
        const nowDetained = (user.season.detainedUntil || 0) > Date.now();
        storage.scheduleSave();
        // 불시검문 수감 또는 소금 사기 적발(호외 보도) 시에만 전체 브로드캐스트, 일반 거래는 본인+경량 시세 틱만 전송
        if (res.caught || (!wasDetained && nowDetained)) {
          broadcastState();
        } else {
          sendStateToOne(ws);
          broadcastMarketTick();
        }
        return reply(res);
      }

      if (type === 'guild.action') {
        const res = performGuildAction(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        sendStateToOne(ws);
        return reply(res);
      }

      if (type === 'item.use') {
        const res = useGearItem(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        sendStateToOne(ws);
        return reply(res);
      }

      if (type === 'district.action') {
        const res = performDistrictAction(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        broadcastState();
        return reply(res);
      }

      if (type === 'travel.start') {
        const res = startTravel(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        if (res.died || res.ambush?.triggered) broadcastState();
        else sendStateToOne(ws);
        return reply(res);
      }

      if (type === 'travel.sync') {
        sendStateToOne(ws);
        return reply({ ok: true });
      }

      if (type === 'bail.pay') {
        const res = payBail(state, user);
        if (!res.ok) return reply(res);
        storage.scheduleSave(2000);
        broadcastState();
        return reply(res);
      }

      if (type === 'bail.rescue') {
        const res = rescueDetainee(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave(2000);
        broadcastState();
        return reply(res);
      }

      if (type === 'market.tick_now') {
        if (!meta.isGm) return reply({ ok: false, error: '운영자만 수동 시세 틱을 돌릴 수 있습니다.' });
        tickMarketPrices(state);
        storage.scheduleSave();
        broadcastMarketTick();
        return reply({ ok: true, message: '시세 1틱을 즉시 갱신했습니다.' });
      }

      if (
        type === 'spy.enlist' ||
        type === 'spy.sabotage' ||
        type === 'spy.accuse' ||
        type === 'boss.claim' ||
        type === 'boss.rally' ||
        type === 'boss.coup' ||
        type === 'bounty.post' ||
        type === 'bounty.hunt' ||
        type === 'oath.propose' ||
        type === 'oath.accept' ||
        type === 'oath.betray' ||
        type === 'auction.bid' ||
        type === 'phone.rumor' ||
        type === 'pawn.pledge' ||
        type === 'pawn.redeem' ||
        type === 'rob.player' ||
        type === 'duel.loadout' ||
        type === 'clinic.heal' ||
        type === 'turf.declare' ||
        type === 'purge.start' ||
        type === 'purge.vote' ||
        type === 'extort.send' ||
        type === 'extort.respond' ||
        type === 'racket.collect' ||
        type === 'jail.breakout' ||
        type === 'jail.ambush' ||
        type === 'jail.visit' ||
        type === 'contract.execute' ||
        type === 'market.manipulate' ||
        type === 'roulette.start' ||
        type === 'roulette.pull' ||
        type === 'npc.duel' ||
        type === 'npc.assassinate' ||
        type === 'npc.interrogate' ||
        type === 'npc.recruit_spy' ||
        type === 'npc.reincarnate' ||
        type === 'npc.clinic_rest' ||
        type === 'customs.next' ||
        type === 'customs.judge' ||
        type === 'radio.tune' ||
        type === 'bar.serve' ||
        type === 'breach.start' ||
        type === 'breach.pick' ||
        type === 'fixer.run' ||
        type === 'front.buy' ||
        type === 'front.launder' ||
        type === 'dilemma.play' ||
        type === 'short.open' ||
        type === 'short.close' ||
        type === 'corp.trade'
      ) {
        const res = handleNoirOp(state, user, type, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        const isSoloOnly =
          type === 'spy.enlist' ||
          type === 'pawn.pledge' ||
          type === 'pawn.redeem' ||
          type === 'duel.loadout' ||
          type === 'npc.clinic_rest' ||
          type === 'npc.recruit_spy' ||
          (type === 'npc.interrogate' && !res.wasSpy) ||
          (type === 'breach.pick' && !res.solved) ||
          type === 'customs.next' ||
          type === 'customs.judge' ||
          type === 'radio.tune' ||
          type === 'breach.start' ||
          type === 'front.buy' ||
          type === 'front.launder' ||
          type === 'dilemma.play' ||
          type === 'short.open' ||
          type === 'short.close';
        if (isSoloOnly) {
          sendStateToOne(ws);
        } else {
          broadcastState();
          if (type === 'market.manipulate') broadcastMarketTick();
        }
        return reply(res);
      }

      if (type === 'dm.markRead') {
        user.season.lastDmReadAt = Date.now();
        storage.scheduleSave();
        sendStateToOne(ws);
        return reply({ ok: true });
      }

      if (type === 'intel.publish') {
        const res = publishIntelArticle(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        broadcastState();
        return reply(res);
      }

      if (type === 'order.create') {
        const res = createMarketOrder(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        broadcastState();
        return reply(res);
      }

      if (type === 'order.fulfill') {
        const res = fulfillMarketOrder(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        broadcastState();
        return reply(res);
      }

      if (type === 'order.cancel') {
        const res = cancelMarketOrder(state, user, payload);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        broadcastState();
        return reply(res);
      }

      if (type === 'mission.claim') {
        const res = claimDailyMission(state, user, payload.kind);
        if (!res.ok) return reply(res);
        storage.scheduleSave();
        sendStateToOne(ws);
        return reply(res);
      }

      if (type === 'chat.send') {
        const rawText = String(payload.text || '').trim().slice(0, 240);
        if (!rawText) return reply({ ok: false, error: '메시지를 입력해 주세요.' });
        const sect = SECT_MAP[user.season.sectId];
        const reqCh = String(payload.channel || 'all');
        let channel = 'all';
        if (reqCh === 'side' && sect) channel = sect.side;
        else if (reqCh === 'rp_all' || reqCh === 'rp') channel = 'rp_all';
        else if (reqCh === 'rp_side' && sect) channel = `rp_side:${sect.side}`;
        else if (reqCh === 'rp_sect' && sect) channel = `rp_sect:${sect.id}`;
        else if (reqCh === 'rp_dist') channel = `rp_dist:${user.season.currentDistrictId || 'hwahu_bakery'}`;

        // RP 극장 & 무전실 서버 권위 /주사위 판정 (/주사위 [최대치] [사유])
        let text = rawText;
        let isDice = false;
        const diceMatch = /^\/(?:주사위|dice)(?:\s+(\d{1,4}))?(?:\s+(.+))?$/i.exec(rawText);
        if (diceMatch) {
          const sides = Math.max(2, Math.min(1000, Number(diceMatch[1] || 100)));
          const reason = String(diceMatch[2] || '').trim().slice(0, 40);
          const rolled = crypto.randomInt(1, sides + 1);
          const crit =
            sides >= 20 && rolled >= Math.ceil(sides * 0.95)
              ? ' ✨ 대성공!'
              : sides >= 20 && rolled <= Math.max(1, Math.floor(sides * 0.05))
                ? ' 💥 대실패!'
                : '';
          text = `🎲 [${reason ? `${reason} · ` : ''}1d${sides} 판정] ${rolled} / ${sides}${crit}`;
          isDice = true;
        }

        const chatEntry = {
          id: `chat_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
          channel,
          userId: user.id,
          name: user.displayName,
          sectId: user.season.sectId,
          districtId: user.season.currentDistrictId || 'hwahu_bakery',
          text,
          isDice,
          createdAt: Date.now(),
          reports: [],
          hidden: false,
        };
        state.chat.push(chatEntry);
        pruneChatHistory(state);
        const missionNewlyDone = markDailyMission(state, user, 'chat');
        storage.scheduleSave();
        broadcastChatAppend(chatEntry);
        if (missionNewlyDone) sendStateToOne(ws);
        return reply({ ok: true, channel, isDice });
      }

      if (type === 'chat.edit') {
        const msgObj = state.chat.find((c) => c.id === payload.chatId);
        if (!msgObj) return reply({ ok: false, error: '메시지를 찾을 수 없습니다.' });
        if (msgObj.userId !== user.id && !meta.isGm) {
          return reply({ ok: false, error: '본인이 작성한 메시지만 수정할 수 있습니다.' });
        }
        if (msgObj.isDice) return reply({ ok: false, error: '주사위 판정 결과는 수정할 수 없습니다.' });
        const nextText = String(payload.text || '').trim().slice(0, 240);
        if (!nextText) return reply({ ok: false, error: '수정할 내용을 입력해 주세요.' });
        msgObj.text = nextText;
        msgObj.editedAt = Date.now();
        storage.scheduleSave(800);
        broadcastChatPatch('chat_update', { chatId: msgObj.id, text: msgObj.text, editedAt: msgObj.editedAt });
        return reply({ ok: true, message: '메시지를 수정했습니다.' });
      }

      if (type === 'chat.delete') {
        const idx = state.chat.findIndex((c) => c.id === payload.chatId);
        if (idx === -1) return reply({ ok: false, error: '이미 삭제되었거나 찾을 수 없는 메시지입니다.' });
        const msgObj = state.chat[idx];
        if (msgObj.userId !== user.id && !meta.isGm) {
          return reply({ ok: false, error: '본인이 작성한 메시지만 삭제할 수 있습니다.' });
        }
        state.chat.splice(idx, 1);
        storage.scheduleSave(500);
        broadcastChatPatch('chat_delete', { chatId: msgObj.id });
        return reply({ ok: true, message: '메시지를 즉시 삭제했습니다.' });
      }

      if (type === 'chat.report') {
        const msgObj = state.chat.find((c) => c.id === payload.chatId);
        if (!msgObj) return reply({ ok: false, error: '메시지를 찾을 수 없습니다.' });
        if (!Array.isArray(msgObj.reports)) msgObj.reports = [];
        if (!msgObj.reports.includes(user.id)) {
          msgObj.reports.push(user.id);
          if (msgObj.reports.length >= 3) msgObj.hidden = true;
        }
        storage.scheduleSave();
        broadcastState();
        return reply({ ok: true, message: '신고가 접수되었습니다. 3인 이상 누적 시 자동 가림 처리됩니다.' });
      }

      if (type === 'user.block') {
        const targetId = String(payload.targetUserId || '');
        if (!targetId || targetId === user.id || !state.users[targetId]) {
          return reply({ ok: false, error: '차단할 대상을 찾을 수 없습니다.' });
        }
        const idx = user.blockedIds.indexOf(targetId);
        if (idx >= 0) user.blockedIds.splice(idx, 1);
        else user.blockedIds.push(targetId);
        storage.scheduleSave();
        sendStateToOne(ws);
        return reply({ ok: true, message: idx >= 0 ? '차단을 해제했습니다.' : '해당 유저를 차단했습니다.' });
      }

      if (type === 'dm.send') {
        // 1:1 밀담 — 당사자에게만 타깃 전송 (전체 브로드캐스트 금지!)
        const targetName = String(payload.toUsername || '').trim().toLowerCase();
        const targetId = payload.toUserId || state.usernames[targetName];
        const target = targetId ? state.users[targetId] : null;
        if (!target || target.id === user.id) {
          return reply({ ok: false, error: '밀담을 보낼 상대를 찾을 수 없습니다.' });
        }
        if ((target.blockedIds || []).includes(user.id)) {
          return reply({ ok: false, error: '상대방에게 밀담을 보낼 수 없습니다.' });
        }
        const text = String(payload.text || '').trim().slice(0, 320);
        if (!text) return reply({ ok: false, error: '밀담 내용을 입력해 주세요.' });

        const dmPayload = {
          fromId: user.id,
          fromName: user.displayName,
          fromSect: user.season.sectId,
          toName: target.displayName,
          text,
        };
        pushDm(state, target.id, dmPayload);
        pushDm(state, user.id, dmPayload);
        storage.scheduleSave();
        sendStateToUserIds([user.id, target.id]);
        return reply({ ok: true, message: `${target.displayName}님께 1:1 밀담을 보냈습니다.` });
      }

      reply({ ok: false, error: '지원하지 않는 요청입니다.' });
      } catch (err) {
        console.error('[ws] message handler error:', err);
        reply({ ok: false, error: '요청 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.' });
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      rateLimiter.clear(meta.id);
      if (meta.userId) {
        let stillConnected = false;
        for (const m of clients.values()) {
          if (m.userId === meta.userId) { stillConnected = true; break; }
        }
        if (!stillConnected) rateLimiter.clear(meta.userId);
      }
      broadcastPresence();
    });
  });

  // 장기 운영 자동 라운드 스케줄러: 기본값 매일 한국시간(KST) 00:00 자정 고정 정산 (재배포해도 안 밀림!)
  // - AUTO_ROUND_MINUTES=0: 자동 정산 비활성
  // - 1~1439: 이벤트/테스트용 커스텀 분 단위 정산
  // - 미설정 또는 1440 이상: 매일 00:00 KST 자정 정산 (30초 간격 체크)
  const rawAutoMin = env.AUTO_ROUND_MINUTES;
  const autoMin = rawAutoMin === undefined || rawAutoMin === '' ? 1440 : Number(rawAutoMin);
  let autoTimer = null;
  if (Number.isFinite(autoMin) && autoMin >= 1 && autoMin < 1440) {
    autoTimer = setInterval(() => {
      advanceRound(state, '자동 스케줄 일차 정산');
      storage.saveNow(state);
      broadcastState();
    }, autoMin * 60 * 1000);
    autoTimer.unref?.();
  } else if (Number.isFinite(autoMin) && autoMin >= 1440 && env.KST_MIDNIGHT_ROLLOVER !== '0') {
    const runMidnightCheck = () => {
      const res = checkKstMidnightRollover(state, Date.now());
      if (res.rolled) {
        storage.saveNow(state);
        broadcastState();
      }
    };
    runMidnightCheck();
    autoTimer = setInterval(runMidnightCheck, 30 * 1000);
    autoTimer.unref?.();
  }

  async function listen(port = Number(env.PORT || 3000), rawHost = env.HOST || '0.0.0.0') {
    const primaryHost = normalizeHost(rawHost);
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        // Railway HOST 바인딩 크래시 방어: [::]/ENOTFOUND/EADDRNOTAVAIL 시 0.0.0.0 자동 폴백
        if ((err.code === 'ENOTFOUND' || err.code === 'EADDRNOTAVAIL' || err.code === 'EINVAL') && primaryHost !== '0.0.0.0') {
          console.warn(`[server] HOST(${primaryHost}) 바인딩 실패(${err.code}) -> 0.0.0.0 폴백`);
          httpServer.removeListener('error', onError);
          httpServer.once('error', reject);
          httpServer.listen(port, '0.0.0.0', () => resolve(httpServer.address()));
          return;
        }
        reject(err);
      };
      httpServer.once('error', onError);
      httpServer.listen(port, primaryHost, () => {
        httpServer.removeListener('error', onError);
        resolve(httpServer.address());
      });
    });
  }

  // 자동 시세 출렁임 틱 + 만료된 심야 항쟁/숙청 재판 자동 정산 (접속자 0명 시 완전 절전!)
  const marketTickSec = Number(env.MARKET_TICK_SECONDS ?? 45);
  let marketTimer = null;
  if (Number.isFinite(marketTickSec) && marketTickSec >= 5) {
    marketTimer = setInterval(() => {
      if (clients.size === 0) return; // 접속자 0명일 때는 CPU/디스크 완전 절전!
      tickMarketPrices(state);
      const noirSettled = tickExpiredNoirEvents(state);
      storage.scheduleSave(5000);
      if (noirSettled) broadcastState();
      else broadcastMarketTick();
    }, marketTickSec * 1000);
    marketTimer.unref?.();
  }

  function close() {
    if (autoTimer) clearInterval(autoTimer);
    if (marketTimer) clearInterval(marketTimer);
    if (presenceTimer) clearTimeout(presenceTimer);
    if (broadcastTimer) clearTimeout(broadcastTimer);
    storage.saveNow(state);
    wss.close();
    return new Promise((resolve) => httpServer.close(() => resolve()));
  }

  return { httpServer, wss, state, storage, listen, close };
}

// 직접 실행 시 서버 기동 + SIGTERM/SIGINT 안전 종료
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const srv = createNoirServer();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';

  srv
    .listen(port, host)
    .then((addr) => {
      console.log(`[선문야사: 흑야 IF] 서버 가동 -> http://${addr.address}:${addr.port} (저장소: ${srv.storage.info.source})`);
    })
    .catch((err) => {
      console.error('[server] 기동 실패:', err);
      process.exit(1);
    });

  const gracefulShutdown = (sig) => {
    console.log(`[server] ${sig} 수신 — 상태 즉시 저장 후 종료합니다.`);
    srv.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}
