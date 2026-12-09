// Error types carry a stable `code`, a sysexits-style `exit` status and an optional `hint`.
// Every failure the CLI prints (human or JSON) comes from one of these.

export const EXIT = Object.freeze({
  OK: 0,
  FAIL: 1,
  USAGE: 64,
  DATA: 65,
  EMPTY: 66,
  UNAVAILABLE: 69,
  SOFTWARE: 70,
  TEMPFAIL: 75,
  NOPERM: 77,
  CONFIG: 78,
  INTERRUPTED: 130,
});

export class SitectlError extends Error {
  constructor(message, { code = 'ERROR', exit = EXIT.FAIL, hint, cause, details } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = this.constructor.name;
    this.code = code;
    this.exit = exit;
    if (hint) this.hint = hint;
    if (details) this.details = details;
  }

  toJSON() {
    const out = { code: this.code, message: this.message };
    if (this.hint) out.hint = this.hint;
    if (this.details) out.details = this.details;
    return out;
  }
}

export class UsageError extends SitectlError {
  constructor(message, opts = {}) { super(message, { code: 'USAGE', exit: EXIT.USAGE, ...opts }); }
}
export class ExprError extends SitectlError {
  constructor(message, opts = {}) { super(message, { code: 'EXPRESSION', exit: EXIT.DATA, ...opts }); }
}
export class AdapterError extends SitectlError {
  constructor(message, opts = {}) { super(message, { code: 'ADAPTER', exit: EXIT.CONFIG, ...opts }); }
}
export class HttpError extends SitectlError {
  constructor(message, opts = {}) {
    const status = opts.status;
    const exit = status === 401 || status === 403 ? EXIT.NOPERM : status === 429 || status >= 500 ? EXIT.TEMPFAIL : EXIT.UNAVAILABLE;
    super(message, { code: status ? `HTTP_${status}` : 'NETWORK', exit, ...opts });
    this.status = status;
  }
}
export class TimeoutError extends SitectlError {
  constructor(message, opts = {}) { super(message, { code: 'TIMEOUT', exit: EXIT.TEMPFAIL, ...opts }); }
}
export class BrowserError extends SitectlError {
  constructor(message, opts = {}) { super(message, { code: 'BROWSER', exit: EXIT.UNAVAILABLE, ...opts }); }
}
export class EmptyResultError extends SitectlError {
  constructor(message = 'No results', opts = {}) { super(message, { code: 'EMPTY', exit: EXIT.EMPTY, ...opts }); }
}

/** Normalise anything thrown into a SitectlError. */
export function toSitectlError(err) {
  if (err instanceof SitectlError) return err;
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
    return new TimeoutError(err.message || 'Operation timed out', { cause: err });
  }
  // Plain errors may still carry an exit status or code (e.g. thrown from an adapter's run()).
  const exit = Number.isInteger(err?.exit) && err.exit > 0 && err.exit < 256 ? err.exit : EXIT.SOFTWARE;
  const code = typeof err?.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(err.code) ? err.code : 'INTERNAL';
  return new SitectlError(err?.message ?? String(err), { code, exit, hint: err?.hint, cause: err });
}
