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

自制 [native-market-views](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/native-market-views/project.json) 示例不使用商业游戏素材，包含 48 个独立同时可见标签、双语富段落、图片、双列滚动集市、购买、页签及模态详情。复用既有共用游戏浏览器导出器：

```text
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project runtime-sdk/examples/native-market-views --esbuild <pinned-esbuild-module> --out <new-directory>
```

通过本地 HTTP 服务访问新目录，选择 `?backend=webgl2` 或 `?backend=webgpu` 后点 Open。依次操作集市 → 购买 → 滚动 → 装备 → 下一波 → 关闭模态 → 关闭并重开。原生导出器接纳同一工程声明；各平台的构建与签名见[可移植原生打包指南](native-portable-project.md)。

之前 Fold7 Android 17 的直接宿主 Release 夹具（并非后续公开样板入口）实跑八个状态，密集界面 49 个标签、集市 77 个、详情 79 个。初始三个驻留页包括文字、段落和图像，进入集市后段落／图像页回收，详情新增四个段落页，关闭后释放五个页（含模态自身文字页）并保留八个页。切后台恢复后上下文计数从一增至二，保留购买（价格 6、次数 1）、装备页签、滚动及焦点。后续公开示例签名 APK 复用同一 EGR7 AAR 与完全相同的公开工程字节。Fold7 独立走完密集／集市／购买／滚动／装备／详情／关闭模态／切后台恢复八个状态，分别报告 49／77／79 个标签，关闭模态段落页 4→0，恢复后视口哈希完全相同。第一次全新进程重开因 ADB 诊断调用超时未完成，保留整批原始失败状态。同一已安装 APK 独立再次重开通过：新上下文渲染 162 帧后，密集界面为 49 个标签，文字／段落／图像各一页，价格 5、购买次数 0、货架页签。此为进程重开，不是进程内重建视图。较早鸿蒙直接夹具构建了未签名 HAP，并非真机验收。

最终公开样板在 Windows Edge 158.0.4370.45 上真实调用 RTX 5090 Laptop GPU（ANGLE D3D11 WebGL2、Nvidia Blackwell WebGPU）。每个后端八个阶段的注入触点验证均通过，无页面或控制台错误。初始和重开各报告 49 个标签以及一页文字、一页段落、一页图像；模态详情新增四页段落，关闭后回到零并归还 Next 焦点、保持滚动位置。保留前两次浏览器失败及后续文字顶部裁切反例；最终源码修复结构化取消并使 Canvas 绘制与所测 ascent 对齐。旧 25 项 Play import map 也在实际 Chromium 中导入构建模块，无需两个新 UI 别名。以上是有界功能和画面证据，不是性能基准或完整商业游戏验收。[绑定源码和包体的验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-declarative-views-20261130.json)。Apple／鸿蒙实体输入、平台无障碍、不受限文字及长时性能仍待验证。

## 确认框及真实游戏来源界面

与 `ui.views` 一同声明独立 `ui.confirm` 能力后，可调用 `await views.confirm(message, { yes, no, title, skin, noColor, initialFocus: 'no' })`。默认初始焦点为 `yes`；需要谨慎的游戏操作可显式聚焦 `no`。确认框复用 Play 的同一纯布局、宿主整段文字真实测量及字素分段、实际模态焦点／滚动／输入会话，以及最多 32 个问题的有界 FIFO 队列。非法测量仅拒绝自己的轮次。重排先建立新确认框再关闭旧框，在新布局允许时保留焦点和滚动。游戏关闭时所有待答问题返回 false，旧确认框不能迟到挂回。旧能力配置拒绝该操作。原生屏幕描述仅有视图到逻辑舞台的缩放，并未提供独立 CSS／DP 投影；确认框只转换一次。固定原生逻辑屏幕方案并不证明实体触控尺寸。直接原生 UI 宿主通过 `allowConfirm: true` 启用。

