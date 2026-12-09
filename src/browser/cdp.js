// Minimal Chrome DevTools Protocol client over the built-in WebSocket (Node >= 22).
// One browser-level socket, flattened target sessions, promise-per-call with timeouts.

import { BrowserError, TimeoutError } from '../core/errors.js';

export class CDP {
  static async connect(wsUrl, { timeoutMs = 10_000 } = {}) {
    if (typeof WebSocket !== 'function') throw new BrowserError('This Node.js has no WebSocket; use Node 22 or newer');
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new TimeoutError(`Timed out connecting to ${wsUrl}`)), timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(t); reject(new BrowserError(`Could not connect to Chrome at ${wsUrl}`, { hint: 'Run `sitectl browser start` or set SITECTL_CDP' })); }, { once: true });
    });
    return new CDP(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        clearTimeout(p.timer);
        if (msg.error) p.reject(new BrowserError(`${p.method}: ${msg.error.message}`, { details: msg.error }));
        else p.resolve(msg.result);
      } else if (msg.method) {
        for (const l of this.listeners) l(msg);
      }
    });
    ws.addEventListener('close', () => {
      for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new BrowserError('Chrome connection closed')); }
      this.pending.clear();
    });
  }

  send(method, params = {}, { sessionId, timeoutMs = 30_000 } = {}) {
    const id = ++this.id;
    const msg = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new TimeoutError(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify(msg));
    });
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  waitFor(predicate, { timeoutMs = 30_000 } = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off(); reject(new TimeoutError(`Timed out after ${timeoutMs} ms waiting for browser event`)); }, timeoutMs);
      const off = this.on((msg) => { if (predicate(msg)) { clearTimeout(timer); off(); resolve(msg); } });
    });
  }

  close() { try { this.ws.close(); } catch { /* already closed */ } }
}
