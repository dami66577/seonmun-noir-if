/**
 * 영속 저장소 & 아바타 캐시 모듈
 * - DATA_DIR -> RAILWAY_VOLUME_MOUNT_PATH -> .data 자동 감지
 * - 3초 디바운스 배치 저장 + 중요 이벤트 즉시 원자적 저장(tmp -> rename)
 * - 아바타는 Base64로 WS 송출하지 않고 디스크/메모리에서 HTTP ETag 서빙
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_AVATAR_BYTES = 70_000; // 192x192 JPEG 0.78 기준 넉넉한 상한

export function resolveDataDir(rootDir, env = process.env) {
  if (env.DATA_DIR && String(env.DATA_DIR).trim()) {
    return { dir: path.resolve(env.DATA_DIR), source: 'DATA_DIR', persistent: true };
  }
  if (env.RAILWAY_VOLUME_MOUNT_PATH && String(env.RAILWAY_VOLUME_MOUNT_PATH).trim()) {
    return { dir: path.resolve(env.RAILWAY_VOLUME_MOUNT_PATH), source: 'RAILWAY_VOLUME_MOUNT_PATH', persistent: true };
  }
  return { dir: path.join(rootDir, '.data'), source: 'local(.data)', persistent: false };
}

export function createStorage(rootDir, env = process.env) {
  const info = resolveDataDir(rootDir, env);
  const statePath = path.join(info.dir, 'state.json');
  const avatarDir = path.join(info.dir, 'avatars');
  fs.mkdirSync(avatarDir, { recursive: true });

  let saveTimer = null;
  let dirty = false;
  let writing = false;
  let lastSavedAt = 0;
  let lastSizeBytes = 0;
  let saveCount = 0;
  let getStateFn = null;

  // 아바타 메모리 캐시 (서버비/디스크 I/O 절감)
  const avatarCache = new Map();

  function loadState() {
    try {
      if (!fs.existsSync(statePath)) return null;
      const raw = fs.readFileSync(statePath, 'utf8');
      lastSizeBytes = Buffer.byteLength(raw, 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      console.error('[storage] 상태 로드 실패, 초기화합니다:', err.message);
      return null;
    }
  }

  function writeStateAtomic(state) {
    try {
      fs.mkdirSync(info.dir, { recursive: true });
      const tmpPath = `${statePath}.tmp.${process.pid}`;
      const json = JSON.stringify(state);
      fs.writeFileSync(tmpPath, json, 'utf8');
      fs.renameSync(tmpPath, statePath);
      dirty = false;
      lastSavedAt = Date.now();
      lastSizeBytes = Buffer.byteLength(json, 'utf8');
      saveCount += 1;
      return true;
    } catch (err) {
      console.error('[storage] 상태 저장 오류:', err.message);
      return false;
    }
  }

  async function writeStateAsync(state) {
    if (writing) return;
    writing = true;
    dirty = false;
    try {
      await fs.promises.mkdir(info.dir, { recursive: true });
      const tmpPath = `${statePath}.tmp.${process.pid}.async`;
      const json = JSON.stringify(state);
      await fs.promises.writeFile(tmpPath, json, 'utf8');
      await fs.promises.rename(tmpPath, statePath);
      lastSavedAt = Date.now();
      lastSizeBytes = Buffer.byteLength(json, 'utf8');
      saveCount += 1;
    } catch (err) {
      dirty = true;
      console.error('[storage] 비동기 상태 저장 오류:', err.message);
    } finally {
      writing = false;
      if (dirty && !saveTimer && getStateFn) {
        scheduleSave();
      }
    }
  }

  function bindStateGetter(fn) {
    getStateFn = fn;
  }

  function scheduleSave(delayMs) {
    dirty = true;
    if (saveTimer) return;
    // 유저 규모가 커질수록 디스크 쓰기 빈도를 자동 완화해 Railway 디스크 I/O·CPU 절감
    const userCount = getStateFn ? Object.keys(getStateFn()?.users || {}).length : 0;
    const effectiveDelay = typeof delayMs === 'number'
      ? Math.max(delayMs, userCount > 5000 ? 12_000 : delayMs)
      : (userCount > 20_000 ? 25_000 : userCount > 5000 ? 12_000 : 4000);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (dirty && getStateFn) void writeStateAsync(getStateFn());
    }, effectiveDelay);
    saveTimer.unref?.();
  }

  function saveNow(stateOverride) {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const target = stateOverride || (getStateFn ? getStateFn() : null);
    if (!target) return false;
    return writeStateAtomic(target);
  }

  function saveAvatar(userId, dataUrl) {
    if (typeof dataUrl !== 'string') return { ok: false, error: '이미지 형식이 올바르지 않습니다.' };
    const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
    if (!m) return { ok: false, error: 'JPEG/PNG/WebP 이미지만 업로드할 수 있습니다.' };
    const ext = m[1] === 'jpg' ? 'jpeg' : m[1];
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0 || buf.length > MAX_AVATAR_BYTES) {
      return { ok: false, error: '압축된 초상화 크기가 70KB를 넘었습니다.' };
    }
    const key = String(userId).replace(/[^a-zA-Z0-9_-]/g, '');
    const mime = `image/${ext}`;
    const etag = `"${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}"`;
    const filePath = path.join(avatarDir, `${key}.bin`);
    const metaPath = path.join(avatarDir, `${key}.json`);
    try {
      fs.mkdirSync(avatarDir, { recursive: true });
      fs.writeFileSync(filePath, buf);
      fs.writeFileSync(metaPath, JSON.stringify({ mime, etag, size: buf.length }), 'utf8');
      if (avatarCache.size >= 200) {
        const firstKey = avatarCache.keys().next().value;
        avatarCache.delete(firstKey);
      }
      avatarCache.set(key, { buf, mime, etag });
      return { ok: true, key, etag };
    } catch (err) {
      return { ok: false, error: `초상화 저장 실패: ${err.message}` };
    }
  }

  function getAvatar(rawKey) {
    const key = String(rawKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!key) return null;
    if (avatarCache.has(key)) return avatarCache.get(key);
    const filePath = path.join(avatarDir, `${key}.bin`);
    const metaPath = path.join(avatarDir, `${key}.json`);
    if (!fs.existsSync(filePath)) return null;
    try {
      const buf = fs.readFileSync(filePath);
      let mime = 'image/jpeg';
      let etag = `"${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16)}"`;
      if (fs.existsSync(metaPath)) {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        if (meta.mime) mime = meta.mime;
        if (meta.etag) etag = meta.etag;
      }
      const entry = { buf, mime, etag };
      if (avatarCache.size >= 200) {
        const firstKey = avatarCache.keys().next().value;
        avatarCache.delete(firstKey);
      }
      avatarCache.set(key, entry);
      return entry;
    } catch {
      return null;
    }
  }

  function getStatus() {
    let sizeBytes = lastSizeBytes;
    if (!sizeBytes) {
      try {
        if (fs.existsSync(statePath)) {
          sizeBytes = fs.statSync(statePath).size;
          lastSizeBytes = sizeBytes;
        }
      } catch { /* ignore */ }
    }
    return {
      dataDir: info.dir,
      source: info.source,
      persistent: info.persistent,
      stateSizeKB: Math.round((sizeBytes / 1024) * 10) / 10,
      lastSavedAt,
      saveCount,
      dirty,
    };
  }

  return {
    info,
    loadState,
    bindStateGetter,
    scheduleSave,
    saveNow,
    saveAvatar,
    getAvatar,
    getStatus,
  };
}
