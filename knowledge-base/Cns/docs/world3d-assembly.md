# World3D 角色换装与挂件

[English](../../en/docs/world3d-assembly.md) | 简体中文

用 `createCharacterAssembly3D(root, skeleton)` 在[角色动作](world3d-character-motion.md)播放期间更换部件。所有骨骼都要位于 `root` 下。装配器借用角色和骨架。打开 `/examples/open-world/lab.html?name=wardrobe`，在角色行走时切换织金外袍、发冠、护腕。观察步态是否连续，对照装入与释放的次数。

## 全程用代码建模

本例的人体与骨架来自 `kit/figure.mjs`，面部由 `film/head.mjs` 构造，动作和枪由 `motion/walker.mjs` 生成。衣片裁切、织纹、发冠、护腕、灯笼和回廊都在 `wardrobe.mjs` 中构建。这里不需要导入模型或图片。下文的 glTF 检查只供导入其他资产的工作流使用。

若整款游戏采用这条路线，保存生成器版本、种子、配方和差量状态。按体型、服饰和细节档位共享网格与材质，同类场景物件复用实例。先用低细节版本让角色上场，重的几何和纹理分批准备。只把实际用到的入口和代码装入发行包，避免把生成后的模型、贴图、调试样例和离线口型字典一起打包。

检查最终资源清单和压缩后字节数，再测首帧、换装峰值、常驻显存与释放。包里没有模型文件也可能包含很大的内嵌数组。缩小下载量不会自动减少运行时顶点与纹理开销。

## 用角色工坊组装整个人物

角色工坊示例 `examples/open-world/atelier/README.zh-CN.md` 用四个成年人物基准生成脸型、发式、耳廓、体型和服装。可以按种子和序号批量生成，保存调整后的配方，给角色切换动作、持具和口型。工坊模块随示例源码提供，复用引擎的公开接口。

单人加载器首次准备近景角色时先展示远景替身。多人调度器需要先请求 `far` 才会展示替身。替身没有精细表情。用工作线程准备头部网格、表情和贴图，在场景一侧创建渲染资源。穿脱外袍复用同一骨架。改变细节档位会替换角色对象，游戏需要恢复动作和装备。

工坊的 `choose` 将头部和身体保持在同一原型内。可以锁定局部特征、撤销编辑并对照效果。用 `writeIdentity(recipe, { pinRevision: true })` 保存版本 2 配方，旧存档也用 `readIdentity` 读取。用 `actions.hold` 指定双手握点，`actions.setGround` 设置小幅局部地面高差，`options.speechWeight` 调整口型强度。

多人场景用 `createActorRoster` 创建调度器，每帧推进一次。给配套工作线程传入 `prepareBody` 和 `prepareOutfit` 可后台生成身体、衣料网格和织锦。在 `stage` 中换装与预热，在同步 `commit` 中接入场景。启用可选的 `splitAssembly` 将近景绑定拆到多帧，并预留更长的出场准备时间。每帧配额限制操作次数，需分别测量绑定、首次绘制和总等待。

## 穿上外衣并佩剑

游戏提供角色骨架、衬衣部件和没有父节点的剑。`acquire(slot)` 由游戏实现，加载外衣后返回没有父节点的网格、按资产关节顺序排列的骨名和释放资源的方法。此处剑的资源仍归游戏管理。

```js
import { createCharacterAssembly3D } from '@egret/engine/world3d';

const wardrobe = createCharacterAssembly3D(root, skeleton);
await wardrobe.equip('shirt', shirt);

const changed = await wardrobe.apply({
  coat: async ({ slot, cancelled }) => {
    const item = await acquire(slot);
    if (cancelled()) {
      item.release();
      return null;
    }
    return {
      node: item.mesh,
      skin: true,
      jointNames: item.jointNames,
      hide: ['shirt'],
      release: () => item.release()
    };
  },
  sword: { node: sword, joint: 'hand.R' }
});

function takeOffCoat() {
  return wardrobe.equip('coat', null);
}
```

外衣加载期间，角色仍穿着衬衣。外衣和剑同时出现。稍后调用 `takeOffCoat()`，衬衣重新显现。`get(slot)` 返回已装配的节点，即使它正被遮住。空槽返回 `undefined`。

