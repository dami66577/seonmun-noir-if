/**
 * 계정 인증 · 초대 코드(코드배포제) · 운영자 키 검증 모듈
 * - Node.js 내장 node:crypto (scrypt + timingSafeEqual) 사용, 외부 의존성 0개.
 */
import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30일
const MAX_TOKENS_PER_USER = 5;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const trimmed = storedHash.trim();
  if (!trimmed) return false;
  try {
    // 1. 선문야사 v1/v2 포맷: scrypt:<salt>:<hex>
    if (trimmed.startsWith('scrypt:')) {
      const parts = trimmed.split(':');
      if (parts.length !== 3) return false;
      const [, salt, hex] = parts;
      if (!salt || !hex) return false;
      const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
      const expected = Buffer.from(hex, 'hex');
      if (derived.length !== expected.length) return false;
      return crypto.timingSafeEqual(derived, expected);
    }
    // 2. 선문야사 v1 구버전 포맷: sha256:<hex>
    if (trimmed.startsWith('sha256:')) {
      const hex = trimmed.slice(7).trim();
      if (!/^[0-9a-f]{64}$/i.test(hex)) return false;
      const derived = crypto.createHash('sha256').update(String(password)).digest();
      const expected = Buffer.from(hex, 'hex');
      return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    }
    // 3. 기본 포맷: <salt>:<hex>
    if (!trimmed.includes(':')) return false;
    const [salt, expectedHex] = trimmed.split(':');
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** 본편(시즌1/시즌2) -> 흑야 IF 1클릭 자동 입장용 HMAC-SHA256 SSO 토큰 생성/검증 */
export function signSsoToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', String(secret)).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySsoToken(token, secret) {
  if (!token || !secret || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', String(secret)).update(data).digest('base64url');
  if (!safeEqualSecret(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > Number(parsed.exp)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function safeEqualSecret(input, expected) {
  if (!input || !expected) return false;
  const a = Buffer.from(String(input), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

let lastSessionSweepAt = 0;
const SESSION_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

export function issueSessionToken(state, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  if (!state.sessions) state.sessions = {};
  state.sessions[token] = { userId, createdAt: now, lastSeenAt: now };

  // 1인당 세션 상한 O(1) 정리 (10만 세션 전체 순회 방지!)
  const user = state.users?.[userId];
  if (user) {
    if (!Array.isArray(user._sessionTokens)) user._sessionTokens = [];
    user._sessionTokens = user._sessionTokens.filter((tk) => state.sessions[tk]);
    user._sessionTokens.push(token);
    while (user._sessionTokens.length > MAX_TOKENS_PER_USER) {
      const oldest = user._sessionTokens.shift();
      if (oldest) delete state.sessions[oldest];
    }
  }

  // 전체 만료 세션 청소는 최대 5분에 1회만 수행
  if (now - lastSessionSweepAt >= SESSION_SWEEP_INTERVAL_MS) {
    lastSessionSweepAt = now;
    for (const [tk, meta] of Object.entries(state.sessions)) {
      if (!meta || now - (meta.lastSeenAt || meta.createdAt || 0) > TOKEN_TTL_MS) {
        delete state.sessions[tk];
      }
    }
  }
  return token;
}

export function resolveSessionToken(state, token) {
  if (!token || typeof token !== 'string' || !state.sessions) return null;
  const meta = state.sessions[token];
  if (!meta) return null;
  if (Date.now() - (meta.lastSeenAt || meta.createdAt || 0) > TOKEN_TTL_MS) {
    delete state.sessions[token];
    return null;
  }
  meta.lastSeenAt = Date.now();
  return meta.userId;
}

export function revokeUserSessions(state, userId) {
  if (!state.sessions) return;
  const user = state.users?.[userId];
  if (Array.isArray(user?._sessionTokens) && user._sessionTokens.length) {
    for (const tk of user._sessionTokens) delete state.sessions[tk];
    user._sessionTokens = [];
    return;
  }
  for (const [tk, meta] of Object.entries(state.sessions)) {
    if (meta?.userId === userId) delete state.sessions[tk];
  }
}

export function generateInviteCode(prefix = 'NOIR') {
  const cleanPrefix = String(prefix || 'NOIR').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'NOIR';
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${cleanPrefix}-${rand.slice(0, 4)}-${rand.slice(4, 8)}`;
}

export function normalizeInviteCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

export function isInviteRequired(state, env = process.env) {
  if (typeof state.config?.inviteOnly === 'boolean') return state.config.inviteOnly;
  if (env.INVITE_ONLY === '0' || env.INVITE_ONLY === 'false') return false;
  if (env.INVITE_ONLY === '1' || env.INVITE_ONLY === 'true') return true;
  // 플레이북 표준: 공개 서버(ADMIN_KEY 설정 시) 기본 코드배포제 ON
  return Boolean(env.ADMIN_KEY && String(env.ADMIN_KEY).trim().length > 0);
}

export function validateAndConsumeInvite(state, rawCode, username) {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { ok: false, error: '초대 코드를 입력해 주세요.' };
  const entry = state.invites?.[code];
  if (!entry || entry.revoked) {
    return { ok: false, error: '유효하지 않거나 폐기된 초대 코드입니다.' };
  }
  const used = Number(entry.usedCount || 0);
  const maxUses = Math.max(1, Math.min(10000, Number(entry.maxUses || 1)));
  if (used >= maxUses) {
    return { ok: false, error: '사용 가능 인원이 모두 소진된 초대 코드입니다.' };
  }
  entry.usedCount = used + 1;
  if (!Array.isArray(entry.usedBy)) entry.usedBy = [];
  if (entry.usedBy.length < 50) entry.usedBy.push(username);
  entry.lastUsedAt = Date.now();
  return { ok: true, code, entry };
}

export function createRateLimiter({ windowMs = 10_000, maxEvents = 40 } = {}) {
  const buckets = new Map();
  let lastPruneAt = 0;
  function pruneExpired(now) {
    lastPruneAt = now;
    for (const [k, list] of buckets.entries()) {
      while (list.length && now - list[0] > windowMs) list.shift();
      if (!list.length) buckets.delete(k);
    }
  }
  return {
    allow(key) {
      const now = Date.now();
      if (buckets.size > 1500 && now - lastPruneAt >= windowMs) pruneExpired(now);
      let list = buckets.get(key);
      if (!list) {
        if (buckets.size >= 20_000) {
          const oldestKey = buckets.keys().next().value;
          if (oldestKey !== undefined) buckets.delete(oldestKey);
        }
        list = [];
        buckets.set(key, list);
      }
      while (list.length && now - list[0] > windowMs) list.shift();
      if (list.length >= maxEvents) return false;
      list.push(now);
      return true;
    },
    clear(key) {
      buckets.delete(key);
    },
  };
}
