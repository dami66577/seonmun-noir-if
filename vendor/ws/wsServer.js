/**
 * 경량 RFC 6455 WebSocket 서버·클라이언트. Node.js 내장 `http`, `net`, `crypto`만 씁니다(외부 패키지 0개).
 *
 * - 핸드셰이크: GET + Upgrade/Connection 헤더, Sec-WebSocket-Version 13, 16바이트 키 → Sec-WebSocket-Accept.
 * - 프레임: 텍스트/바이너리/연속(분할)/클로즈/핑/퐁, 7·16·64비트 길이, 마스킹(클라이언트 → 서버는 필수).
 * - 검증: RSV 비트(확장 없음) 1002, 마스킹 없는 클라이언트 프레임 1002, 잘못된 UTF-8 1007, 너무 큰 메시지 1009,
 *   125바이트 넘는/분할된 제어 프레임 1002, 잘못된 클로즈 코드 1002.
 * - 하트비트: 조용한 연결에 핑을 보내고, 제한 시간 안에 아무 프레임도 없으면 끊습니다.
 * - 브로드캐스트와 룸(채널)별 전송.
 *
 * TLS(wss://)는 `tls` 모듈 없이 하기 위해 앞단 리버스 프록시(nginx, Caddy)에 맡깁니다.
 */

import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { Emitter, extend } from './emitter.js';

