// Tiny ANSI helpers. No deps.

const enabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

const wrap = (open, close) => (s) => (enabled ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));

export const color = {
  bold: wrap('1', '22'),
  dim: wrap('2', '22'),
  red: wrap('31', '39'),
  green: wrap('32', '39'),
  yellow: wrap('33', '39'),
  cyan: wrap('36', '39'),
  gray: wrap('90', '39'),
};

export const ok = (msg) => `${color.green('✔')} ${msg}`;
export const fail = (msg) => `${color.red('✖')} ${msg}`;
export const warn = (msg) => `${color.yellow('!')} ${msg}`;
export const info = (msg) => `${color.cyan('›')} ${msg}`;

// Pads with spaces; ANSI-free strings only.
export function table(rows, headers) {
  const all = [headers, ...rows];
  const widths = headers.map((_, i) => Math.max(...all.map((r) => String(r[i]).length)));
  return all
    .map((r) =>
      r
        .map((cell, i) => (i === r.length - 1 ? String(cell) : String(cell).padEnd(widths[i])))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}
