# 角色工坊

[English](README.md) | 简体中文

从程序生成的身体、下颌与脖子连续的头部、衣装和持具组装一个可操作的成年角色。工坊复用 [World3D 公开接口](../../../knowledge-base/Cns/docs/world3d-assembly.md)。下文的相对导入均以本示例目录为起点。工坊模块随示例源码提供，没有新增 npm 入口。

## 运行离线播放器

准备好白鹭开发环境，在仓库根目录执行以下命令。将 `./node_modules/esbuild` 换成本地已有的 esbuild 包目录，并指定尚未存在的输出文件。

```sh
node tools/build.mjs
node examples/open-world/atelier/pack.mjs ./node_modules/esbuild ./atelier.html
```

在启用图形加速的浏览器中打开生成的 HTML。播放器优先使用 WebGPU，无法启动时回退到 WebGL2。可在地址末尾加 `?gl2` 指定 WebGL2。[index.html](index.html) 是页面模板。[pack.mjs](pack.mjs) 打包 [app.mjs](app.mjs)，把 [worker.mjs](worker.mjs) 编译为经典工作线程并嵌入单页。页面通过 Blob 地址启动它。若宿主限制工作线程，接入方可提供自己的工作线程工厂，或省略工厂，在调用线程上准备数据。

1. 选择一张基准脸，或输入种子后点击**下一位**。在**五官与轮廓**和**身材与比例**中调整外观。通过**保存配方**和**读取**核对外观能否还原。
2. 切换全身、半身和面部。拖动环视，滚轮缩放，暂停后单步看动作。在柔光和逆光下分别打开和关闭配饰，观察左右两个四分之三视角。
3. 尝试走路、奔跑、行礼、挥剑、挥锤和持枪。走路时穿脱织锦外袍。查看口型时可播放示例台词的嘴部动作，或导入口型轨道。

## 保存角色外观

```js
import { castIdentity, castKey, makeIdentity, readIdentity, writeIdentity } from './identity.mjs';

const key = castKey('柳岸', 42);
const original = castIdentity('柳岸', 42);
const edited = makeIdentity({
  ...original,
  face: { ...original.face, jaw: -0.18 },
  shape: { ...original.shape, height: 1.74 }
});
const save = new Map([[key, writeIdentity(edited)]]);
const recipe = readIdentity(save.get(key));
```

种子和非负序号共同标识一名角色，生成顺序不影响结果。整数种子和文本种子分别处理。游戏侧的角色键独立于基准脸 `id`（0–3）。保存修改后的配方，并在游戏中固定生成器版本。版本 1 的配方省略默认字段。读取时兼容版本 0 的纯面部配方，遇到未知字段、不支持的版本和越界数值会报错。配方只读。装备、动作和剧情状态由游戏另存。

| 部分 | 字段和范围 |
| --- | --- |
| 五官与轮廓 | `width` 脸宽、`jaw` 下颌、`cheek` 颧颊、`eyes` 眼形、`spacing` 眼距、`nose` 鼻梁、`mouth` 唇形均为 −1 到 1。零保留所选基准。 |
| 身高 | `shape.height` 为 1.48–2.08 米，不含头发、鞋和配饰 |
| 身体倍率 | `shoulders` 肩宽 0.82–1.22、`chest` 胸围 0.80–1.28、`waist` 腰围 0.76–1.30、`hips` 髋宽 0.82–1.22、`legs` 腿长 0.90–1.10、`build` 体量 0.80–1.25 |

## 保留指定的头身原型

具名角色先选整套成年原型。调用 `identity.mjs` 中的 `castFromStudy(seed, index, 3, { height: 1.84 })`，保留原型 3 的头型、肩宽、胸围、腰围与髋宽，只按种子和序号改变五官参数。需要手调的身体尺寸放在最后一个参数里。远近模型、换装和后台加载都使用同一份配方。如果只替换 `castIdentity` 随机结果的编号，就会留下原来的随机身材。

用 `writeIdentity` 保存完整配方，游戏角色键另存。已有存档与双参数 `castIdentity` 行为保持不变。先关闭织锦外袍与配饰检查轮廓，再穿上整套衣服做深鞠躬。相同体型也会因服装剪裁显出不同轮廓。

## 选择贴图尺寸

离线播放器地址末尾加 `?pot` 可选二次幂尺寸，指定 WebGL2 时用 `?gl2&pot`。示例加载器的两个开关可独立使用。

```js
const loader = createActorLoader(W, { worker, powerOfTwo: true, prepareBody: true })
```

两项默认关闭。第一项让每张图在生成前选定采样尺寸，第二项把身体准备工作交给传入的工作线程。远景替身不需要这两项。默认保留原有尺寸、配方与贴图字节。表中数字为方图边长，单位为像素。

| 贴图 | play 默认 | play 可选 | hero 默认 | hero 可选 |
| --- | ---: | ---: | ---: | ---: |
| 厚度 / 面部阴影 | 48 / 72 | 64 / 64 | 128 / 192 | 128 / 256 |
| 金属度与粗糙度 / 织纹 | 192 | 128 | 512 | 512 |
| 丝线 / 发丝 | 288 / 192 | 256 / 256 | 768 / 512 | 512 / 512 |
| 闪点 / 眼睛 | 96 / 192 | 128 / 256 | 256 / 512 | 256 / 512 |
| 肤色 / 织锦外袍 | 384 / 768 | 512 / 512 | 1024 / 768 | 1024 / 1024 |

