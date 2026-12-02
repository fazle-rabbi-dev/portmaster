// Cross-platform "who is listening on this port" + kill helpers.
// Windows -> netstat / tasklist / taskkill
// Linux   -> ss (fallback lsof)
// macOS   -> lsof

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const IS_WIN = process.platform === 'win32';

async function run(file, args) {
  try {
    const { stdout } = await exec(file, args, { windowsHide: true, maxBuffer: 8 << 20 });
    return stdout;
  } catch (err) {
    // Many of these tools exit non-zero with useful stdout (e.g. lsof "no matches").
    if (err && typeof err.stdout === 'string' && err.stdout.trim()) return err.stdout;
    return null;
  }
}

const dedupe = (entries) => {
  const seen = new Set();
  const out = [];
  for (const e of entries) {
    const key = `${e.pid}|${e.address}|${e.proto}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
};

/* ---------------------------------- Windows --------------------------------- */

export function parseNetstat(text, port) {
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    const f = raw.trim().split(/\s+/);
    if (f.length < 5 || f[0].toUpperCase() !== 'TCP') continue;
    if (f[3].toUpperCase() !== 'LISTENING') continue;
    if (portOf(f[1]) !== port) continue;
    const pid = Number(f[4]);
    if (!pid) continue;
    entries.push({ pid, name: '', proto: 'TCP', address: f[1] });
  }
  return dedupe(entries);
}

async function windowsListeners(port) {
  const out = await run('netstat', ['-ano', '-p', 'TCP']);
  if (out === null) throw new Error('could not run netstat');

  const entries = parseNetstat(out, port);
  if (!entries.length) return [];

  // Fill in process names (one call per unique pid; usually just one).
  const names = new Map();
  for (const pid of new Set(entries.map((e) => e.pid))) {
    const tl = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']);
    const m = tl && tl.match(/^"([^"]+)"/m);
    names.set(pid, m ? m[1] : '');
  }
  for (const e of entries) e.name = names.get(e.pid) || '';
  return dedupe(entries);
}

/* ----------------------------------- lsof ----------------------------------- */

export function parseLsof(text, port) {
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.startsWith('COMMAND')) continue;
    const f = raw.trim().replace(/\s*\(LISTEN\)$/, '').split(/\s+/);
    if (f.length < 9) continue;
    const name = f[f.length - 1];
    if (portOf(name) !== port) continue;
    const pid = Number(f[1]);
    if (!pid) continue;
    entries.push({ pid, name: f[0], proto: 'TCP', address: name });
  }
  return dedupe(entries);
}

async function lsofListeners(port) {
  const out = await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN']);
  if (out === null) throw new Error('could not run lsof');
  return parseLsof(out, port);
}

/* ------------------------------------ ss ------------------------------------ */

export function parseSs(text, port) {
  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const f = raw.trim().split(/\s+/);
    const local = f.find((tok) => portOf(tok) === port);
    if (!local) continue;
    const m = raw.match(/users:\(\("([^"]*)",pid=(\d+)/);
    entries.push({
      pid: m ? Number(m[2]) : null,
      name: m ? m[1] : '',
      proto: 'TCP',
      address: local,
    });
  }
  return dedupe(entries);
}

async function ssListeners(port) {
  const out = (await run('ss', ['-H', '-lntp'])) ?? (await run('ss', ['-lntp']));
  if (out === null) throw new Error('could not run ss');
  return parseSs(out, port);
}

/* --------------------------------- helpers ---------------------------------- */

// "0.0.0.0:3000" -> 3000, "[::]:3000" -> 3000, "127.0.0.1:3000" -> 3000
function portOf(addr) {
  const s = String(addr).replace(/\(LISTEN\)$/, '');
  const i = s.lastIndexOf(':');
  if (i === -1) return null;
  const n = Number(s.slice(i + 1));
  return Number.isInteger(n) ? n : null;
}

/* ----------------------------------- API ------------------------------------ */

/** @returns {Promise<Array<{pid:number|null,name:string,proto:string,address:string}>>} */
export async function findListeners(port) {
  if (IS_WIN) return windowsListeners(port);
  if (process.platform === 'linux') {
    try {
      return await ssListeners(port);
    } catch {
      return lsofListeners(port);
    }
  }
  return lsofListeners(port);
}

/**
 * Kill a pid. On Windows `taskkill` first (graceful), /F when forced or when
 * Windows refuses a soft kill. On Unix SIGTERM, or SIGKILL when forced.
 * @returns {Promise<{ok:boolean, message:string}>}
 */
export async function killProcess(pid, { force = false } = {}) {
  if (IS_WIN) {
    const base = ['/PID', String(pid), '/T'];
    const soft = await run('taskkill', base);
    if (soft !== null && /SUCCESS/i.test(soft)) return { ok: true, message: 'process terminated' };
    if (!force) {
      const forced = await run('taskkill', [...base, '/F']);
      if (forced !== null && /SUCCESS/i.test(forced)) {
        return { ok: true, message: 'process was force-terminated (Windows refused a soft kill)' };
      }
    }
    const err = (soft || '').trim().split(/\r?\n/).filter(Boolean).pop();
    return { ok: false, message: err || `taskkill failed for PID ${pid}` };
  }

  try {
    process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    return { ok: true, message: force ? 'sent SIGKILL' : 'sent SIGTERM' };
  } catch (err) {
    if (err.code === 'ESRCH') return { ok: false, message: `PID ${pid} no longer exists` };
    if (err.code === 'EPERM') return { ok: false, message: `permission denied (try sudo)` };
    return { ok: false, message: err.message };
  }
}

/** Poll the port until it is free or the timeout elapses. */
export async function waitUntilFree(port, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const left = await findListeners(port).catch(() => []);
    if (left.length === 0) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((r) => setTimeout(r, 150));
  }
}