- 每件部件都要提供独立且没有父节点的 `node`。刚性挂件通过 `joint` 指定唯一的骨名，剑柄位置用该骨骼的局部坐标表示。未指定挂点时，部件挂在角色根节点下。
- 设为 `skin: true` 时，传入带关节索引和权重的单个 `Mesh3D`。把资产里的骨名按原顺序传给可选的 `jointNames`，即可核对骨骼顺序。每个顶点需要四个合法索引，零权重对应的索引也要合法。权重非负且总和为 1。装配器复用角色骨架，默认沿用网格的 `bindMatrix`，也可以在部件上指定元素有限且可逆的 4 × 4 绑定矩阵。衣服不会自动重定向。`skin` 和 `joint` 互斥。
- `hide` 遮住的是整个槽位。只想遮住躯干时，先把躯干拆成独立部件。被隐藏的部件不再遮挡其他部件。遮挡关系不能成环。最多 128 个活动槽位，每次最多更新 128 项，每个遮挡列表最多 128 个名称。名称最长 256 个 UTF-16 码元。

## 分步加载与释放

1. 先装配基础服装。需要同时生效的部件放入一次 `apply`。独立部件分别调用 `equip`。传入 `null` 卸下部件。
2. 在耗时操作前和每次等待后检查 `cancelled()`。新请求只要涉及待装配套装中的任一槽位，整套待装配请求就失效。无关请求可以独立完成。加载或校验失败时，旧装保留，调用方可通过 `catch` 处理错误。换装成功返回 `true`，请求被取代或因装配器销毁而失效时返回 `false`。
3. 加载器自行释放已经取得但没有交出的资源。已交出的部件通过 `release()` 归还资源，卸下、丢弃或迟到的部件都要考虑。`release()` 应同步执行并避免抛错。释放旧部件时，新部件已经装好。其他部件仍在使用的共享贴图应继续保留。角色退场时同步调用 `wardrobe.dispose()`，使未完成的请求失效，卸下部件并恢复原有绑定。角色骨架仍由游戏管理。

每份带释放回调的部件描述只交付一次。从对象池重新取出节点时，请创建新的部件描述。同步释放回调抛出的最近一次异常可从 `lastReleaseError` 读取，已经生效的换装会保留，后续归还也会继续。

## 导入表情与校验蒙皮权重

两个 glTF 网格可以共用形变数据，并在各自的 `extras.targetNames` 中赋予不同含义。导入后各自保留名称。几何数据和实际生效的名称相同，仍可共用缓存。换头后，按新网格的目标重新绑定表情播放器，更新[头部材质](world3d-characters.md)。

若要拒绝不兼容的资产，给 `loadGltf3D` 或浏览器入口 `loadGltfFromUrl3D` 传入 `{ strictFourInfluences: true }`。两个入口都会拒绝额外的关节或权重组，以及没有配对的 `JOINTS_0` 或 `WEIGHTS_0`。默认仍只读取第一组。导出前请把每个顶点的权重精简到最多四项，再归一化。

## 按普通话读音制作口型

把下面的时间表保存为 `line.json`。时间以台词开头为零点，单位为秒。将生成的表情轨加入[过场](world3d-cutscene.md)，并将角色表情命名为 `hero`。

```json
[
  { "start": 0, "end": 0.5, "text": "妈妈" },
  { "start": 0.5, "end": 1.1, "text": "银行", "pinyin": "yin2 hang2" }
]
```

```sh
node tools/lip-sync.mjs line.json --face hero --at 4.2 --out mouth.json
```

离线工具按单字取 `kMandarin` 的第一个读音，忽略声调。遇到多音字，可以用空格分隔的 `pinyin` 指定整条文字的读音。这里的“行”读 háng。未收录的字使用中性嘴形。工具依据已有时间表估算口型，不会自动把文字与录音对齐。

读音来自 [Unicode 17.0.0 Unihan](https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip)，© 2025 Unicode®, Inc. Unicode-3.0 许可全文见 `tools/lip-sync/mandarin.txt`。
