# RSDK 统一游戏入口与打包前能力诊断

简体中文 | [English](../../en/docs/rsdk-shared-game-entry.md)

[#640](https://github.com/cnedwin/Egret_rebuild/issues/640) 为 7.0.4 之后的源码新增显式的共用游戏入口，不修改现有浏览器 `play`／`play3d` 导出，不在原生 VM 中模拟完整 DOM，也不表示已发布的 RSDK 1.0.1 源码包自动拥有新接口。

## 一份游戏定义，显式宿主

游戏工程使用源码 SDK 的 `@egret/native-game` 模块，由打包器解析；把对应 `shared-game.d.ts` 加入现有 SDK 声明。每次打开各自拥有一个 Engine、Scope、资源、时钟、输入会话及清理流程，复用定义不共享活跃游戏实例。

```js
import { Sprite } from '@egret/engine';
import { defineSharedGame, openSharedGame } from '@egret/native-game';

export const game = defineSharedGame({
  width: 960, height: 540,
  requires: ['ui', 'input.touch'],
  create({ engine, scope }) {
    const marker = engine.stage.addChild(scope.use(new Sprite()));
    marker.graphics.beginFill(0xffdc70).drawCircle(0, 0, 24).endFill();
    marker.x = 480; marker.y = 270;
    return { input(event) {
      if (event.type === 'down') { marker.x = event.x; marker.y = event.y; }
    } };
  }
});

export const openGame = host => openSharedGame(game, host);
```

原生宿主调用可移植的 `openGame` 入口。Android 沿用 `installAndroidPortableProject({ width, height, openGame })` 安装入口；iOS、HarmonyOS 消费清单的 `portableEntry`。浏览器适配器显式提供支持的服务及共享 2D 帧呈现。World3D 定义声明 `world3d`，游戏返回实时 `world3D()` 场景／相机，必要时返回不可变 `worldPages()`。浏览器呈现使用 `world3D: {kind:'browser'}`；原生显式传入 `{kind:'native', compose: view => createPortableWorld3D(view, options)}`。浏览器适配器用引擎的渲染宿主绘制时，向 `openSharedGame` 传入 `present`，再把 `game.present(id)` 给出的帧交给渲染宿主；`blendSpace: 'srgb'` 的游戏会按相同 `blendSpace` 的宿主捕获。仅 2D 游戏不隐式引入 3D。 参考浏览器呈现在每次绘制（包括更换相机）前，和原生编码一样从清单的逻辑宽高设置当前相机宽高比；CSS 显示尺寸和设备像素密度不改变这一投影契约。

通用工厂提供 `update(elapsedMs)`、`input(event)`、`pause()`、`resume()` 和异步 `close()` 钩子。宿主能测量画面表面时，每次测得新的尺寸都会调用 `resize(viewport)`，游戏用 `create` 收到的服务 `resizeStage({ width, height, scale, safe })` 更换舞台，每边不超过 4,096 单位。游戏拥有玩法状态，适配器拥有平台 I/O 和呈现。同一最新帧标识重试不重复推进逻辑。关闭后拒绝新捕获，原生恢复句柄随生命周期失效，不继续持有渲染包／几何；打开中取消会回收待完成的 Scope，重开建立独立状态。

| 服务 | 所有权和边界 |
| --- | --- |
| 资源 | 复用现有清单、UTF-8、二进制及有界分块接口；游戏 Scope 释放租约。 |
| 输入／UI | 宿主映射接触点到逻辑舞台，暂停／关闭取消输入；游戏拥有 Engine UI。完整文字栅格（`ui.text`）不与单字形栅格（`ui.glyphs`）混同，显式准备的有限图集也不代表任意字体。 |
| 音频／存档 | 由宿主提供真实音频发声位和应用私有存储；实际用到就声明，不隐式替换不可用服务。 |
| 网络 | 显式配置宿主服务；运行时在初始化前查询本地能力操作，不连接远程服务器来猜测。 |
| 3D | 场景与模型继续由同一 Scope 管理，原生合成器选项需匹配已安装渲染器能力；浏览器渲染不代表原生协议获验。 |

iOS 源码播放器已通过 CoreText／JavaScriptCore 提供同一套可移植完整文字段栅格操作。仅在游戏使用这套接口时声明 `ui.text`；运行时需实际具备五项底层操作（包含原生图片加载与清单分块读取桥）。共享工程复用现有文字图页租约。CoreText 给出塑形后的测量、Unicode 书写素、带样式像素及系统字体回退，换行由游戏负责。源码导出、Mac 原生检查、模拟器与实体 iPhone 验收分别记录。UIKit 编辑器另通过 host.textEditor 能力提供原生文字输入。真人输入法验收与可选 Paragraph 的完整文字几何／字体集合服务仍须分别验证。见 [iOS 完整文字段指南](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/ios/README.zh-CN.md#完整文字段与共享-ui-图页)。

## 打包前检查

在 `project.json` 中保留原入口和资源声明，再添加：

```json
{
  "script": "main.mjs",
  "portableEntry": "shared.mjs",
  "nativeCapabilities": { "required": ["ui", "input.touch", "world3d", "world3d.advanced"] }
}
```

只声明游戏和所选原生适配器真正需要的能力。游戏定义与清单保持一致；清单可附加浏览器不需要的原生传输选项。严格 Android 导出核对所选实际模块图里包含清单指定的可移植入口；iOS／HarmonyOS 直接解析这一入口。

三种导出器都会为主动声明的工程生成 `native-capabilities.json`。旧工程默认保持原行为，可用 `--capability-report` 主动生成非强制诊断。报告列出所选源码配置、需求、缺失能力、已知浏览器专属导入边、可能不透明的浏览器合集和迁移建议。它**不能**证明代码未直接调用全局对象、动态／经典脚本或平台 API，也不是已安装 AAR 或实体硬件的验证结果。运行时会复核实际桥及协商的渲染配置。严格模式下遇到明确不支持的需求或导入，在发布目标目录之前拒绝。

平台构建命令参见 [Runtime SDK 指南](runtime-sdk.md) 与 [可移植原生工程](native-portable-project.md)。在完整源码仓库中，`runtime-sdk/examples/roll3d/prepare.mjs <新工程>` 准备固定指纹的原 Play3D 规则；`runtime-sdk/examples/lantern-shadows/prepare-portable.mjs` 需要已核实授权的游戏原始素材、字体和许可。使用 `runtime-sdk/examples/shared-game/prepare-browser.mjs --project <已准备工程> --esbuild <0.28.2 模块> --out <新目录>` 从同一可移植入口构建浏览器参考呈现。浏览器专属的音频、栅格、资源及输入适配器不会成为原生服务。

## 验证证据

两个代表性游戏保留原玩法，而非为不同宿主重写一套规则。源码及各平台实际结果（包含拒绝和未运行的真机）见 [验证记录](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-shared-game-20261130.json)。这是有明确边界的参考路径，并非公开游戏库全部游戏已可免修改打包。依赖 DOM、浏览器图形或尚无宿主服务的旧游戏仍需显式迁移，独立的[原生实例化配置（#641）](rsdk-native-instancing.md)另有显式配置要求及独立验收。
