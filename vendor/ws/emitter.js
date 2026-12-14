/**
 * 아주 작은 이벤트 도구. `node:events` 없이 서버·클라이언트 양쪽에서 씁니다.
 * `on(type, fn)`은 원래 인자 그대로, `addEventListener(type, fn)`는 브라우저처럼 이벤트 객체 하나로 부릅니다.
 */
export class Emitter {
  #listeners = new Map();
  #wrapped = new Map();

  /** @param {string} type @param {(...args: any[]) => void} fn @returns {Emitter} */
  on(type, fn) {
    if (!this.#listeners.has(type)) this.#listeners.set(type, new Set());
    this.#listeners.get(type).add(fn);
    return this;
  }

  /** @param {string} type @param {(...args: any[]) => void} fn @returns {Emitter} */
  off(type, fn) {
    this.#listeners.get(type)?.delete(fn);
    return this;
  }

  /** @param {string} type @param {(...args: any[]) => void} fn @returns {Emitter} */
  once(type, fn) {
    const wrapper = (...args) => { this.off(type, wrapper); fn(...args); };
    return this.on(type, wrapper);
  }

  /** @param {string} type @param {...any} args */
  emit(type, ...args) {
    const set = this.#listeners.get(type);
    if (!set || !set.size) return false;
    for (const fn of [...set]) fn(...args);
    return true;
  }

  /** 등록된 수(디버그용). @param {string} type */
  listenerCount(type) { return this.#listeners.get(type)?.size ?? 0; }

  /**
   * 브라우저 WebSocket과 같은 모양. message → `{data, isBinary}`, close → `{code, reason, wasClean}`, error → `{error, message}`.
   * @param {string} type @param {(event: any) => void} fn
   */
  addEventListener(type, fn) {
    const wrapper = (...args) => fn(this.toEvent(type, args));
    this.#wrapped.set(fn, wrapper);
    this.on(type, wrapper);
  }

  /** @param {string} type @param {(event: any) => void} fn */
  removeEventListener(type, fn) {
    const wrapper = this.#wrapped.get(fn);
    if (wrapper) this.off(type, wrapper);
  }

  /** 이벤트 객체 변환. 하위 클래스가 바꿀 수 있습니다. @param {string} type @param {any[]} args @returns {any} */
  toEvent(type, args) {
    return { type, target: this, args };
  }
}

/** `Object.assign`과 같지만 getter를 값으로 굳히지 않고 그대로 옮깁니다. */
export function extend(target, source) {
  return Object.defineProperties(target, Object.getOwnPropertyDescriptors(source));
}
