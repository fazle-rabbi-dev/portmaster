import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNetstat, parseLsof, parseSs, findListeners } from '../src/ports.js';

const NETSTAT = `
Active Connections

  Proto  Local Address          Foreign Address        State           PID
  TCP    0.0.0.0:3000           0.0.0.0:0              LISTENING       1234
  TCP    127.0.0.1:3000         127.0.0.1:55000        ESTABLISHED     1234
  TCP    [::]:3000              [::]:0                 LISTENING       1234
  TCP    0.0.0.0:3001           0.0.0.0:0              LISTENING       999
  TCP    0.0.0.0:4000           0.0.0.0:0              TIME_WAIT       0
`;

const LSOF = `COMMAND   PID   USER   FD   TYPE             DEVICE SIZE/OFF NODE NAME
node    1234 rabbi   23u  IPv4 0x1234567890abcdef      0t0  TCP *:3000 (LISTEN)
node    1234 rabbi   24u  IPv6 0x1234567890abcdee      0t0  TCP *:3000 (LISTEN)
python3 5678 rabbi    3u  IPv4 0x1234567890abcdef      0t0  TCP *:9999 (LISTEN)
`;

const SS = `LISTEN 0      511          0.0.0.0:3000       0.0.0.0:*    users:(("node",pid=1234,fd=20))
LISTEN 0      511             [::]:3000          [::]:*    users:(("node",pid=1234,fd=21))
LISTEN 0      128          0.0.0.0:22         0.0.0.0:*    users:(("sshd",pid=800,fd=3))
LISTEN 0      128          0.0.0.0:3000       0.0.0.0:*
`;

test('netstat: only LISTENING sockets on the requested port', () => {
  const got = parseNetstat(NETSTAT, 3000);
  assert.deepEqual(got, [
    { pid: 1234, name: '', proto: 'TCP', address: '0.0.0.0:3000' },
    { pid: 1234, name: '', proto: 'TCP', address: '[::]:3000' },
  ]);
});

test('netstat: empty when the port is only in ESTABLISHED/TIME_WAIT', () => {
  assert.equal(parseNetstat(NETSTAT, 55000).length, 0);
  assert.equal(parseNetstat(NETSTAT, 4000).length, 0);
});

test('lsof: collapses duplicate v4/v6 rows for the same pid + address', () => {
  assert.deepEqual(parseLsof(LSOF, 3000), [
    { pid: 1234, name: 'node', proto: 'TCP', address: '*:3000' },
  ]);
});

test('lsof: ignores other ports', () => {
  assert.deepEqual(parseLsof(LSOF, 9999), [{ pid: 5678, name: 'python3', proto: 'TCP', address: '*:9999' }]);
});

test('ss: extracts pid + name, tolerates missing privileges', () => {
  const got = parseSs(SS, 3000);
  assert.deepEqual(got, [
    { pid: 1234, name: 'node', proto: 'TCP', address: '0.0.0.0:3000' },
    { pid: 1234, name: 'node', proto: 'TCP', address: '[::]:3000' },
    { pid: null, name: '', proto: 'TCP', address: '0.0.0.0:3000' },
  ]);
});

test('live probe: a free port returns an empty list', async () => {
  assert.deepEqual(await findListeners(1), []);
});
