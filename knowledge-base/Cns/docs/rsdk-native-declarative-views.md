# 原生声明式视图

[English](../../en/docs/rsdk-native-declarative-views.md) | 简体中文

RSDK 和 Play 可共用真实的作者 UI 描述，无需模拟 DOM 或另建一套游戏界面系统。现有视图规划、绘制、绑定、语义树、焦点、模态及滚动控制具有同一个宿主无关所有者。浏览器保持既有 `game.show` 和 `@egret/engine/web/view` API 与函数／对象身份。既有 `@egret/engine/ui` 运行时 import map 入口提供冻结的组合兼容接口，旧直连 ESM Play 游戏无需新增映射。可选共享入口 `@egret/engine/ui/view` 和 `/ui/view-session` 使原生宿主不依赖 BrowserPlay。

## 共享游戏用法

显式声明能力；它依赖现有资源、输入、UI、整段文字栅格服务及实际图片解码。导出器报告目标源码能力，`openSharedGame` 在启动业务前核对实际宿主。

```js
import { defineSharedGame, openSharedGame } from '@egret/native-game';

const definition = defineSharedGame({
  width: 720, height: 480,
  requires: ['ui', 'ui.text', 'ui.views', 'assets', 'input.touch'],
  create({ views }) {
    const count = { value: 0 };
    const market = views.show({ root: {
      type: 'panel', width: 300, height: 160, layout: 'column', scroll: 'vertical',
      children: [{ type: 'button', name: 'buy', width: 260, height: 42, text: '购买 Buy' }]
    } }, { state: count, bind: {
      buy: { text: s => '购买 Buy ' + s.value, tap: () => { count.value++; } }
    } });
    return { close() { market.close(); } };
  }
});
export const openGame = (host, options) => openSharedGame(definition, host, options);
```

声明式视图保留既有面板、文字、按钮、开关、进度条及图像类型、动态绑定、具名行替换、滚动位置／焦点、裁剪后的命中与语义范围和模态焦点归还。起于视图交互子树或活跃模态的触点一直由该视图持有直至结束，其余完整触点继续交给游戏逻辑。手势取消、暂停、视口变化和 Scope 释放延续已有所有权规则。直接宿主也提供逻辑滚轮、手柄、键盘适配方法和可选编辑器工厂；物理键盘、手柄、原生编辑及操作系统无障碍接通取决于实际平台。逻辑语义对象不等同于读屏朗读结果。

## 纹理所有权、文字及取消

短标签复用已有原生打包式不可变文字图集。隐藏或完全裁掉的标签暂停栅格所有权，不删除语义定义。富文本只读段落采用平台整段栅格的真实结果，仅发布实际捕获的来源并共享图像页表。准入有界原生段落提供器的单字体族 LTR 请求；双向文字／光标几何、不受限字体回退及字体集仍属独立契约。图像复用资源租约、声明的相对路径、有界分块读取及宿主解码。被替代或已关闭的节点不能回挂迟到内容。浏览器解码兼容引擎结构化取消信号，关闭迟到的 ImageBitmap，并使用与自身测量一致的字母基线 ascent 绘制，而非 Canvas em-box 顶边。

启用 `ui.views` 后，工程／HUD 槽位为 1–191、自有原生视图图像／段落 192–223，既有短文字图集为 224–255。图像和段落共享 24 MiB 预算；文字图集最多 16 个活跃页及暂存余量。World3D 页表仍需使用不重叠槽位，接纳的每一页表中来源身份唯一，冲突在发布前拒绝。未启用视图的旧工程保留原有 255 页命名空间与行为。视图关闭、页回收及捕获重试不会把业务推进到下一帧。

## 复现与实测证据

自制 [native-market-views](../../../runtime-sdk/examples/native-market-views/project.json) 示例不使用商业游戏素材，包含 48 个独立同时可见标签、双语富段落、图片、双列滚动集市、购买、页签及模态详情。复用既有共用游戏浏览器导出器：

```text
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project runtime-sdk/examples/native-market-views --esbuild <pinned-esbuild-module> --out <new-directory>
```

通过本地 HTTP 服务访问新目录，选择 `?backend=webgl2` 或 `?backend=webgpu` 后点 Open。依次操作集市 → 购买 → 滚动 → 装备 → 下一波 → 关闭模态 → 关闭并重开。原生导出器接纳同一工程声明；各平台的构建与签名见[可移植原生打包指南](native-portable-project.md)。

之前 Fold7 Android 17 的直接宿主 Release 夹具（并非后续公开样板入口）实跑八个状态，密集界面 49 个标签、集市 77 个、详情 79 个。初始三个驻留页包括文字、段落和图像，进入集市后段落／图像页回收，详情新增四个段落页，关闭后释放五个页（含模态自身文字页）并保留八个页。切后台恢复后上下文计数从一增至二，保留购买（价格 6、次数 1）、装备页签、滚动及焦点。后续公开示例签名 APK 复用同一 EGR7 AAR 与完全相同的公开工程字节。Fold7 独立走完密集／集市／购买／滚动／装备／详情／关闭模态／切后台恢复八个状态，分别报告 49／77／79 个标签，关闭模态段落页 4→0，恢复后视口哈希完全相同。第一次全新进程重开因 ADB 诊断调用超时未完成，保留整批原始失败状态。同一已安装 APK 独立再次重开通过：新上下文渲染 162 帧后，密集界面为 49 个标签，文字／段落／图像各一页，价格 5、购买次数 0、货架页签。此为进程重开，不是进程内重建视图。较早鸿蒙直接夹具构建了未签名 HAP，并非真机验收。

最终公开样板在 Windows Edge 158.0.4370.45 上真实调用 RTX 5090 Laptop GPU（ANGLE D3D11 WebGL2、Nvidia Blackwell WebGPU）。每个后端八个阶段的注入触点验证均通过，无页面或控制台错误。初始和重开各报告 49 个标签以及一页文字、一页段落、一页图像；模态详情新增四页段落，关闭后回到零并归还 Next 焦点、保持滚动位置。保留前两次浏览器失败及后续文字顶部裁切反例；最终源码修复结构化取消并使 Canvas 绘制与所测 ascent 对齐。旧 25 项 Play import map 也在实际 Chromium 中导入构建模块，无需两个新 UI 别名。以上是有界功能和画面证据，不是性能基准或完整商业游戏验收。[绑定源码和包体的验收记录](../../../verification/devices/rsdk-native-declarative-views-20261130.json)。Apple／鸿蒙实体输入、平台无障碍、不受限文字及长时性能仍待验证。
