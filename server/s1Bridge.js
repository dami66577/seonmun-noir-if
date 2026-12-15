/**
 * 선문야사 시즌 1(dami66577/seonmun-yasa) 실시간 계정 연동 브리지
 * - 외부 npm 의존성 0개 (Node.js 22 내장 fetch + AbortSignal.timeout 사용)
 * - 흐름: POST /api/login -> GET /api/save/main(도호·선문 동기화) -> POST /api/logout(임시 세션 즉시 정리)
 */
import { SECTS, SECT_MAP } from './catalog.js';

const SECT_NAME_TO_ID = Object.fromEntries(
  SECTS.flatMap((s) => [
    [s.id, s.id],
    [s.name, s.id],
    [s.noirName, s.id],
  ])
);

export function normalizeS1Url(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveS1AuthUrl(state, env = process.env) {
  return normalizeS1Url(state?.config?.s1AuthUrl || env?.S1_AUTH_URL || '');
}

export function isS1OnlyMode(state, env = process.env) {
  if (typeof state?.config?.s1Only === 'boolean') return state.config.s1Only;
  if (env?.S1_ONLY === '0' || env?.S1_ONLY === 'false') return false;
  if (env?.S1_ONLY === '1' || env?.S1_ONLY === 'true') return true;
  // 선문야사 시즌 1 동문 전용 기본 활성화 (GM 관제센터에서 언제든 토글 가능)
  return true;
}

export function mapSeason1Sect(rawSect) {
  if (!rawSect) return 'hwayang';
  const key = String(rawSect).trim();
  if (SECT_MAP[key]) return key;
  if (SECT_NAME_TO_ID[key]) return SECT_NAME_TO_ID[key];
  const lower = key.toLowerCase();
  if (SECT_MAP[lower]) return lower;
  return 'hwayang';
}

async function safeReadJson(res) {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

/**
 * 시즌 1 서버에 실시간 본인 인증 후 세이브의 도호·선문을 동기화한다.
 */
export async function authenticateWithSeason1(baseUrl, rawUsername, password) {
  const url = normalizeS1Url(baseUrl);
  if (!url) {
    return { ok: false, unreachable: true, error: '시즌 1 서버 주소(S1_AUTH_URL)가 설정되지 않았습니다.' };
  }

  const username = String(rawUsername || '').trim();
  const pw = String(password || '');
  if (!username || !pw) {
    return { ok: false, invalidCredentials: true, error: '선문야사 시즌 1 아이디와 비밀번호를 입력해 주세요.' };
  }

  let loginRes;
  try {
    loginRes = await fetch(`${url}/api/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ username, password: pw }),
      signal: AbortSignal.timeout(7000),
    });
  } catch (err) {
    return {
      ok: false,
      unreachable: true,
      error: '선문야사 시즌 1 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
      detail: err?.message || 'network_error',
    };
  }

  const loginData = await safeReadJson(loginRes);

  if (loginRes.status === 401 || loginRes.status === 403) {
    return {
      ok: false,
      invalidCredentials: true,
      error: loginData.error || '선문야사 시즌 1 아이디 또는 비밀번호가 일치하지 않습니다.',
    };
  }
  if (loginRes.status === 202 || loginRes.status === 429 || loginRes.status === 503) {
    return {
      ok: false,
      unreachable: true,
      error: loginData.error || '선문야사 시즌 1 서버가 현재 혼잡하거나 점검 중입니다. 잠시 후 다시 시도해 주세요.',
    };
  }
  if (!loginRes.ok || !loginData.token) {
    return {
      ok: false,
      unreachable: true,
      error: loginData.error || `선문야사 시즌 1 인증 응답 오류 (HTTP ${loginRes.status})`,
    };
  }

  const s1Token = String(loginData.token);
  const canonicalUsername = String(loginData.username || username).trim();
  let displayName = canonicalUsername;
  let sectId = 'hwayang';
  let hasSave = false;
  let realm = 0;

  // 세이브에서 시즌 1 도호·선문 동기화 (실패해도 로그인 자체는 허용)
  try {
    const saveRes = await fetch(`${url}/api/save/main`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${s1Token}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (saveRes.ok) {
      const saveData = await safeReadJson(saveRes);
      const st = saveData?.state && typeof saveData.state === 'object' ? saveData.state : null;
      if (st) {
        hasSave = true;
        const rawName = String(st.name || st.daoName || st.dao_name || '').trim();
        if (rawName.length >= 2) displayName = rawName.slice(0, 18);
        if (st.sect) sectId = mapSeason1Sect(st.sect);
        if (Number.isFinite(Number(st.realm))) realm = Number(st.realm);
      }
    }
  } catch {
    // 세이브 조회가 일시 실패해도 시즌 1 본인 인증은 통과했으므로 기본값으로 입장
  } finally {
    // 시즌 1 서버에 임시 세션이 남지 않도록 즉시 로그아웃 정리 (비차단)
    fetch(`${url}/api/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s1Token}` },
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  }

  return {
    ok: true,
    username: canonicalUsername,
    displayName,
    sectId,
    hasSave,
    realm,
  };
}

/** 시즌 1 seonmun-backup JSON({ users, saves })에서 무가입 로그인용 최소 명부만 추출 */
export function extractUsersFromS1Backup(backupObj) {
  if (!backupObj || !Array.isArray(backupObj.users)) return [];
  const saveByUser = new Map();
  for (const s of backupObj.saves || []) {
    const uid = String(s.user_id ?? s.userId ?? '');
    if (!uid) continue;
    const prev = saveByUser.get(uid);
    // main 슬롯 최우선
    if (!prev || (s.slot === 'main' && prev.slot !== 'main')) {
      saveByUser.set(uid, s);
    }
  }
  const rows = [];
  for (const u of backupObj.users) {
    const username = String(u.username || '').trim();
    const passwordHash = String(u.pass_hash || u.passwordHash || u.password_hash || '').trim();
    if (!username || !passwordHash) continue;
    const sv = saveByUser.get(String(u.id ?? ''));
    let st = sv?.state;
    if (typeof st === 'string') {
      try { st = JSON.parse(st); } catch { st = null; }
    }
    const rawName = String(st?.name || st?.daoName || st?.dao_name || username).trim();
    const sectId = mapSeason1Sect(st?.sect);
    rows.push({
      username,
      displayName: rawName.length >= 2 ? rawName.slice(0, 18) : username,
      passwordHash,
      sectId,
    });
  }
  return rows;
}

/**
 * 시즌 1 서버가 점검 중이어도 열려 있는 /api/admin/backup 에서
 * 전체 유저(아이디·비번해시·도호·선문)를 1클릭 동기화한다.
 */
export async function fetchSeason1BackupUsers(baseUrl, s1AdminKey) {
  const url = normalizeS1Url(baseUrl);
  if (!url) return { ok: false, error: '시즌 1 서버 주소(S1_AUTH_URL)를 먼저 입력해 주세요.' };
  const key = String(s1AdminKey || '').trim();
  if (!key) return { ok: false, error: '시즌 1 서버의 관리자 키(ADMIN_KEY)를 입력해 주세요.' };

  let res;
  try {
    res = await fetch(`${url}/api/admin/backup`, {
      method: 'GET',
      headers: {
        'x-admin-key': key,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    return { ok: false, error: `시즌 1 서버 백업 요청 실패: ${err?.message || 'timeout'}` };
  }

  const data = await safeReadJson(res);
  if (!res.ok) {
    return { ok: false, error: data.error || `시즌 1 관리자 인증 실패 (HTTP ${res.status})` };
  }
  const rows = extractUsersFromS1Backup(data);
  if (!rows.length) {
    return { ok: false, error: '시즌 1 백업 응답에서 유저 계정을 찾지 못했습니다.' };
  }
  return { ok: true, rows };
}

/** GM 관제센터용 시즌 1 서버 연결 상태 점검 */
export async function testSeason1Connection(baseUrl) {
  const url = normalizeS1Url(baseUrl);
  if (!url) return { ok: false, error: '올바른 http:// 또는 https:// 주소를 입력해 주세요.' };
  const started = Date.now();
  try {
    const res = await fetch(`${url}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    const latencyMs = Date.now() - started;
    const data = await safeReadJson(res);
    if (!res.ok) {
      return { ok: false, status: res.status, latencyMs, error: `응답 오류 (HTTP ${res.status})` };
    }
    return {
      ok: true,
      status: res.status,
      latencyMs,
      db: data.db !== false,
      ready: data.ready !== false,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: `연결 실패: ${err?.message || 'timeout'}`,
    };
  }
}
