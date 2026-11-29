# 打包带贴图的静态模型和骨骼模型

[English](../../en/docs/native-portable-model.md) · [原生工程入口](native-portable-project.md)

Android GLES3、iOS Metal 和鸿蒙 GLES3 可以使用同一份准备好的模型。构建工具读取本地 GLB 2.0，将其中的索引网格和内嵌基础颜色 PNG 整理为一个原生资源文件。PNG 在构建时解码。原始模型可继续用于美术编辑和浏览器版本。

```sh
node runtime-sdk/project/prepare-portable-glb.mjs --input art/gate.glb --out game/gate.egret-model
```

命令输出源文件和产物的 SHA-256 以及产物文件名。将产物放入游戏工程，在 `project.json` 的 `assets` 中登记相对路径。几何、材质、UV 和贴图像素一起交付。独立 Android 构建工具包也可以在 Node 26.7.0 下执行这条命令。

```js
import { loadPortableGlb, createPortableWorld3D } from '@egret/native-world3d';

const model = scope.use(await loadPortableGlb(host.assets, 'gate.egret-model', {
  firstPage: 1, signal, onProgress(bytesRead, totalBytes) { /* 更新加载界面 */ }
}));
scene.addChild(model.scene);
// openGame 同时返回以下字段、舞台尺寸、capture() 和 close()。
const pages = model.pages;
const world3D = createPortableWorld3D(() => ({ scene, camera }));
```

从 `firstPage` 开始预留连续的纹理页编号，可用范围为 1–255。将模型的固定纹理页与游戏的其他纹理页合并返回。进入渲染和恢复阶段时继续持有模型，关闭游戏时释放所属资源作用域。取消会返回原取消原因，本次加载的页面不会发布，可重新加载。原生宿主每次读取最多 64 KiB，进度回调报告已读字节数。

构建工具支持单个内置二进制缓冲区、未压缩几何和现有内容解码器颜色范围内的非隔行 RGB/RGBA8 PNG。输入须不含 glTF 扩展。如需处理内嵌 JPEG，可向 `preparePortableGlb` 或 `preparePortableGlbFile` 传入构建期函数 `decodeJpeg(encoded, remainingRgbaBytes)`，在分配像素前检查尺寸并返回 `{width, height, rgba}`。源文件和构建产物各自最多 8 MiB。当前不支持外链图片。每个绘制包和几何包分别受 2 MiB 桥接上限约束。

## 播放骨骼动画

使用同一条命令打包带蒙皮的 GLB。将模型场景加入 World3D，选择导入的第一段动画。每次游戏更新按经过的秒数推进混合器。以下视图可以同时绘制刚性网格和蒙皮网格。

```js
import { AnimationMixer3D } from '@egret/engine/world3d';

const mixer = new AnimationMixer3D(model.scene);
const action = mixer.clipAction(model.animations[0]).play();
const world3D = createPortableWorld3D(() => ({ scene, camera }), { skinning: true, residentGeometry: true });
// 游戏更新时调用 mixer.update(elapsedSeconds)。
// 关闭时调用 action.stop() 并释放持有模型的资源作用域。
```

每套骨架支持最多 56 根骨骼，每个顶点含四个关节索引及权重。E3D5 完整帧支持不透明基础颜色材质、重复寻址、线性过滤和 mipmap，可叠加基础光照和透明 EGR2 界面。每包完整携带几何、骨骼矩阵和绘制顺序，可在渲染表面丢失后重建画面。下文的分批路径还支持首战使用的材质通道。

启用 `residentGeometry: true` 后，第一帧发送全部当前网格。渲染成功后，同一表面上的后续帧按编号引用未变的网格，编码器根据属性版本决定哪些定义需要重发。移动镜头或改变骨骼姿态时仍提交变换、骨骼矩阵和绘制顺序。原地修改顶点后，调用属性的 `touch()` 以重新上传该网格。如果找不到前一帧的几何，宿主会请求同一游戏时刻的完整帧。重建表面后重新发布图页、提交完整帧；关闭游戏时释放网格缓冲和图页。

带贴图的双骨骼旗帜完整帧为 1,416 字节，其中网格定义占 776 字节。单独移动镜头或改变姿态时，每帧为 644 字节，几何传输为零。只修改刚性背景时，952 字节的帧中包含一份 308 字节的网格定义。这些数字计量穿过宿主桥接的帧命令，纹理页发布和帧时另行测量。[Fold7 完整帧对照](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-resident-geometry-fold7.json) · [桌面 GLES 和构建证据](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json)

