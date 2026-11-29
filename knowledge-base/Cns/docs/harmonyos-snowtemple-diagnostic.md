# 《风雪山神庙》HarmonyOS 完整玩法真机诊断

[English](../../en/docs/harmonyos-snowtemple-diagnostic.md)

这是对[正式游戏入口的触屏、前后台和续档真机验证](harmonyos-snowtemple-device.md)的补充，不取代正式入口验证。2026-11-30 使用引擎提交 `a462cbce` 和[游戏固定源码版本 `8b7db2a3`](https://github.com/cnedwin/PortedGamesEgret/tree/8b7db2a36a58499020aa93fe11bbedb29f96dffe/SnowTemple)，生成独立 ARM64 开发签名诊断 HAP（版号 24、34,880,233 字节），在 HarmonyOS 7.0.0.111 的华为 Pura 70 Ultra 实体手机上运行。

使用原游戏确定性的测试玩家，以种子 4 按正式游戏相同的逻辑触屏接口操作。测试玩家不直接指定生命值、不修改规则、不绕过菜单，也不直接改写存档进度。诊断游戏隔离自己的存档，路线进行中不需要外部触点操作。

| 玩法 | 实际结果 |
| --- | --- |
| 第一重章节 | 草料场两拨、山门、陆谦两阶段，首领生命归零，评第乙，解锁第二重 |
| 第二重章节 | 草料场两拨、山门、陆谦两阶段，首领生命归零，评第甲，解锁第三重 |
| 再战陆谦 | 保留原先第二重习得的配置，两阶段击败首领，不增加评第或解锁进度 |
| 守草料场 | 守到第 10 拨，败局结束，最高记录为第 10 拨 |

应用记录 28 个里程碑、28,073 次玩法推进、30,298 次场景捕获，8,596 对逻辑触点按下和松开、11,160 次移动，没有取消触点或外部人工注入触点。应用就绪到终态记录的间隔为 515,966 ms（8 分 35.966 秒），包含为截图保留的停留，不能当作 FPS 或 GPU 帧时指标。独立终态截图显示「**守到第10拨**」，游戏内计时 245 秒、击倒 52 人。

明确隔离的本地诊断应用通过现有私有存档 API 写入自己的验收记录。仅诊断构建的观测器在写入成功后，将该终态记录分为 32 块有界 UTF-8 十六进制日志；不包含在正式包内，也不读取应用私有文件。对选定应用日志独立重组，核对字节数和 FNV-1a 值，两次导出的 JSON 字节完全一致。运行既有 `check-full-playtest.mjs` 检查通过，包括两重的两阶段首领战、再战保持原配置且进度不变、守场挑战及触点成对结束。[完整去标识结果、源码与产物指纹](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/harmonyos-snowtemple-playtest-v24.json)

复跑同一玩法诊断时，先按照[鸿蒙对白准备指南](harmonyos-snowtemple-audio.md)准备实际游戏。使用原测试玩家生成**独立**验收工程：

```sh
node runtime-sdk/examples/snowtemple/prepare-full-playtest.mjs /path/to/prepared-normal-game /path/to/SnowTemple /path/to/new-qa-game
node runtime-sdk/harmonyos/prepare.mjs --project /path/to/new-qa-game --esbuild /path/to/esbuild --out /path/to/new-harmony-qa
```

使用开发签名和官方工具链构建，在已获授权的设备上安装诊断包，让游戏按正常游戏时钟完成路线。诊断工程自身的验收记录名为 `snow-temple-device-playtest`；仅通过本地开发专用的观测入口导出该明确的测试值，不改变应用沙箱权限。拿到终态 JSON 后使用现有检查器：

```sh
node runtime-sdk/examples/snowtemple/check-full-playtest.mjs /path/to/terminal-receipt.json
```

两重章节与守场挑战的诊断通过，不代表真人操作、实体多指、强制设备丢失、原生资源计数、实体声音听测、功耗温控、网页高画质全部特效对齐或其他机型的验收。正式生产入口保持不含测试玩家和验收观测器。