export const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const OPCODES = Object.freeze({ CONTINUATION: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xA });
export const READY_STATES = Object.freeze({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** RFC 6455 4.2.2: 키 + GUID의 SHA-1을 base64로. */
export function acceptKey(key) {
  return createHash('sha1').update(String(key) + WS_GUID).digest('base64');
}

/** 받을 수 있는 클로즈 코드인가(RFC 6455 7.4). */
export function isValidCloseCode(code) {
  return (code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999);
}

/**
 * 프레임 하나를 만듭니다.
 * @param {number} opcode
 * @param {Uint8Array | string} [payload]
 * @param {{mask?: boolean, fin?: boolean, maskKey?: Uint8Array}} [options] 클라이언트는 mask: true
 */
export function encodeFrame(opcode, payload = Buffer.alloc(0), { mask = false, fin = true, maskKey } = {}) {
  const data = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  const length = data.length;
  const extra = length < 126 ? 0 : length < 65536 ? 2 : 8;
  const header = Buffer.alloc(2 + extra + (mask ? 4 : 0));
  header[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);
  if (extra === 0) header[1] = length;
  else if (extra === 2) { header[1] = 126; header.writeUInt16BE(length, 2); }
  else { header[1] = 127; header.writeBigUInt64BE(BigInt(length), 2); }
  if (!mask) return Buffer.concat([header, data]);
  header[1] |= 0x80;
  const key = maskKey ?? randomBytes(4);
  header.set(key, 2 + extra);
  const masked = Buffer.allocUnsafe(length);
  for (let i = 0; i < length; i += 1) masked[i] = data[i] ^ key[i & 3];
  return Buffer.concat([header, masked]);
}

/** 클로즈 프레임 본문: 2바이트 코드 + UTF-8 이유(123바이트까지). */
export function closePayload(code, reason = '') {
  if (code == null) return Buffer.alloc(0);
  let text = Buffer.from(String(reason), 'utf8');
  if (text.length > 123) text = text.subarray(0, 123);
  const out = Buffer.alloc(2 + text.length);
  out.writeUInt16BE(code, 0);
  text.copy(out, 2);
  return out;
}

class ProtocolError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/**
 * 스트림 → 프레임 해석기. 받은 조각을 `push`로 넣으면 완성된 프레임마다 `onFrame`을 부릅니다.
 * 규칙 위반은 `onError(code, message)`로 알리고 그 뒤로는 아무것도 해석하지 않습니다.
 * @param {{expectMasked: boolean, maxPayload?: number, onFrame: (frame: {fin: boolean, opcode: number, payload: Uint8Array}) => void,
 *   onError: (code: number, message: string) => void}} options
 */
export function createFrameParser({ expectMasked, maxPayload = 1 << 20, onFrame, onError }) {
  let buffer = Buffer.alloc(0);
  let failed = false;

  function parseOne() {
    if (buffer.length < 2) return false;
    const b0 = buffer[0];
    const b1 = buffer[1];
    const fin = (b0 & 0x80) !== 0;
    if (b0 & 0x70) throw new ProtocolError(1002, 'RSV bits set without extension');
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    if (masked !== expectMasked) throw new ProtocolError(1002, expectMasked ? 'client frames must be masked' : 'server frames must not be masked');
    const isControl = opcode >= 0x8;
    if (![0, 1, 2, 8, 9, 10].includes(opcode)) throw new ProtocolError(1002, `unknown opcode ${opcode}`);
    let length = b1 & 0x7f;
    let offset = 2;
    if (isControl && (length > 125 || !fin)) throw new ProtocolError(1002, 'bad control frame');
    if (length === 126) {
      if (buffer.length < 4) return false;
      length = buffer.readUInt16BE(2);
      offset = 4;
    } else if (length === 127) {
      if (buffer.length < 10) return false;
      const big = buffer.readBigUInt64BE(2);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProtocolError(1009, 'frame too large');
      length = Number(big);
      offset = 10;
    }
    if (length > maxPayload) throw new ProtocolError(1009, 'frame too large');
    const maskOffset = offset;
    if (masked) offset += 4;
    if (buffer.length < offset + length) return false;
    const payload = Buffer.from(buffer.subarray(offset, offset + length));
    if (masked) {
      const key = buffer.subarray(maskOffset, maskOffset + 4);
      for (let i = 0; i < payload.length; i += 1) payload[i] ^= key[i & 3];
    }
    buffer = buffer.subarray(offset + length);
    onFrame({ fin, opcode, payload });
    return true;
  }

  return {
    /** @param {Uint8Array} chunk */
    push(chunk) {
      if (failed) return;
      buffer = buffer.length ? Buffer.concat([buffer, chunk]) : Buffer.from(chunk);
      try {
        while (!failed && parseOne());
      } catch (error) {
        failed = true;
        buffer = Buffer.alloc(0);
        onError(error.code ?? 1002, error.message);
      }
    },
    /** 해석기가 위반 때문에 멈췄는지. */
    get failed() { return failed; },
    /** 아직 덜 온 바이트 수. */
    get buffered() { return buffer.length; },
    /** 외부에서 위반을 알릴 때(메시지 조립 단계). */
    fail() { failed = true; buffer = Buffer.alloc(0); },
  };
}

/**
 * 한 개의 WebSocket 연결(서버 쪽이든 클라이언트 쪽이든).
 * 이벤트: `open`, `message(data: string | Buffer, isBinary)`, `ping(payload)`, `pong(payload)`, `close(code, reason)`, `error(err)`.
 * 브라우저처럼 `addEventListener('message', e => e.data)`도 됩니다.
 */
export class WebSocketConnection extends Emitter {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  /**
   * @param {import('node:net').Socket | null} socket
   * @param {{role: 'server' | 'client', maxPayload?: number, closeTimeoutMs?: number, protocol?: string}} options
   */
  constructor(socket, { role, maxPayload = 1 << 20, closeTimeoutMs = 2000, protocol = '' }) {
    super();
    this.role = role;
    this.protocol = protocol;
    this.readyState = READY_STATES.CONNECTING;
    this.maxPayload = maxPayload;
    this.closeTimeoutMs = closeTimeoutMs;
    this.lastSeen = Date.now();
    this.awaitingPong = false;
    /** 서버 쪽 룸 이름 모음. */
    this.rooms = new Set();
    /** 사용자 정의 값. */
    this.data = {};
    this._socket = null;
    this._fragments = null;
    this._fragmentOpcode = 0;
    this._fragmentBytes = 0;
    this._closeSent = false;
    this._closeTimer = null;
    this._closeEmitted = false;
    this._closeCode = 1006;
    this._closeReason = '';
    this._parser = createFrameParser({
      expectMasked: role === 'server',
      maxPayload,
      onFrame: frame => this._onFrame(frame),
      onError: (code, message) => this._fail(code, message),
    });
    if (socket) this._attach(socket);
  }

  /** @param {import('node:net').Socket} socket @param {Uint8Array} [head] */
  _attach(socket, head) {
    this._socket = socket;
    socket.setNoDelay?.(true);
    socket.on('data', chunk => this._receive(chunk));
    socket.on('error', error => { this.emit('error', error); });
    socket.on('close', () => this._finish());
    socket.on('end', () => { if (this.readyState !== READY_STATES.CLOSED) socket.end(); });
    if (head && head.length) this._receive(head);
  }

  _open() {
    if (this.readyState !== READY_STATES.CONNECTING) return;
    this.readyState = READY_STATES.OPEN;
    this.emit('open');
  }

  _receive(chunk) {
    this.lastSeen = Date.now();
    this._parser.push(chunk);
  }

  /** 보내기 대기 중인 바이트 수(배압 확인용). */
  get bufferedAmount() { return this._socket?.writableLength ?? 0; }

  _write(frame) {
    if (!this._socket || this._socket.destroyed) return false;
    this._socket.write(frame);
    return true;
  }

  _frame(opcode, payload) {
    return encodeFrame(opcode, payload, { mask: this.role === 'client' });
  }

  _onFrame({ fin, opcode, payload }) {
    if (this.readyState === READY_STATES.CLOSED) return;
    switch (opcode) {
      case OPCODES.PING:
        if (this.readyState === READY_STATES.OPEN) this._write(this._frame(OPCODES.PONG, payload));
        this.emit('ping', payload);
        return;
      case OPCODES.PONG:
        this.awaitingPong = false;
        this.emit('pong', payload);
        return;
      case OPCODES.CLOSE: {
        let code = 1005;
        let reason = '';
        if (payload.length === 1) { this._fail(1002, 'bad close payload'); return; }
        if (payload.length >= 2) {
          code = payload.readUInt16BE(0);
          if (!isValidCloseCode(code)) { this._fail(1002, 'bad close code'); return; }
          try { reason = utf8.decode(payload.subarray(2)); } catch { this._fail(1007, 'bad close reason'); return; }
        }
        this._closeCode = code;
        this._closeReason = reason;
        if (!this._closeSent) {
          this._closeSent = true;
          this._write(this._frame(OPCODES.CLOSE, code === 1005 ? Buffer.alloc(0) : closePayload(code)));
        }
        this.readyState = READY_STATES.CLOSING;
        // 서버가 TCP를 먼저 닫습니다(RFC 6455 7.1.1). 클라이언트는 잠시 기다렸다가 닫습니다.
        if (this.role === 'server') this._socket?.end();
        else this._armCloseTimer();
        return;
      }
      default: break;
    }
    if (this.readyState !== READY_STATES.OPEN) return;
    if (opcode === OPCODES.CONTINUATION) {
      if (!this._fragments) { this._fail(1002, 'unexpected continuation'); return; }
    } else {
      if (this._fragments) { this._fail(1002, 'expected continuation'); return; }
      this._fragments = [];
      this._fragmentOpcode = opcode;
      this._fragmentBytes = 0;
    }
    this._fragmentBytes += payload.length;
    if (this._fragmentBytes > this.maxPayload) { this._fail(1009, 'message too large'); return; }
    this._fragments.push(payload);
    if (!fin) return;
    const whole = this._fragments.length === 1 ? this._fragments[0] : Buffer.concat(this._fragments);
    const isBinary = this._fragmentOpcode === OPCODES.BINARY;
    this._fragments = null;
    if (isBinary) { this.emit('message', whole, true); return; }
    let text;
    try { text = utf8.decode(whole); } catch { this._fail(1007, 'invalid utf-8'); return; }
    this.emit('message', text, false);
  }

  _fail(code, message) {
    this._parser.fail();
    this.emit('error', Object.assign(new Error(message), { closeCode: code }));
    this.close(code, message);
    this._armCloseTimer();
  }

  _armCloseTimer() {
    if (this._closeTimer || !this._socket) return;
    this._closeTimer = setTimeout(() => this._socket?.destroy(), this.closeTimeoutMs);
    this._closeTimer.unref?.();
  }

  _finish() {
    if (this._closeTimer) clearTimeout(this._closeTimer);
    this._closeTimer = null;
    const wasOpen = this.readyState !== READY_STATES.CLOSED;
    this.readyState = READY_STATES.CLOSED;
    if (wasOpen && !this._closeEmitted) {
      this._closeEmitted = true;
      this.emit('close', this._closeCode, this._closeReason);
    }
  }

  /**
   * 보내기. 문자열은 텍스트 프레임, 바이트는 바이너리 프레임. 열려 있지 않으면 false.
   * `fragmentSize`를 주면 그 크기로 나눠 연속 프레임으로 보냅니다.
   * @param {string | Uint8Array} data @param {{fragmentSize?: number}} [options]
   */
  send(data, { fragmentSize } = {}) {
    if (this.readyState !== READY_STATES.OPEN) return false;
    const isText = typeof data === 'string';
    const bytes = isText ? Buffer.from(data, 'utf8') : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const opcode = isText ? OPCODES.TEXT : OPCODES.BINARY;
    if (!fragmentSize || bytes.length <= fragmentSize) return this._write(this._frame(opcode, bytes));
    for (let at = 0; at < bytes.length; at += fragmentSize) {
      const part = bytes.subarray(at, at + fragmentSize);
      const last = at + fragmentSize >= bytes.length;
      this._write(encodeFrame(at === 0 ? opcode : OPCODES.CONTINUATION, part, { mask: this.role === 'client', fin: last }));
    }
    return true;
  }

  /** @param {Uint8Array | string} [payload] */
  ping(payload = Buffer.alloc(0)) {
    if (this.readyState !== READY_STATES.OPEN) return false;
    this.awaitingPong = true;
    return this._write(this._frame(OPCODES.PING, payload));
  }

  /** 클로즈 핸드셰이크 시작. @param {number} [code] @param {string} [reason] */
  close(code = 1000, reason = '') {
    if (this.readyState === READY_STATES.CLOSED) return;
    if (this.readyState === READY_STATES.CONNECTING && !this._socket) { this._finish(); return; }
    if (!this._closeSent) {
      this._closeSent = true;
      this._closeCode = code;
      this._closeReason = reason;
      this._write(this._frame(OPCODES.CLOSE, closePayload(code, reason)));
    }
    this.readyState = READY_STATES.CLOSING;
    this._armCloseTimer();
  }

  /** 핸드셰이크 없이 바로 끊기(하트비트 시간 초과 등). */
  terminate() {
    if (this._socket) this._socket.destroy();
    else this._finish();
  }

  /** @param {string} type @param {any[]} args @returns {any} */
  toEvent(type, args) {
    if (type === 'message') return { type, target: this, data: args[0], isBinary: args[1] };
    if (type === 'close') return { type, target: this, code: args[0], reason: args[1], wasClean: args[0] !== 1006 };
    if (type === 'error') return { type, target: this, error: args[0], message: args[0]?.message };
    return { type, target: this };
  }
}

const STATUS_TEXT = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 426: 'Upgrade Required', 503: 'Service Unavailable' };

function rejectUpgrade(socket, status, extraHeaders = {}) {
  const lines = [`HTTP/1.1 ${status} ${STATUS_TEXT[status] ?? 'Error'}`, 'Connection: close', 'Content-Length: 0'];
  for (const [k, v] of Object.entries(extraHeaders)) lines.push(`${k}: ${v}`);
  socket.end(`${lines.join('\r\n')}\r\n\r\n`);
}

function headerTokens(value) {
  return String(value ?? '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
}

/**
 * 업그레이드 요청 검사. 통과하면 null, 아니면 HTTP 상태 코드.
 * @param {import('node:http').IncomingMessage} req
 */
export function validateUpgradeRequest(req) {
  if (req.method !== 'GET') return 400;
  if (!headerTokens(req.headers.upgrade).includes('websocket')) return 400;
  if (!headerTokens(req.headers.connection).includes('upgrade')) return 400;
  if (req.headers['sec-websocket-version'] !== '13') return 426;
  const key = req.headers['sec-websocket-key'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(key.trim()) || Buffer.from(key.trim(), 'base64').length !== 16) return 400;
  return null;
}

/**
 * WebSocket 서버.
 * @param {{server?: import('node:http').Server, path?: string | null, maxPayload?: number, heartbeatMs?: number, timeoutMs?: number,
 *   maxConnections?: number, verifyClient?: (req: import('node:http').IncomingMessage) => boolean | number,
 *   handleProtocols?: (offered: string[], req: import('node:http').IncomingMessage) => string | false}} [options]
 *   server를 주지 않으면 업그레이드 외 요청에 426을 돌려주는 HTTP 서버를 만듭니다(`listen`으로 엽니다).
 *   heartbeatMs: 이만큼 조용하면 핑. timeoutMs: 이만큼 아무 프레임도 없으면 끊음.
 */
export function createWebSocketServer({
  server, path = null, maxPayload = 1 << 20, heartbeatMs = 15_000, timeoutMs = 30_000, maxConnections = 10_000,
  verifyClient, handleProtocols,
} = {}) {
  const ownsServer = !server;
  const httpServer = server ?? http.createServer((req, res) => {
    res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8', 'Sec-WebSocket-Version': '13' });
    res.end('WebSocket only');
  });
  const hub = new Emitter();
  /** @type {Set<WebSocketConnection>} */
  const clients = new Set();
  /** @type {Map<string, Set<WebSocketConnection>>} */
  const rooms = new Map();
  let heartbeatTimer = null;
  let closed = false;

  function onUpgrade(req, socket, head) {
    if (path != null) {
      let pathname = '/';
      try { pathname = new URL(req.url ?? '/', 'http://x').pathname; } catch { /* 400 아래에서 */ }
      if (pathname !== path) {
        // 같은 HTTP 서버에 다른 업그레이드 처리기가 있으면 그쪽에 맡깁니다.
        if (httpServer.listenerCount('upgrade') > 1) return;
        rejectUpgrade(socket, 404);
        return;
      }
    }
    if (closed || clients.size >= maxConnections) { rejectUpgrade(socket, 503); return; }
    const status = validateUpgradeRequest(req);
    if (status) { rejectUpgrade(socket, status, status === 426 ? { 'Sec-WebSocket-Version': '13' } : {}); return; }
    if (verifyClient) {
      const verdict = verifyClient(req);
      if (verdict !== true) { rejectUpgrade(socket, typeof verdict === 'number' ? verdict : 403); return; }
    }
    const offered = headerTokens(req.headers['sec-websocket-protocol']);
    let protocol = '';
    if (offered.length && handleProtocols) {
      const chosen = handleProtocols(offered, req);
      if (chosen === false) { rejectUpgrade(socket, 400); return; }
      protocol = chosen || '';
    }
    const headers = [
      'HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(req.headers['sec-websocket-key'].trim())}`,
    ];
    if (protocol) headers.push(`Sec-WebSocket-Protocol: ${protocol}`);
    socket.write(`${headers.join('\r\n')}\r\n\r\n`);
    const ws = new WebSocketConnection(null, { role: 'server', maxPayload, protocol });
    clients.add(ws);
    ws.on('close', () => {
      clients.delete(ws);
      for (const room of ws.rooms) leave(ws, room);
    });
    ws.on('error', () => { /* 연결별 오류는 close로 이어집니다 */ });
    ws._attach(socket);
    ws._open();
    hub.emit('connection', ws, req);
    if (head?.length) ws._receive(head);
  }
  httpServer.on('upgrade', onUpgrade);

  function heartbeat() {
    const now = Date.now();
    for (const ws of clients) {
      const quiet = now - ws.lastSeen;
      if (quiet >= timeoutMs) { ws._closeCode = 1006; ws.terminate(); continue; }
      if (quiet >= heartbeatMs && !ws.awaitingPong) ws.ping();
    }
  }
  if (heartbeatMs > 0) {
    heartbeatTimer = setInterval(heartbeat, Math.max(10, Math.min(heartbeatMs, timeoutMs) / 2));
    heartbeatTimer.unref?.();
  }

  function join(ws, room) {
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(ws);
    ws.rooms.add(room);
  }
  function leave(ws, room) {
    const set = rooms.get(room);
    ws.rooms.delete(room);
    if (!set) return;
    set.delete(ws);
    if (!set.size) rooms.delete(room);
  }

  /** 프레임을 한 번만 만들어 여러 연결에 씁니다. */
  function fanOut(targets, data, except) {
    const isText = typeof data === 'string';
    const frame = encodeFrame(isText ? OPCODES.TEXT : OPCODES.BINARY, data);
    let count = 0;
    for (const ws of targets) {
      if (ws === except || ws.readyState !== READY_STATES.OPEN) continue;
      ws._write(frame);
      count += 1;
    }
    return count;
  }

  return extend(hub, {
    httpServer,
    clients,
    /** 모두에게(또는 filter가 true인 연결에게). 보낸 수를 돌려줍니다. */
    broadcast(data, filter) {
      return fanOut(filter ? [...clients].filter(filter) : clients, data);
    },
    join, leave,
    /** 룸 하나에 보내기: `to('lobby').send(data, exceptWs)`. */
    to(room) {
      return { send: (data, except) => fanOut(rooms.get(room) ?? [], data, except) };
    },
    roomSize: room => rooms.get(room)?.size ?? 0,
    get roomNames() { return [...rooms.keys()]; },
    /** 자체 HTTP 서버를 엽니다. 포트 0이면 빈 포트. @returns {Promise<{port: number, address: string}>} */
    listen(port = 0, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          httpServer.off('error', reject);
          const a = httpServer.address();
          resolve({ port: a.port, address: a.address });
        });
      });
    },
    /** 하트비트 검사를 지금 한 번(테스트용). */
    heartbeat,
    /** 모든 연결에 1001(going away)을 보내고 닫습니다. 자체 HTTP 서버였다면 그것도 닫습니다. */
    close() {
      closed = true;
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      httpServer.off('upgrade', onUpgrade);
      for (const ws of clients) { ws.close(1001, 'server shutdown'); ws._armCloseTimer(); }
      return new Promise(resolve => {
        if (!ownsServer) { resolve(); return; }
        const done = () => resolve();
        if (!httpServer.listening) { done(); return; }
        httpServer.close(done);
        setTimeout(() => { for (const ws of clients) ws.terminate(); httpServer.closeAllConnections?.(); }, 50).unref?.();
      });
    },
  });
}