`node runtime-sdk/examples/portable-skin/prepare.mjs <新工程目录>` 生成一面有两根骨骼的小旗。点按可通过 GLB 中的原始动画升起或放下旗面，移动后的旗尖会露出背景颜色。运行 `node --test runtime-sdk/project/portable-skin.test.mjs` 可核对两个姿态的绘制数据。

## 几何驻留的验收结果

以下验收使用实现提交 `909e97e7` 和同一份 2,468 字节的旗帜模型。

| 环境 | 实测结果 |
| --- | --- |
| Galaxy Z Fold7 真机，裁剪 V8 与 GLES3 | 完整帧和驻留版 APK 的六组 1,099 × 824 画面逐像素一致，覆盖切后台恢复和关闭重开。每次关闭均释放了图页。[桥接记录及画面摘要](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-resident-geometry-fold7.json) |
| iPhone 16 模拟器，iOS 26.2 与 Metal | 两次启动时，各步骤画面都与完整帧渲染一致。移动镜头、改变骨骼姿态时，Metal 的网格上传均为零。修改背景仅上传 296 字节。拒绝增量帧后，宿主用同一时刻的 1,416 字节完整帧恢复画面。关闭释放图页后，未完成的资源读取为零。[CI 和两次运行记录](https://github.com/cnedwin/Egret_rebuild/actions/runs/46225244254) |
| Windows 显卡，运行鸿蒙共用的 GLES3 渲染器 | 五张离屏画面均与完整帧逐像素一致。新 EGL 上下文拒绝了旧增量帧，从完整帧恢复画面。移除 3D 场景后，原有的 752 字节网格缓冲全部释放。[硬件结果](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-resident.json) |
| 面向真机的构建 | 未签名 arm64 旗帜归档 `.xcarchive.zip` 的压缩下载大小为 362,882 字节。公开 OpenHarmony API 20 生成了 3,274,361 字节的未签名 arm64 Release HAP。实体 iPhone 和商用鸿蒙手机上的签名安装、GPU 性能及系统生命周期仍待验证。 |

## 静态模型参考工程

两名角色的几何合计超过单包上限时，可参阅[草料场首战的分批上传](#草料场首战的分批上传)。

下面的命令生成参考工程。自制门板有 9,409 个顶点、55,296 个索引和一张内嵌 PNG。用例在加载中取消，再次打开同一模型，绘制透明 HUD，触碰时移动近处门板。三个平台的打包工具均可读取生成的工程目录。

```sh
node runtime-sdk/examples/portable-model/prepare.mjs <new-project-directory>
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs
```

在运行 Android 17 的 Galaxy Z Fold7 上，裁剪 V8 的 Release APK 在读到 131,072 字节时取消，重试后分七块读完 413,028 字节。移动前面板后能看见后面板。Android 重建 EGL 上下文后，1,099 × 824 的游戏画面逐像素一致。关闭后唯一的纹理页已释放，重开后回到初始画面。[真机验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-streamed-model-fold7.json)

## 草料场首战的分批上传

用 `loadPortableGlb(assets, name, {firstPage, streamGeometry: true})` 加载两名角色，为每个模型分配独立的图页区间。用 `createPortableWorld3D(view, {skinning: true, residentGeometry: true, streamGeometry: true})` 创建场景。加载器按 sRGB 处理基础颜色，按线性数据处理法线和金属度／粗糙度。武器绘制保留顶点色和自发光参数。界面单独占用一张图页。

首帧 E3D7 绘制按顺序请求 E3G1 几何包，每包和每条绘制命令均不超过 2 MiB。单个网格定义必须能装进一个包。全部网格校验通过后方可呈现画面。同一代渲染表面上，后续帧引用已经确认的几何；暂时离开视野的武器再次出现时也能复用。驻留表最多保存 64 项、16 MiB。如即将超限，编码器用当前可见网格重新建立完整集合。恢复时可在同一游戏时刻重新索取整套几何与界面，关闭后释放图页和驻留缓冲。

使用 Node 26.7.0、JDK 17 和[固定版本的原游戏](https://github.com/cnedwin/PortedGamesEgret/tree/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple) 生成新目录。准备工具核对源文件摘要，保留原始许可声明。将输出目录作为 `--project` 参数交给 iOS 或鸿蒙打包工具。

```sh
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs ../PortedGamesEgret/SnowTemple ./work/fodder-yard-duel
node --expose-gc --test runtime-sdk/project/portable-model.test.mjs runtime-sdk/project/portable-stream.test.mjs
```

首战使用林冲的 47 根骨骼、刀手的 19 根骨骼和四件武器部件。按住出枪后林冲接近刀手并连续命中六次。首帧绘制命令为 9,296 字节，引用八份网格定义，两包分别为 2,001,236 和 1,540,608 字节。在 Windows 执行导出的场景时，后续 305 帧几何传输均为零，包含第 159、255 帧枪刃重新入镜。刀手在第 258 帧生命归零，第 303 帧倒地动作落定，游戏判定胜利。恢复检查使用同一游戏时刻的完整绘制作为对照。

Windows 上用 RTX 5090 Laptop 显卡，以 768 × 432 运行鸿蒙共用的 GLES3 渲染器和 Android GLES3 入口。保留枪刃后消除了两次重传，全部 304 帧与只保留可见网格的旧路径逐像素一致。枪刃离开视野的 12 帧多驻留 192,416 字节网格数据，整场网格峰值仍为 3,541,700 字节。重建 EGL 上下文后胜利画面一致，撤下 3D 场景后网格缓冲释放。公开 OpenHarmony API 20 工具链生成了 9,886,379 字节的未签名 arm64 Release HAP。商用鸿蒙手机的签名安装和系统前后台恢复仍待真机验证。[GLES 对照、恢复和构建记录](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-stream-duel.json)

在 Galaxy Z Fold7 真机上（Android 17、裁剪 V8、GLES3），按住出枪后林冲在第 303 个逻辑帧以 120 点生命获胜。另开一局只出一枪，遭遇 11 次反击后在第 2,081 帧落败。首帧上传之后，胜局观察的 2,649 次绘制和败局的 2,587 次绘制都没有再上传几何。Android 重建渲染表面前后，1,465 × 824 的胜利画面逐像素一致。两次关闭各释放全部七个原生图页，重新打开后起始画面一致。触控由测试工具注入已安装的应用，本轮测量了桥接流量和像素。[Fold7 真机验收记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-stream-duel-fold7.json)

Apple 工作流在 iPhone 16 模拟器上两次启动这场首战，对照 Metal 的完整与增量画面，在最终合成窗口分别核对林冲与刀手，替换渲染器，并读取关闭前后七张原生图页和八个网格的数量。设备构建另行校验 arm64 归档并发布文件摘要。模拟器回执与归档清单分别保留；签名安装到实体 iPhone 的结果仍待验证。[Apple 与各平台 CI 记录](https://github.com/cnedwin/Egret_rebuild/pull/608/checks)

在已记录的 Metal 模拟器运行中，首帧向 GPU 上传 3,541,700 字节网格数据，之后 303 次战斗绘制均复用原有几何。拒绝失效前序帧和替换渲染器两种情况下，胜利画面的像素均与原画面一致。关场后，七张图页和八个网格全部归零，未完成的资源读取为零。最后一枪在刀手只剩 2 点生命时造成 26 点伤害，原作将生命值限制在零。[模拟器测量和设备构建标识](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/portable-stream-duel-ios.json)

## 草料场两队连续交战

使用同一份固定版本的游戏源码，准备工程时加上 `--encounters` 即可连续打两队。用 **Fight party** 打完首战，选择招式，再用 **Single thrust** 出一枪或用 **Fight party** 连续交战。**Restart** 从新一轮开始。林冲的血量、所选招式、背包、掉落物和关门状态均由原作章节保管。读取盾兵较慢时，游戏时钟停在选招处。读取失败后可重试选招。若在后台读完，则回到前台再应用选择。重开和关闭会取消尚未交付的资源。

```sh
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs ../PortedGamesEgret/SnowTemple ./work/fodder-yard-parties --encounters
npm install --prefix ./work/yard-tools --no-save --ignore-scripts esbuild@0.28.2
node runtime-sdk/examples/snowtemple/check-portable-encounters.mjs ./work/fodder-yard-parties ./work/yard-tools/node_modules/esbuild
```

### 从检查点继续游玩

点右下角的 **Fight party** 打完首场。出现选招提示后，点左侧的 **Parry breath**。屏幕出现 **Party 2** 时，游戏将第二场的开局写入应用私有存储。界面显示当前招式和林冲的血量。关闭并重新启动同一已安装应用后，游戏恢复这一检查点的招式、血量和敌方队伍。出现 **TAP A COMMAND** 时，可以先看清画面。点 **Fight party**（迎战）、**Stand**（站定）或 **Single thrust**（刺一枪）才会推进第二场战斗。若只是切到主屏幕，只要系统保留了游戏进程，回来后就能继续当前进度。

第二场开始时点 **Fight party**。战斗可能直接以 **Yard cleared** 通关。如果再次出现选招提示，选择左侧招式。**Single thrust** 只出一枪，之后敌人仍能反击。胜利或失败都会保留第二场的检查点，供下次启动时重试。点顶部的 **Restart** 会清除该存档，并以 120 点血量重新开局。[构建真机开发版 IPA](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#构建可在真机游玩的开发版-ipa) · [iPhone 打包与游玩记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/ios-snowtemple-game-package-20261129.json)

首队的 HUD、林冲、刀手和弓手共用十页。敌人倒地并完全沉入地面后，场景释放该角色的显示对象，原作保留其战斗记录。第二队沿用刀手和弓手资源，另行加载盾兵模型、三张贴图页及其武器。重开时释放盾兵专用页和专属几何。设备重建后，宿主按当前在用页和分批几何恢复本场交战。

在对照路线中，林冲第 1060 步以 104 点血量选招。选定 `parryBreath` 后，第 1124 步遭遇一名盾兵、一名刀手和两名弓手。第 1132 步出枪把敌人血量从 58 打到 45，第 1272 步林冲受到 12 点伤害。源码回归还覆盖盾兵资源读取取消、失败重试，以及仍有读取时关闭游戏。

连续游玩时，第二队新增的几何分成两包，分别为 2,064,444 和 984,652 字节。在沿途额外请求完整恢复快照的对照路线中，入场时发送三包。Windows 的 RTX 5090 Laptop 显卡用共用的 GLES3 渲染器绘制了 2455 帧。13 个检查点分别新建上下文，恢复画面均逐像素一致。几何数据从 1,850,992 字节增至 7,798,688 字节，重开后回到 1,850,992 字节。本地已构建并核对 OpenHarmony API 20 的 arm64 Release HAP，也构建了 Android 裁剪 V8 Release APK；当时 Fold7 未连接。Apple 工作流分别记录 iPhone 16 模拟器的系统切后台与返回，以及未签名的 arm64 设备归档。该次记录中，实体 iPhone 和商用鸿蒙手机的签名安装仍待验收。[OpenHarmony 构建与桌面显卡测量](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/openharmony-portable-yard-chain.json) · [Android 构建与设备状态](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/portable-encounters-fold7.json)

在 iPhone 16 模拟器（iOS 26.2）上，第二场交战时将系统设置切到前台，再返回原游戏进程。游戏恢复到第 1272 步，画面逐像素一致，系统合成画面中可见盾兵。原生图页及网格数在开局为 10/5、第二队为 13/19、后台为 0/0、回到前台为 13/19、重开为 10/5、关闭后为 0/0。此轮有 1443 次绘制没有新增网格上传。未签名的设备归档保留可玩工程，模拟器观察代码只进入验收版本。[模拟器结果与设备归档标识](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/measurements/portable-yard-chain-ios.json)

2026 年 11 月 30 日，商业 HarmonyOS 26.0.1.120 Beta1 SDK 基于引擎提交 74bb9f5f 构建了 14,988,222 字节的开发签名 arm64 HAP。搭载 HarmonyOS 7.0.0.111（API 26）的 Pura 70 Ultra 实际安装并运行。系统派发触点开始两场交战、选择招式、进入败局、重开并最终通关（林冲血量 104、敌方血量 0）。首次选招时切 Home 四秒后返回，同一进程仍在，893,340 个游戏区域像素完全一致。此轮未测手机 GPU 计时或原生分配计数。[真机记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/harmonyos-yard-20261130.json)。

## 在安卓和 iOS 上玩完整的《风雪山神庙》章节

下面的 SDK 参考命令使用保留的示例源码。构建当前《风雪山神庙》时，为 `prepare-portable-duel.mjs` 指定 `--full --source-lock` 并传入审阅过的 `native/source-lock.json`。使用 JDK 17 准备纹理。产出的工程可交给[安卓应用生成器](android-project-player.md)并使用匹配的 V8 AAR，或交给 [iOS 打包工具](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#游玩完整的风雪山神庙章节)。

在标题页点**开始上山**。左摇杆移动，右摇杆瞄准，松开右摇杆时沿移动方向出招。轻点**出枪**可连击，按住可蓄力。看准敌人出手时机举起**格挡**可弹反。**闪避**用来躲招，**踏雪**用来滑行，**寒星**发射暗器，蓄满枪意可以施放**枪雨**，点**饮酒**可用葫芦。靠近掉落物即可拾取，拾到枪谱后要先选一招才继续战斗。**行囊**查看物品，**暂停**打开菜单。同一个准备好的工程可用安卓 V8 播放器和 iOS 播放器运行，使用已锁定的章节规则和宿主的系统字体绘制横屏 HUD。[原作介绍与操作](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/README.md)

| 模式 | 玩法与结果 |
| --- | --- |
| 章节 | 击败草料场的两拨庄客，穿过打开的山门，向北到山神庙迎战陆谦。陆谦血量降至一半时进入第二阶段，击败他即完成本章。林冲在章节内倒下后，按原作规则在上个火盆旁重新起身。 |
| 进阶与首领再战 | 完整通关可解锁下一重。结果页按本场耗时、倒地、受伤、弹反和回马枪给出本场评第。标题页保留各重的最好成绩。点**再上一重**可体验逐重增加的规则。点**再战陆谦**会带着本场所得，从庙门再打首领。只有完整章节通关才记评第和解锁下一重。 |
| 守草料场 | 在标题页点**守草料场**。无论章节当前选了第几重，守场均使用第一重规则。每拨敌人逐步变强，从第三拨起出现头目，清完偶数拨会掉落枪谱和金创药。林冲倒下后本场结束，记录守到的最高拨数。守过第八拨后还可继续，直到倒下。 |

冷启动后点**继续上回**，可返回最近一次保存的战斗。游戏在开局、交战阶段转换、习得枪谱、在火盆休整、倒地后起身，以及暂停或应用挂起时写入检查点。切回主屏幕会释放手指持续按住的操作。冷读档会重建战斗角色、发射物所属角色、林冲的目标、装备、枪谱及后续随机序列。战斗结算后清除本局检查点，已取得的进度继续保留。玩家每次开新局都会重新抽取随机种子。[原作章节与守场规则](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/src/rules/game.mjs) · [原作评第与解锁](https://github.com/cnedwin/PortedGamesEgret/blob/4172514ea4369fd9aaf433403423340e8db072ee/SnowTemple/src/progress.mjs)

### 复验完整章节

构建工作区后，在仓库根目录运行下列命令。将 `SNOW_SOURCE` 指向固定版本的 SnowTemple 源码目录，`ESBUILD_MODULE` 指向已安装的 esbuild 0.28.2 模块目录，`GAME_PROJECT` 和 `QA_PROJECT` 各指向一个全新的本机目录。准备工具还需 JDK 17。要构建玩家使用的版本，将 `GAME_PROJECT` 交给 iOS 打包命令。[构建签名开发版 IPA](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#构建可在真机游玩的开发版-ipa)

```bash
node runtime-sdk/examples/snowtemple/prepare-portable-duel.mjs "$SNOW_SOURCE" "$GAME_PROJECT" --full
node runtime-sdk/examples/snowtemple/check-full-project.mjs "$GAME_PROJECT" "$SNOW_SOURCE"
node runtime-sdk/examples/snowtemple/check-full-game.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$ESBUILD_MODULE"
node runtime-sdk/examples/snowtemple/check-full-checkpoint.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$ESBUILD_MODULE"
node runtime-sdk/examples/snowtemple/prepare-full-playtest.mjs "$GAME_PROJECT" "$SNOW_SOURCE" "$QA_PROJECT"
```

第一项玩法检查通过两个摇杆和屏上按钮打通两重、再战陆谦，并走到章节复活和守场结算。检查点测试对比冷读档与连续战斗的状态，并覆盖损坏存档和触点取消。独立的 QA 项目使用种子 4，让原作的测试玩家通过正式输入和场景发送逻辑触点。构建并运行该项目后，可读取应用私有的 `snow-temple-device-playtest` JSON 回执。里程碑覆盖前两重各自的首领两阶段、带入所得装备的独立首领重战，以及至少八拨守场。首领重战另行核对不会重复计分。测试使用单独的存档键。用 `node runtime-sdk/examples/snowtemple/check-full-playtest.mjs <receipt-file>` 核对取出的回执，可验证游戏状态及触点计数。系统合成截图、UIKit 实际输入和声音输出各自需要单独观察。
