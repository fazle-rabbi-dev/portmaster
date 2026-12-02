# portmaster

![Vibe-Coded](https://img.shields.io/badge/Pure-vibe%20coded-FFD60A?style=for-the-badge&labelColor=222)

Check whether a TCP port is free. If it is taken, show the PID/process holding it and let you kill it from an arrow-key menu.

```
$ portmaster 3000
portmaster 3000  ✖ in use  1 process, 1 socket

PID    PROCESS   PROTO  ADDRESS
1234   node.exe  TCP    0.0.0.0:3000

What do you want to do?
  ❯ Kill PID 1234 (node.exe)
    Exit
  ↑/↓ move · enter select · esc cancel
✔ PID 1234 (node.exe): process terminated

✔ Port 3000 is now free
```

Free port:

```
$ portmaster 3000
portmaster 3000  ✔ port is free
```

## Requirements

Node.js >= 18. No dependencies.

## Setup

```bash
cd portmaster
bun link          # exposes the `portmaster` command globally
```

Without linking:

```bash
node bin/portmaster.js 3000
```

## Usage

```bash
portmaster <port>      # inspect (and optionally kill)
portmaster --help
portmaster --version
```

Menu keys: `↑`/`↓` (or `k`/`j`) move, `enter` select, `1`-`9` jump, `esc`/`q` cancel, `ctrl+c` exit.

Exit codes: `0` port free or handled, `1` port in use / failed / cancelled, `2` bad usage. Useful in scripts:

```bash
if node bin/portmaster.js 3000 >/dev/null 2>&1; then
  echo "port is free"
fi
```

When stdin is not a TTY (CI, pipes) the tool prints the table and skips the menu.

## How it detects processes

| OS      | Detection                        | Kill                          |
| ------- | -------------------------------- | ----------------------------- |
| Windows | `netstat -ano -p TCP` + `tasklist` | `taskkill /PID <pid> /T`, then `/F` if Windows refuses a soft kill |
| Linux   | `ss -lntp` (falls back to `lsof`)  | `SIGTERM`, then offer `SIGKILL` |
| macOS   | `lsof -nP -iTCP:<port> -sTCP:LISTEN` | `SIGTERM`, then offer `SIGKILL` |

Only TCP sockets in the LISTENING state count as "in use".

Killing a process owned by another user needs elevated rights: `sudo portmaster 3000` on Unix, an Administrator shell on Windows.

## Tests

```bash
bun test        # or: node --test
```
