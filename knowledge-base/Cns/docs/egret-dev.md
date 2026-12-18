# 推进游戏时钟并保持本地开发会话

[English](../../en/docs/egret-dev.md) | 简体中文

准备一个可信、自包含的本地游戏，入口为 `index.html`。以下示例在引擎仓库中运行，游戏放在 `game/`，请将 Playwright 路径换成可信安装的实际路径。第一条命令执行验证脚本，第二条开启会话。

```sh
node tools/egret.mjs verify game/index.html --play game/play.mjs --playwright /trusted/playwright/index.mjs
node tools/egret.mjs dev game --playwright /trusted/playwright/index.mjs
```

## 在脚本中推进时间

将以下示例保存为 `game/play.mjs`。使用新版引擎副本且装有 Playwright 的游戏，也可以在自己的目录运行 `node vendor/egret.mjs verify --play play.mjs`。

```js
export const fixedClock = true;

export default async function play(player) {
  await player.hold('right');
  try {
    await player.advance(0.25);
  } finally {
    await player.letGo('right');
  }
  await player.picture('moved');
}
```

- 普通验证的盲测阶段沿用真实时间。启用 `fixedClock` 后，脚本复测会在新浏览器上下文中先安装并暂停 Playwright 页面时钟，再打开游戏。启动检查会推进页面时钟，观察真实的帧回调和绘制。脚本从**通过启动检查后**开始执行。只执行脚本时，页面加载起时钟就处于暂停状态。报告中 `checks.played.clock` 为 `playwright-fixed`。脚本启动报告中的 `sampleMs` 是统计回调所用的页面时间，`elapsedMs` 与超时判断仍按真实时间计算。
- `advance(seconds)` 接受 0.001 到 60 之间的有限数值，依次执行期间到期的定时器和动画帧回调，保留不足一毫秒的舍入余量。推进 60 次 1/60 秒合计 1000 毫秒。游戏仍自行决定暂停、时间倍率、模拟和绘制，指定时长不保证固定帧数。
- `wait(seconds)` 仍按真实时间等待。输入延迟和 `until` 也沿用真实时间。要让按键跨过一段模拟时间，依次使用 `hold`、`advance`、`letGo`。未启用固定时钟时，调用 `advance` 会被拒绝。多屏验证维持原有的真实时间行为。
- 随机数、资源加载完成、网络、音频和 GPU 执行仍有各自的时序。固定时钟本身不能保证游戏结果完全相同。虚拟时钟采样不能证明硬件性能。静音游戏可能通过脚本检查，同时未通过声音检查。

## 通过标准输入控制一个游戏

`dev` 需要引擎仓库，参见[命令发现](engine-command-line.md)。省略目录时使用当前工作目录，子目录用正斜杠分隔。只有启动者能指定目录和可信的可执行代码。省略 `--playwright` 时从引擎仓库解析 Playwright。启动时可用 `EGRET_DEV_CHROMIUM` 指定已安装的无头 Chromium 可执行文件。

等待第一行 JSON 返回 `ok: true` 和 `protocol: "jsonl"`，表示入口已加载。用 `inspect` 查看游戏是否就绪和已有错误。每行发送一个 JSON 对象，换行符 LF 前最多 4096 字节。每个请求按顺序对应一行响应。例如，画布宽高大于 40 和 25 个 CSS 像素时，可逐行发送下列请求并读取响应。

```jsonl
{"op":"inspect"}
{"op":"input","action":"hold","key":"right"}
{"op":"advance","seconds":0.25}
{"op":"input","action":"letGo","key":"right"}
{"op":"input","action":"tap","x":40,"y":25}
{"op":"screenshot"}
{"op":"reload"}
{"op":"stop"}
```

| 操作 | 约定 |
| --- | --- |
| `inspect` | 返回 `elapsedMs`、帧回调计数、画布数、`ready`、`state`、警告码、近期错误和 `graphics` 中最近观察到的画布丢失或恢复事件。游戏可通过 `window.egretGame.state` 或 `window.state` 提供普通数据。快照限制深度、条目和字符串长度。 |
| `advance` | 与固定时钟验证脚本共用秒数范围和驱动，累计时间见 `elapsedMs`。 |
| `input` | `key`、`hold`、`letGo` 接受 `key`，可传单个英文字母、数字、left、right、up、down、space、enter、escape 或 shift。`tap`、`move`、`press` 接受相对于最大画布的 CSS 像素坐标 `x` 和 `y`，点必须同时位于画布和视口内。`release` 无需坐标。 |
| `screenshot` | `png` 返回以 base64 编码的 960 × 640 PNG。保存位置由客户端决定。 |
| `reload` | 在同一浏览器的新隔离上下文中重新读取固定入口，清空输入、存储、错误和累计时间。遇到 `PAGE_UNAVAILABLE` 时可修复游戏并重新加载。浏览器断开后需要重启命令。 |
| `stop` | 结束会话。停止、输入结束和中断都会释放浏览器及本地监听端口。 |

服务只监听 IPv4 回环地址的临时端口，每个游戏请求都须携带会话专用请求头。只提供选定工程内不超过 64 MiB 的普通网页资源。限制链接、隐藏路径、目录穿越、其他来源、WebSocket、工作线程、下载及后续导航。请求无法切换工程、提交页面代码或指定输出路径。非法请求返回 `INVALID_REQUEST` 或 `OUTSIDE_CANVAS`。回复中的字符串（包括错误文本和 `state`）若形似主机路径、URL 或百分号转义，会整体替换为 `[redacted]`，即含有反斜杠、不在两个数字之间的斜杠，或后面不是空格的盘符加冒号。`Score: 120`、`Wave 2/5` 和 `TypeError: ...` 这类文本会保留。游戏状态和截图中不要放入机密信息。仅运行可信工程和脚本。

本机复验时，将 `EGRET_TEST_PLAYWRIGHT` 指向 Playwright 的 `index.mjs` 绝对路径，运行 `node --test tests/cli/egret-dev.test.mjs`。未设置时跳过浏览器用例。测试自建本地画布游戏，覆盖输入、时钟、错误隔离、文件更新、恢复和退出。设备丢失和真机硬件需另行验证。