/**
 * Node용 WebSocket 클라이언트(`ws://`만). 브라우저 WebSocket과 같은 모양이라 클라이언트 SDK·테스트·봇에 그대로 씁니다.
 * @param {string} url
 * @param {{protocols?: string[], headers?: Record<string, string>, maxPayload?: number, handshakeTimeoutMs?: number}} [options]
 * @returns {WebSocketConnection}
 */
export function createWebSocketClient(url, { protocols = [], headers = {}, maxPayload = 1 << 20, handshakeTimeoutMs = 5000 } = {}) {
  const target = new URL(url);
  if (target.protocol !== 'ws:') throw new Error('only ws:// is supported (put wss behind a TLS proxy)');
  const ws = new WebSocketConnection(null, { role: 'client', maxPayload });
  ws.url = url;
  const key = randomBytes(16).toString('base64');
  const socket = net.connect(Number(target.port || 80), target.hostname);
  let response = Buffer.alloc(0);
  let upgraded = false;
  const timer = setTimeout(() => { if (!upgraded) fail(new Error('handshake timeout')); }, handshakeTimeoutMs);
  timer.unref?.();

  function fail(error) {
    if (upgraded) return;
    upgraded = true;
    clearTimeout(timer);
    socket.destroy();
    ws.emit('error', error);
    ws._finish();
  }

  socket.on('connect', () => {
    const lines = [
      `GET ${target.pathname || '/'}${target.search} HTTP/1.1`, `Host: ${target.host}`, 'Upgrade: websocket', 'Connection: Upgrade',
      `Sec-WebSocket-Key: ${key}`, 'Sec-WebSocket-Version: 13',
    ];
    if (protocols.length) lines.push(`Sec-WebSocket-Protocol: ${protocols.join(', ')}`);
    for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
    socket.write(`${lines.join('\r\n')}\r\n\r\n`);
  });
  socket.on('error', error => fail(error));
  socket.on('close', () => fail(new Error('connection closed during handshake')));
  const onData = chunk => {
    response = Buffer.concat([response, chunk]);
    const end = response.indexOf('\r\n\r\n');
    if (end < 0) { if (response.length > 16_384) fail(new Error('handshake too large')); return; }
    const head = response.subarray(0, end).toString('latin1').split('\r\n');
    const rest = response.subarray(end + 4);
    const status = Number(head[0].split(' ')[1]);
    const h = Object.fromEntries(head.slice(1).map(line => {
      const i = line.indexOf(':');
      return [line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()];
    }));
    if (status !== 101) { fail(Object.assign(new Error(`unexpected status ${status}`), { status })); return; }
    if (h['sec-websocket-accept'] !== acceptKey(key)) { fail(new Error('bad Sec-WebSocket-Accept')); return; }
    upgraded = true;
    clearTimeout(timer);
    socket.off('data', onData);
    socket.removeAllListeners('error');
    socket.removeAllListeners('close');
    ws.protocol = h['sec-websocket-protocol'] ?? '';
    ws._attach(socket);
    ws._open();
    if (rest.length) ws._receive(rest);
  };
  socket.on('data', onData);
  return ws;
}

/**
 * `new NodeWebSocket(url)`로 쓰는 브라우저 WebSocket 대용 생성자(클라이언트 SDK의 `WebSocket` 옵션에 그대로).
 * @param {string} url @param {string | string[]} [protocols]
 */
export function NodeWebSocket(url, protocols) {
  return createWebSocketClient(url, { protocols: protocols == null ? [] : [].concat(protocols) });
}
