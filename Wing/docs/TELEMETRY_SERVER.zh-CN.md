# 白鹭官网（egret.com）Wing 桌面版统计接收服务部署说明

Wing 桌面版（Windows / macOS / Linux 桌面客户端，`EGRET_WING_DESKTOP_SHELL=1`）在**创建项目**与**发布构建（打包输出）**两个环节会异步发送一条约 280 字节的统计请求至 `https://www.egret.com/api/wing/telemetry`。

- **采集与归属口径**：
  - **独立用户严格去重**：通过持久化与本机指纹派生的稳定 `userId` 去重（覆盖安装、热更新或重装不会重复计数），每位独立用户的**创建项目明细**与**发布构建平台明细**均精确归属到该用户。
  - **客户端操作系统版本与真实 IP**：上报完整的操作系统名称与版本号（如 `Windows 11 Home China 10.0.26300`、`macOS 15.2`、`Ubuntu 24.04 LTS` 及架构 `x64`/`arm64`），并由官网接收端通过连接/Nginx 反代记录真实客户端 `ip` 及历史使用 IP 列表。
  - **零业务代码泄露与非阻塞保障**：不上报用户的项目标题、本地路径、代码、提示词或密钥；断网或官网维护时 3 秒超时静默忽略，零阻塞。
- **用户侧本地开关**：设置环境变量 `EGRET_WING_TELEMETRY=0` 或在 `~/.egret-wing/telemetry.json` 中将 `"enabled"` 设为 `false` 即可关闭上报。

---

## 1. 一键脚本部署（推荐）

只需将以下 **2 个文件** 上传到 `www.egret.com` 服务器的任意同一目录（例如 `/tmp/`）：
- [official-telemetry-server.mjs](../scripts/official-telemetry-server.mjs)（单文件零依赖接收与报表程序）
- [deploy-official-telemetry.sh](../scripts/deploy-official-telemetry.sh)（Linux 一键部署脚本）

然后在服务器上执行一条命令：

```bash
sudo bash deploy-official-telemetry.sh
```

---

## 2. 配置官网 Nginx 反向代理（传递真实客户端 IP）

脚本跑完后，把下面 8 行 `location` 块粘贴进 `www.egret.com` 的 Nginx `server { ... }` 站点配置中（`X-Real-IP` 与 `X-Forwarded-For` 用于向接收端传递真实用户公网 IP）：

```nginx
location /api/wing/telemetry {
    proxy_pass http://127.0.0.1:4790;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    client_max_body_size 4k;
}
```

重载 Nginx 即刻生效：

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 3. 日常查看统计数据与单用户归属明细

### 方式一：登录服务器一行命令直出中文报表

```bash
egret-wing-stats                        # 查看近 10 天全局汇总 + 每位独立用户的 OS/IP/创建/发布归属明细
egret-wing-stats 30                     # 查看近 30 天报表
egret-wing-stats 30 --user=550e8400     # 按 userId（支持前缀匹配）单独查看某位用户的详细行为
egret-wing-stats 10 --json              # 输出包含完整 users 归属数组的结构化 JSON
```

### 方式二：在本地电脑随时通过 HTTPS 远程查看

```bash
# 纯文本中文看板（含全局统计 + 独立用户归属明细 + 逐日趋势）
curl -H "Authorization: Bearer 你的密钥" "https://www.egret.com/api/wing/telemetry/stats?days=10&format=text"

# 按 userId 前缀查看特定用户的完整事件时间线（JSON）
curl -H "Authorization: Bearer 你的密钥" "https://www.egret.com/api/wing/telemetry/stats?days=30&user=550e8400"
```
