import { findListeners, killProcess, waitUntilFree } from './ports.js';
import { select } from './tui.js';
import { color, ok, fail, warn, info, table } from './ui.js';

const VERSION = '0.1.0';

const HELP = `${color.bold('portmaster')} — check what is using a port, and kill it.

${color.bold('Usage')}
  portmaster <port>

${color.bold('Options')}
  -h, --help       show this help
  -v, --version    show version

${color.bold('Examples')}
  portmaster 3000
  portmaster 5432

${color.gray('Exit codes: 0 = free/handled, 1 = in use or failed, 2 = bad usage')}`;

function parsePort(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 65535 ? n : null;
}

function groupByPid(listeners) {
  const map = new Map();
  for (const l of listeners) {
    const key = l.pid ?? '?';
    if (!map.has(key)) map.set(key, { pid: l.pid, name: l.name, sockets: [] });
    const g = map.get(key);
    if (!g.name && l.name) g.name = l.name;
    g.sockets.push(l);
  }
  return [...map.values()];
}

function printStatus(port, listeners) {
  const groups = groupByPid(listeners);
  const sockets = listeners.length;
  console.log(
    `${color.bold('portmaster ' + port)}  ${fail('in use')}  ${color.gray(
      `${groups.length} process${groups.length === 1 ? '' : 'es'}, ${sockets} socket${sockets === 1 ? '' : 's'}`,
    )}`,
  );
  console.log();
  const rows = listeners.map((l) => [l.pid ?? '?', l.name || '-', l.proto, l.address]);
  const out = table(rows, ['PID', 'PROCESS', 'PROTO', 'ADDRESS']).split('\n');
  console.log(color.gray(out[0]));
  console.log(out.slice(1).join('\n'));
  console.log();
}

/** Kill one pid; offers a force kill if the graceful attempt fails. */
async function killWithFeedback(port, pid, label, { force = false } = {}) {
  const res = await killProcess(pid, { force });
  if (!res.ok) {
    console.log(fail(`Could not kill PID ${pid}${label ? ` (${label})` : ''}: ${res.message}`));
    if (!force && process.stdin.isTTY) {
      const choice = await select({ message: 'Graceful kill failed. Try again?', options: ['Force kill', 'Skip'] });
      if (choice === 0) return killWithFeedback(port, pid, label, { force: true });
    }
    return false;
  }

  console.log(ok(`PID ${pid}${label ? ` (${label})` : ''}: ${res.message}`));
  const free = await waitUntilFree(port);
  if (!free) console.log(warn(`Port ${port} is still in use — something else may hold it.`));
  return free;
}

async function manage(port, listeners) {
  for (;;) {
    printStatus(port, listeners);

    const groups = groupByPid(listeners);
    const actions = groups.map((g) => ({
      label: `Kill PID ${g.pid ?? '?'}${g.name ? ` (${g.name})` : ''}`,
      pids: [g.pid].filter(Boolean).map((pid) => ({ pid, name: g.name })),
    }));
    if (groups.length > 1) {
      actions.push({
        label: `Kill all ${groups.length} processes`,
        pids: groups.filter((g) => g.pid).map((g) => ({ pid: g.pid, name: g.name })),
      });
    }
    actions.push({ label: 'Exit', exit: true });

    if (!process.stdin.isTTY) {
      console.log(info('Not a TTY — interactive kill menu skipped.'));
      return 1;
    }

    const choice = await select({ message: color.bold('What do you want to do?'), options: actions.map((a) => a.label) });
    if (choice === -1) {
      console.log(color.gray('cancelled'));
      return 1;
    }

    const action = actions[choice];
    if (action.exit) return 1;
    if (!action.pids.length) {
      console.log(warn('This socket has no PID (need higher privileges). Try sudo.'));
      return 1;
    }

    for (const { pid, name } of action.pids) {
      const free = await killWithFeedback(port, pid, name);
      if (free && action.pids.length === 1) {
        console.log();
        console.log(ok(`Port ${port} is now free`));
        return 0;
      }
    }

    listeners = await findListeners(port);
    if (!listeners.length) {
      console.log();
      console.log(ok(`Port ${port} is now free`));
      return 0;
    }
    console.log();
  }
}

export async function main(argv) {
  const args = argv.filter((a) => a !== '');
  if (args.includes('-h') || args.includes('--help')) {
    console.log(HELP);
    return 0;
  }
  if (args.includes('-v') || args.includes('--version')) {
    console.log(VERSION);
    return 0;
  }

  const positional = args.filter((a) => !a.startsWith('-'));
  if (positional.length === 0) {
    console.log(HELP);
    return 2;
  }

  const port = parsePort(positional[0]);
  if (port === null) {
    console.error(fail(`Invalid port: ${positional[0]} (expected 1-65535)`));
    return 2;
  }

  let listeners;
  try {
    listeners = await findListeners(port);
  } catch (err) {
    console.error(fail(`Could not inspect port ${port}: ${err.message}`));
    return 1;
  }

  if (listeners.length === 0) {
    console.log(`${color.bold('portmaster ' + port)}  ${ok('port is free')}`);
    return 0;
  }

  return manage(port, listeners);
}