真实来源路线补充而不替代自制样板。读取 [PortedGamesEgret c278063a](https://github.com/cnedwin/PortedGamesEgret/tree/c278063ab478378f4cd9bcfd83439e41910195ec) 并逐个核对 11 个源模块的 Git Blob 身份。私有适配使用哪吒闹海原集市构建器和业务规则，以及桃溪县令原详情构建器、未改的县城 UI 包装和原空地构建／操作函数切片，以宿主文字测量替代 DOM Canvas。本仓库未打包原游戏代码和美术。在 Windows RTX 实体 GPU 浏览器测试中，两个后端各跑通 9 个原集市状态（67 标签、单图集，锁定、购买、滚动 97 单位、刷新保留锁定商品、装备／详情、下一波；珍珠 120→101，标签释放至 0，再重开）。两个后端各跑通 5 个桃溪状态（112 标签、单图集，滚动约 415.67 单位并返回，执行原民居营建操作；钱 720→660、木 200→188，1 个营建任务，标签释放至 0 并重开）。同一原集市的出售路线在两个后端额外验证：购买第二件法宝（珍珠 120→105）、实际确认框默认取消焦点（显示模态后 70 标签）、取消时不改变状态，重新确认后执行原规则（剩 1 件法宝、珍珠 111，模态关闭回到 67 标签），重开恢复初始状态。采用浏览器注入输入而非真人。原集市／详情的裁剪 V8 Release APK 另行构建并签名，手机实测如取得另记。本证据不代表性能验收。[绑定来源的 Windows／构建记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-windows-20261130.json)。原拖放、占用地块建筑预览、完整游戏路线及真人／系统输入未包含在上述结论内。
## 拖放

与 `ui.views` 同时声明 `ui.dragAndDrop`。原生拖放复用既有路由后的 PointerInput，一个所有者只归属一个来源和触点。来源及目标为具有已声明命中区的命名视图显示部件；放置时目标仍须启用、可见、属于活跃模态层，并位于舞台及每级变换后的祖先裁剪内；多个目标重合时优先最内层可接受目标。松手到外部、取消、打开冲突模态、暂停、隐藏／移除来源或关闭游戏，均退出拖放而不触发放置。其它触点不得接管或松开原触点的拖放。原浏览器 `@egret/engine/web/gestures` 沿用既有根入口访问同一共享函数；原公开 `DragAndDrop` 契约保持不变，原生适配仅增加视图策略而不建立第二个输入路由。

```js
const drag = views.dragAndDrop();
const offSource = drag.source(market.get('item'), {
  data: () => selectedItem,
  ghost(item) {
    const sprite = views.sprite();
    views.text(item.name, { layer: sprite, size: 18, align: 'center' });
    return sprite;
  }
});
const offTarget = drag.target(market.get('slot'), {
  accepts: item => canMerge(item),
  drop: item => merge(item)
});
// 替换部件时撤销原注册；关闭时退役所有者。
offSource(); offTarget(); drag.dispose();
```

拖影位于界面上方且不参与命中；原生精灵／文字辅助根使用独立 Scope；松手／取消立即脱离并暂停栅格。每个拖放所有者最多保留一个可复用辅助拖影：再次返回相同对象保留其对象与文字身份；返回不同辅助对象或借来的显示对象时立即释放上一个辅助根的 Scope。重入取消后未接纳的新建辅助根亦释放。外部借入节点从不由拖放所有者销毁。已接纳辅助根不得跨所有者共享；需要自行交替多枚缓存拖影时可由游戏持有外部显示对象并借入。原生宿主最多准入 16 个活跃拖放所有者、128 个尚未释放的辅助根（含游戏单独建立的辅助根），共用所有者最多 4096 个来源及 4096 个目标注册。旧／未声明原生能力的配置拒绝该调用。此范围不包含任意 DOM 拖放数据、自由场景目标或平台无障碍拖放手势。

以上一证据固定的源版本原封不动运行哪吒原集市界面（包括原注册、悬停、拖影及合成规则），Windows Edge RTX WebGL2、WebGPU 各实跑六个状态：基础 67 标签，真实注入触点拖影保持期间 68 个标签、两件同类乾坤圈；松手到可接受槽位后只余一个二阶乾坤圈（内部 tier 索引 1）、`merges=1`，珍珠仍为 105；关闭重开恢复初始珍珠 120 与一件法宝。仅类型兼容修订后的最终浏览器包字节完全相同，已目检截图。参见[真实来源路线脱敏记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-dnd-windows-20261130.json)。补充而不替代此前有界出售与详情操作；不代表移动真机或完整游戏验收。

上述六状态记录保留早期候选；最终生命周期修正另有独立[八状态实体 GPU 记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-dnd-reuse-windows-20261130.json)。两个真实后端都复跑原集市自身的缓存拖影：首次拖动、取消后两件法宝不变、第二次复用同一个文字（合计 68 个标签），最后合成为二阶法宝。原集市模块与固定 Git Blob 字节完全一致。确定性行为回归覆盖 40 次新建拖影（每次释放上一个辅助根），随后缓存辅助根重复拖动和取消仍有效，重入创建孤儿被回收，外部借入节点在关闭后仍归调用方所有，accepts 回调移除目标后不放置；关闭后标签及驻留页归零。浏览器输入仍为注入，不代表移动实体机验收。

## 原游戏移动端路线

后续独立[实体 Fold7 记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-fold7-20261130.json)使用 PortedGamesEgret `c278063ab478378f4cd9bcfd83439e41910195ec` 固定来源的哪吒原集市及桃溪原空地详情界面。最初两个裁剪 Android 构建均在首帧之前拒绝 Unicode 属性正则语法，失败原样保留。采用[仅构建阶段的 Unicode 预处理](rsdk-trimmed-unicode.md)重新签名构建，沿用原原生 AAR，原始 UI 模块字节不变；生成的脚本各有 33 个正则字面量，均无剩余 Unicode 属性转义字面量。

哪吒使用真实原生 GLES3 与裁剪 V8 而非 WebView，以注入触控完成 15 个采集状态：67 基础标签、购买（珍珠 120→105）、真实双槽合成（1 次合成，珍珠保持 105）、出售确认取消及确认（珍珠 105→111）和进程重开（120 珍珠）。合成后及确认框打开时切后台恢复均进入新的渲染上下文，采集画面哈希各自完全一致；进程重开与起始集市画面哈希完全一致。桃溪完成五状态：开放时 107 标签、滚动偏移 415.744、返回原建屋项、原建屋规则（铜钱 720→660、木料 200→188、一次变更）、施工后标签与驻留页归零、进程重开画面哈希与返回详情界面完全一致。原生 107 标签与浏览器 112 标签的差别来自字体／布局栅格，不宣称跨平台像素相等；已目检画面。此路线不代表完整游戏、已占用建筑美术、系统无障碍或真人触控验收；Android 真机结果不推断 iOS／鸿蒙。哪吒控制器清理完整；桃溪应用断言通过，但首次控制器关闭超时；随后独立状态读回确认手机亮屏解锁、启动器恢复并释放设备租约，无需重复 UI 路线。
