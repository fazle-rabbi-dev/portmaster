// Arrow-key menu built on readline (no deps, no raw tty libraries).

import readline from 'node:readline';
import { color } from './ui.js';

const HINT = color.gray('  ↑/↓ move · enter select · esc cancel');

/**
 * Show a vertical menu. Resolves with the selected index, or -1 if cancelled.
 * @param {{ message: string, options: string[], initial?: number }} opts
 */
export function select({ message, options, initial = 0 }) {
  const stdin = process.stdin;
  const stdout = process.stdout;

  if (!stdin.isTTY || !stdout.isTTY) {
    return Promise.reject(new Error('the kill menu needs an interactive terminal (TTY)'));
  }
  if (!options.length) return Promise.resolve(-1);

  readline.emitKeypressEvents(stdin);
  const wasRaw = stdin.isRaw;
  stdin.setRawMode(true);
  stdin.resume();

  let index = Math.min(Math.max(initial, 0), options.length - 1);
  let drawn = 0;

  const draw = () => {
    if (drawn) stdout.write(`\x1b[${drawn}A`);
    stdout.write('\x1b[0J');
    const lines = [
      message,
      ...options.map((o, i) => (i === index ? `  ${color.cyan('❯')} ${color.bold(o)}` : `    ${o}`)),
      HINT,
    ];
    drawn = lines.length;
    stdout.write(lines.join('\n') + '\n');
  };

  const clear = () => {
    if (drawn) stdout.write(`\x1b[${drawn}A\x1b[0J`);
    drawn = 0;
  };

  stdout.write('\x1b[?25l'); // hide cursor
  draw();

  return new Promise((resolve) => {
    const finish = (value) => {
      stdin.removeListener('keypress', onKey);
      stdin.removeListener('end', onEnd);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      clear();
      stdout.write('\x1b[?25h'); // show cursor
      resolve(value);
    };

    const onEnd = () => finish(-1);

    const onKey = (str, key) => {
      if (!key) return;
      const name = key.name;

      if (key.ctrl && name === 'c') return finish(-1);
      if (name === 'escape' || name === 'q') return finish(-1);
      if (name === 'return' || name === 'enter' || name === 'space') return finish(index);

      if (name === 'up' || name === 'k') index = (index - 1 + options.length) % options.length;
      else if (name === 'down' || name === 'j') index = (index + 1) % options.length;
      else if (name === 'home') index = 0;
      else if (name === 'end') index = options.length - 1;
      else if (/^[1-9]$/.test(str) && Number(str) <= options.length) return finish(Number(str) - 1);
      else return;

      draw();
    };

    stdin.on('keypress', onKey);
    stdin.on('end', onEnd);
  });
}
