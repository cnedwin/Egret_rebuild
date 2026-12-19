# Egret Official Website (`egret.com`) — Wing Desktop Telemetry Receiver Deployment Guide

The Egret Wing Desktop Edition (Windows / macOS / Linux desktop shell with `EGRET_WING_DESKTOP_SHELL=1`) sends an asynchronous, ~280-byte ping to `https://www.egret.com/api/wing/telemetry` at two lifecycle moments: **Project Creation** and **Package / Export Output**.

- **Attribution & Deduplication**:
  - **Strict Unique User Deduplication**: Uses a persistent, machine-derived stable `userId` so reinstalls or OTA updates are never double-counted, and attributes every **project creation** and **package/export build** directly to that user.
  - **OS Version & Client IP**: Reports OS name and exact version/build (`osName`, `osVersion`, `osRelease`, `platform`, `arch`) and records the client's IP address via Nginx `X-Forwarded-For` / `X-Real-IP`.
  - **Non-Blocking & Safe**: Never collects project titles, local paths, prompts, source code, or credentials; 3-second timeout silently ignores offline or network errors.
- **Local Opt-Out**: Set `EGRET_WING_TELEMETRY=0` or set `"enabled": false` in `~/.egret-wing/telemetry.json`.

---

## 1. One-Command Automated Deployment (Recommended)

Upload the following **2 files** to the same directory on the `www.egret.com` Linux server (e.g., `/tmp/`):
- [official-telemetry-server.mjs](../scripts/official-telemetry-server.mjs)
- [deploy-official-telemetry.sh](../scripts/deploy-official-telemetry.sh)

Run:

```bash
sudo bash deploy-official-telemetry.sh
```

---

## 2. Configure Nginx Reverse Proxy on `www.egret.com`

Add the following `location` block inside the `www.egret.com` Nginx `server { ... }` block so real client IPs reach the receiver:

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

Reload Nginx:

```bash
sudo nginx -t && sudo systemctl reload nginx
```

---

## 3. Query Telemetry Reports & Per-User Attribution

### Option A: Server Shortcut Command

```bash
egret-wing-stats                        # 10-day summary + per-user OS/IP/create/export breakdown
egret-wing-stats 30                     # 30-day summary
egret-wing-stats 30 --user=550e8400     # Drill down into a specific user by userId prefix
egret-wing-stats 10 --json              # Full JSON output including per-user attribution array
```

### Option B: Remote HTTPS Endpoint

```bash
# Plain-text summary board with per-user attribution
curl -H "Authorization: Bearer YOUR_TOKEN" "https://www.egret.com/api/wing/telemetry/stats?days=10&format=text"

# Drill down into a single user's profile and timeline (JSON)
curl -H "Authorization: Bearer YOUR_TOKEN" "https://www.egret.com/api/wing/telemetry/stats?days=30&user=550e8400"
```