自定义工作线程应把两个开关传给 `preparePortrait(recipe, quality, { powerOfTwo, prepareBody })`。若提前织锦，给 `weave(palette, size)` 和 `tailor(W, source, fullness, size)` 传同一个外袍边长。两者共用取整后的裁片边界，由 `tailor` 将贴图坐标每边内缩两个像素。请求了二次幂但回包缺少标记或尺寸不符时，加载失败并保留当前角色。原有尺寸已支持常规多级纹理。本选项不负责流式加载。请在目标设备上复核近景细节与内存，尤其要留意 hero 的外袍变大。

## 核对体型和动作

用 `studyIdentity(0)` 至 `studyIdentity(3)` 取得工坊的四套成年基准身材。通过 `makeIdentity({ id })` 创建时，身高取该角色的默认值，其他身体倍率均为 1。基准女性为 7.5–7.75 头身，男性为 7.75–8 头身。测量从颅顶到下巴，排除发髻和发饰。头骨、眼睛、耳朵、表情和发型共用等比变换，颈部下端接入衣领。头部比例缩放限于 0.95–1.09，身高滑块的极值可能超出基准头身范围。

1. 固定正面、四分之三、侧面和背面的机位，关闭织锦与配饰检查肩袖、腰身和手腕。穿回衣装，观察肩线、腰封和额饰有无跳动。
2. 播放行礼、奔跑和持枪，暂停后单步检查肘膝、裙片和握柄。衣袖和裤腿按整圈分配关节权重，前开衩两边的裙片独立跟随，避免错跟另一条腿。
3. 从仓库根目录执行 `node --test "tests/world3d/atelier-*.test.mjs"`。检查涵盖形体横截面、换装锚点、局部形变、握持、表情、口型、分级装入及释放。抽样通过后仍需检查极端组合、实际镜头和衣装接触。

## 放进游戏场景

每帧渲染前调用一次 `tick`，等待 `ready` 时也继续调用。两个参数都以秒为单位。创建后立即为 `ready` 注册错误处理，离场时调用 `dispose`。[studio.mjs](studio.mjs) 演示了按需导入与相机设置。

```js
import * as W from '@egret/engine/world3d';
import { createActorLoader } from './actor.mjs';
import { createSpeech, sampleLine } from './speech.mjs';

export function spawn(scene, recipe, worker) {
  const loader = createActorLoader(W, { worker });
  const speak = createSpeech(sampleLine);
  const ready = loader.load(recipe, 'hero');
  let attached;
  return {
    ready,
    tick(dt, seconds) {
      const a = loader.current;
      if (!a) return;
      if (a !== attached) {
        scene.addChild(a.object);
        attached = a;
        a.actions?.set('spear');
      }
      if (a.options) a.options.speech = speak(seconds);
      a.update(dt);
    },
    dispose() {
      loader.dispose();
      attached = undefined;
    }
  };
}
```

- [stream.mjs](stream.mjs) 首次装入时显示 64 根骨骼的 `far` 远景替身。替身有独立的简化头部和步态。后续装入精模时保留当前可见角色，由 [prepare.mjs](prepare.mjs) 生成头部网格、五组表情形变和图像数据。每次请求的工作线程移交缓冲区后结束。场景线程负责组装骨架和创建渲染资源。`hero` 与 `play` 均使用 160 根身体骨骼，`play` 减少曲面网格采样并降低头部贴图分辨率。
- 如果能提前预取角色，可调用 `createActorLoader(W, { worker, prepareBody: true })`，让示例工作线程同时生成身体网格、索引、关节和蒙皮权重。自定义工作线程应调用 `const job = preparePortrait(recipe, quality, { prepareBody: true })`，再用 `self.postMessage({ job }, buffers(job))` 一次转移全部缓冲区。发送后不可复用这些缓冲区。取消或替换请求会终止原工作线程。默认关闭此选项，未提供工作线程或返回旧格式数据时仍在场景线程生成身体。
- 身体数据约增加 2 MiB 的移交量。场景线程仍要绑定骨骼、创建渲染资源和处理换装。织锦图案单独生成。请分别测量主线程停顿和从发起请求到角色可见的总时间，后者可能变长。
- `load` 生效时返回 `true`，被取代或取消时返回 `false`。当前请求准备失败时抛出异常。切换细节档位会更换角色对象，需要恢复游戏中的变换、动作和装备。切换距离由游戏决定。
- 精模上等待 `a.outfit(true)` 穿上织锦外袍，等待 `a.outfit(false)` 脱下。穿脱保持同一骨架。用 `a.ornaments(false)` 隐藏配饰，`a.head.style(0.35)` 调整风格化程度。`a.actions.set` 接受 `idle`、`walk`、`run`、`bow`、`slash`、`work` 或 `spear`。游戏按 `a.actions.speed` 和自己的移动控制器推进位置。持枪时副手采用逆向运动学，`handGap` 表示手腕到目标的世界空间距离。
- [speech.mjs](speech.mjs) 接受 `node tools/lip-sync.mjs line.json --face actor --out mouth.json` 生成的一条 JSON 表情轨道。按过场的绝对秒数采样，包含轨道起始偏移。台词覆盖张口、圆唇和微笑三个通道，设 `a.options.speech = null` 恢复表情。2.4 秒的样例仅包含口型时间数据，旁白音频和播放时钟由游戏提供。

衣摆由骨骼驱动，头发带有跟随摆动。需逐套检查各动作中的接触和穿插。对称口型只能近似表现下唇内卷和左右不对称的嘴角拉伸。请在目标设备上分开测量包体、首个精模画面、替换开销和常驻内存。

本示例和文档由项目在 AI 辅助下编写，采用 Apache-2.0 许可。
