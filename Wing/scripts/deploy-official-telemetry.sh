#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# 白鹭官网（www.egret.com）Wing 桌面版统计接收服务一键部署脚本（Linux + systemd + Nginx）
#
# 用法：
#   将本脚本与 official-telemetry-server.mjs 放到官网服务器同一目录下，执行：
#     sudo bash deploy-official-telemetry.sh
#
# 可选环境变量覆盖：
#   INSTALL_DIR=/opt/egret-telemetry
#   DATA_DIR=/var/lib/egret-telemetry
#   PORT=4790
#   NODE_BIN=/usr/local/bin/node

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_SRC="${SCRIPT_DIR}/official-telemetry-server.mjs"

INSTALL_DIR="${INSTALL_DIR:-/opt/egret-telemetry}"
DATA_DIR="${DATA_DIR:-/var/lib/egret-telemetry}"
ENV_FILE="${ENV_FILE:-/etc/egret-telemetry.env}"
SERVICE_FILE="/etc/systemd/system/egret-telemetry.service"
CLI_WRAPPER="/usr/local/bin/egret-wing-stats"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-4790}"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "❌ 请使用 root 或 sudo 运行本部署脚本：sudo bash deploy-official-telemetry.sh" >&2
  exit 1
fi

if [[ ! -f "${SERVER_SRC}" ]]; then
  echo "❌ 未在同目录找到 official-telemetry-server.mjs（当前目录：${SCRIPT_DIR}）" >&2
  echo "   请将 official-telemetry-server.mjs 与 deploy-official-telemetry.sh 放在同一目录后再执行。" >&2
  exit 1
fi

# 自动探测可用的 Node.js 可执行文件（兼容系统路径、/usr/local、nvm、fnm）
detect_node() {
  if [[ -n "${NODE_BIN:-}" && -x "${NODE_BIN}" ]]; then
    echo "${NODE_BIN}"
    return 0
  fi
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  for candidate in \
    /usr/local/bin/node \
    /usr/bin/node \
    /root/.nvm/versions/node/*/bin/node \
    /home/*/.nvm/versions/node/*/bin/node \
    /root/.local/share/fnm/node-versions/*/installation/bin/node; do
    if [[ -x "${candidate}" ]]; then
      echo "${candidate}"
      return 0
    fi
  done
  return 1
}

RESOLVED_NODE="$(detect_node || true)"
if [[ -z "${RESOLVED_NODE}" ]]; then
  echo "❌ 未检测到 Node.js（需 Node.js 16+）。可通过 NODE_BIN=/path/to/node 指定路径。" >&2
  exit 1
fi

NODE_MAJOR="$("${RESOLVED_NODE}" -p "process.versions.node.split('.')[0]")"
if [[ "${NODE_MAJOR}" -lt 16 ]]; then
  echo "❌ 当前 Node.js 版本过低（$("${RESOLVED_NODE}" -v)），请使用 Node.js 16 或更高版本。" >&2
  exit 1
fi

# 共用服务器安全检查：若目标端口已被非本服务的其他进程占用，立即终止以免冲突
if ! systemctl is-active --quiet egret-telemetry 2>/dev/null; then
  PORT_BUSY="$("${RESOLVED_NODE}" -e "
    const net = require('node:net');
    const s = net.createServer();
    s.once('error', () => { console.log('busy'); process.exit(0); });
    s.listen(${PORT}, '${HOST}', () => s.close(() => process.exit(0)));
  ")"
  if [[ "${PORT_BUSY}" == "busy" ]]; then
    echo "❌ 端口 ${HOST}:${PORT} 已被服务器上其他服务占用！请指定其他空闲端口，例如：sudo PORT=14790 bash deploy-official-telemetry.sh" >&2
    exit 1
  fi
fi

echo "🚀 [1/5] 准备安装目录与数据目录..."
mkdir -p "${INSTALL_DIR}" "${DATA_DIR}"
chmod 755 "${INSTALL_DIR}"
chmod 700 "${DATA_DIR}"
cp -f "${SERVER_SRC}" "${INSTALL_DIR}/official-telemetry-server.mjs"
chmod 755 "${INSTALL_DIR}/official-telemetry-server.mjs"

