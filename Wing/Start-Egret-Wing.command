#!/bin/bash
# SPDX-License-Identifier: Apache-2.0
set -eu
origin=$PWD
cd -P -- "$(/usr/bin/dirname "$0")"

# Finder need not load the interactive shell's PATH. Never source a shell profile or install tools.
version=26.7.0
home=${HOME:-}
IFS=: read -r -a dirs <<< "${PATH:-/usr/bin:/bin}"
dirs+=("$home/.nvm/versions/node/v$version/bin" "$home/.volta/tools/image/node/$version/bin"
  "$home/.local/share/fnm/node-versions/v$version/installation/bin" "$home/.local/share/mise/installs/node/$version/bin"
  "$home/.asdf/installs/nodejs/$version/bin" /opt/homebrew/opt/node@26/bin /usr/local/opt/node@26/bin
  /opt/homebrew/bin /usr/local/bin "$home/.local/bin" "$home/.cargo/bin" /usr/bin /bin /usr/sbin /sbin)
PATH=''
node=''
for dir in "${dirs[@]}"; do
  [[ "$dir" == /* && "$dir" != "$PWD" && "$dir" != "$PWD"/* && -d "$dir" ]] || continue
  PATH="${PATH:+$PATH:}$dir"
done
IFS=: read -r -a candidates <<< "$PATH"
if [[ -n "${EGRET_WING_NODE:-}" ]]; then
  candidates=("${EGRET_WING_NODE%/*}")
fi
for dir in "${candidates[@]}"; do
  exe=${EGRET_WING_NODE:-$dir/node}
  [[ "$exe" == /* && -f "$exe" && -x "$exe" ]] || continue
  if [[ "$("$exe" --version 2>/dev/null)" == "v$version" ]]; then
    node=$exe
    break
  fi
done
if [[ -z "$node" ]]; then
  echo "请先安装 Node.js $version，或将 EGRET_WING_NODE 设为该版本 node 的绝对路径。" >&2
  exit 1
fi
export PATH="${node%/*}:$PATH"
if [[ ! -f bin/egret-wing.mjs || ! -f package.json ]]; then
  echo '请先解压完整的 Wing 源码目录。' >&2
  exit 1
fi
if ! "$node" -e '
  const names = Object.keys(require("./package.json").dependencies);
  if (process.argv[1] !== "mobile" && !require("node:fs").existsSync("dist/index.html"))
    names.push("vite", "@vitejs/plugin-react");
  for (const name of names) require.resolve(name);
' -- "${1:-}" 2>/dev/null; then
  echo 'Wing 依赖不完整。请在 Wing 目录执行 npm ci --ignore-scripts 后重试。' >&2
  exit 1
fi
if [[ "${1:-}" == mobile ]]; then
  entry="$PWD/bin/egret-wing.mjs"
  cd -- "$origin"
  exec "$node" "$entry" "$@"
fi

if [[ ! -f dist/index.html && ! -f ../third-party/robust-predicates-3.0.3.LICENSE &&
      ! -f public/vendor/egret/LICENSE && ! -f vendor/egret2d/LICENSE ]]; then
  echo '缺少引擎许可文件。请解压完整的白鹭引擎源码，保留 Wing 的上级目录。' >&2
  exit 1
fi

# Desktop OTA switches exit cleanly. Keep the original port and browser window.
export EGRET_WING_DESKTOP_SHELL=1 EGRET_WING_BASE_DIR="$PWD"
exec "$node" - "$@" <<'WATCHDOG'
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
let child, stopping = false, rapid = 0;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopping = true;
    child?.kill(signal);
  });
}
function start(args, restarts) {
  const since = Date.now();
  let port;
  process.env.EGRET_WING_WATCHDOG_RESTARTS = String(restarts);
  child = spawn(process.execPath, ['bin/egret-wing.mjs', ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.pipe(process.stdout, { end: false });
  createInterface({ input: child.stdout }).on('line', line => {
    const match = /http:\/\/127\.0\.0\.1:(\d+)\s*$/.exec(line);
    if (match && !port) port = match[1];
  });
  child.on('error', () => console.error('无法启动 Wing。请检查 Node.js 和文件权限。'));
  child.on('close', (code, signal) => {
    if (stopping) return;
    if (signal || code !== 0 || !port) {
      console.error('Wing 已停止。请检查上方错误、端口占用及依赖，修复后重新打开。');
      process.exitCode = code > 0 ? code : 1;
      return;
    }
    rapid = Date.now() - since < 10000 ? rapid + 1 : 0;
    if (rapid > 2) {
      console.error('Wing 连续快速退出，已停止自动重启。请检查热更新和启动日志。');
      process.exitCode = 1;
      return;
    }
    start(['--no-open', '--port=' + port], restarts + 1);
  });
}
start(process.argv.slice(2), 0);
WATCHDOG
