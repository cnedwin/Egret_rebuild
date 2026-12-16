# 龙骨 7 · Egret Bones 7

[English](README.md) · 简体中文

用独立的播放器加载 Egret Wing 导出的骨骼动画。默认入口只计算姿态和动画事件，无需安装编辑器、浏览器环境或白鹭引擎。游戏可按需接入白鹭 7 的 Mesh2D 和纹理管理。

```sh
npm install @egret/bones
node --input-type=module -e "import { sampleKite } from '@egret/bones/examples/kite'; console.log(sampleKite())"
```

纸鸢升起半秒后，骨骼高度为 12，触发一次 `crest` 事件。示例只采样姿态，无需下载图片。

```js
import { createBonesRig, createBonesPlayer } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const rig = createBonesRig(skeleton, atlasText);
const actor = createBonesPlayer(rig);
try {
  actor.play('rise');
  const events = actor.update(0.5);
  console.log(actor.pose().bones[1].worldY, events[0].name);
} finally {
  actor.dispose();
}
```

修改时间轴、定义关键帧和事件见[制作第一个动作](guide/animate.zh-CN.md)。

## 把角色放进游戏

执行 `npm install @egret/engine @egret/bones`，引擎使用 7.2.6 或后续 7.x 版本。准备运行中的引擎、舞台下的父容器、已解析的 `egret.bones/1` JSON、图集文本和从图页名称到可信图片地址的映射。完整挂载代码、时间单位和释放方式见[播放指南](guide/playback.zh-CN.md)。Agent 可从 [llms.txt](llms.txt) 开始。

## 分发

播放器与引擎、Wing 独立编号。安装包采用所标提交中 Wing 使用的同一份播放源码，原有 Wing 导出工程无需修改。旧 DragonBones 5.x 素材请先在 Wing 中转换。输入骨架 JSON、图集 JSON 和一张 PNG，支持单骨架、局部变换、默认皮肤和图片附件。请保留原件，二进制文件、编辑器工程、嵌套骨架、约束和网格变形不在当前导入范围内。此入口不直接播放旧龙骨或 Spine 原始文件。游戏美术资产需自行取得授权。

### 维护者发布

在干净的检出目录运行 `node Bones/pack.mjs <新目录>`。主干上的 `bones-vX.Y.Z` 标签必须匹配 Bones/manifest.json。发行流程先在空工程验证，再附上通过检查的归档和 bones-release.json。首次发布 npm 需要维护者授权。后续版本在 npm 上为本仓库、`npm-publish.yml` 和 `npm` 环境配置受信发布，使用发行任务给出的标签、源提交及清单摘要从 main 调用该工作流。对外宣布前核对两个 npm 标签和实际下载的包。

采用 Apache-2.0 许可证，详见 LICENSE 和 NOTICE。