echo "🔑 [2/5] 配置环境变量与管理访问密钥 (${ENV_FILE})..."
if [[ -f "${ENV_FILE}" ]] && grep -q '^EGRET_TELEMETRY_TOKEN=' "${ENV_FILE}"; then
  EXISTING_TOKEN="$(grep '^EGRET_TELEMETRY_TOKEN=' "${ENV_FILE}" | head -n1 | cut -d'=' -f2-)"
  ADMIN_TOKEN="${EGRET_TELEMETRY_TOKEN:-${EXISTING_TOKEN}}"
else
  ADMIN_TOKEN="${EGRET_TELEMETRY_TOKEN:-$("${RESOLVED_NODE}" -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))")}"
fi

cat > "${ENV_FILE}" <<EOF
EGRET_TELEMETRY_HOST=${HOST}
EGRET_TELEMETRY_PORT=${PORT}
EGRET_TELEMETRY_DATA_DIR=${DATA_DIR}
EGRET_TELEMETRY_TOKEN=${ADMIN_TOKEN}
EGRET_TELEMETRY_RATE_LIMIT=60
EOF
chmod 600 "${ENV_FILE}"

echo "⚙️  [3/5] 注册并启动 systemd 守护服务 (egret-telemetry.service)..."
cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=Egret Wing Desktop Telemetry Receiver (egret.com)
After=network.target

[Service]
Type=simple
EnvironmentFile=${ENV_FILE}
ExecStart=${RESOLVED_NODE} ${INSTALL_DIR}/official-telemetry-server.mjs
WorkingDirectory=${INSTALL_DIR}
Restart=always
RestartSec=2
NoNewPrivileges=true
Nice=10
MemoryMax=128M
CPUQuota=20%

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable egret-telemetry >/dev/null
systemctl restart egret-telemetry

echo "🛠️  [4/5] 安装命令行快捷查询工具 (${CLI_WRAPPER})..."
cat > "${CLI_WRAPPER}" <<EOF
#!/usr/bin/env bash
DAYS="\${1:-10}"
shift || true
exec "${RESOLVED_NODE}" "${INSTALL_DIR}/official-telemetry-server.mjs" --report --data-dir="${DATA_DIR}" --days="\${DAYS}" "\$@"
EOF
chmod 755 "${CLI_WRAPPER}"

echo "🩺 [5/5] 执行本地健康探针与统计接口自检..."
HEALTH_OK=0
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://${HOST}:${PORT}/api/wing/telemetry/health" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 0.3
done

if [[ "${HEALTH_OK}" -ne 1 ]]; then
  echo "❌ 服务启动自检未通过，请查看日志：journalctl -u egret-telemetry -n 50 --no-pager" >&2
  exit 1
fi

curl -fsS -H "Authorization: Bearer ${ADMIN_TOKEN}" "http://${HOST}:${PORT}/api/wing/telemetry/stats?days=10&format=text" >/dev/null

cat <<EOF

====================================================================
✅ Wing 桌面统计接收服务已在官网服务器本机就绪 (${HOST}:${PORT})
   Node 运行时 : ${RESOLVED_NODE} ($("${RESOLVED_NODE}" -v))
   数据目录    : ${DATA_DIR}
   配置文件    : ${ENV_FILE}
====================================================================

👉 最后一步：请将以下反向代理片段加入 www.egret.com 的 Nginx server { ... } 配置块中，
   然后执行 sudo nginx -t && sudo systemctl reload nginx ：

    location /api/wing/telemetry {
        proxy_pass http://${HOST}:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        client_max_body_size 4k;
    }

📊 日常查看统计数据的两种方式：
1. 登录服务器直接输入快捷命令：
   egret-wing-stats        # 查看近 10 天中文统计报表
   egret-wing-stats 30     # 查看近 30 天中文统计报表

2. 在任意电脑远程通过 HTTPS 查看：
   curl -H "Authorization: Bearer ${ADMIN_TOKEN}" "https://www.egret.com/api/wing/telemetry/stats?days=10&format=text"
====================================================================
EOF
