# 龙骨 7 · Egret Bones 7

[English](README.md) · 简体中文

用独立的播放器加载 Egret Wing 导出的骨骼动画。默认入口只计算姿态和动画事件，无需安装编辑器、浏览器环境或白鹭引擎。游戏可按需接入白鹭 7 的 Mesh2D 和纹理管理。

```sh
npm install @egret/bones@7.1.2
node --input-type=module -e "import { sampleKite } from '@egret/bones/examples/kite'; console.log(sampleKite())"
```

使用 GitHub 镜像时，在项目的 `.npmrc` 中加入 `@cnedwin:registry=https://npm.pkg.github.com`，并使用有读取权限的账号登录 GitHub Packages。`@egret` 继续使用公共 npm 源。安装 `@cnedwin/egret-bones@7.1.2`，导入模块和子路径时都使用该包名。两处提供同一套播放器。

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

新项目可执行 `npm install @egret/engine@7.4.0 @egret/bones@7.1.2`。已有项目使用白鹭引擎 7.2.6 或更高的 7.x 版本时，只需安装龙骨。准备运行中的引擎、舞台下的父容器、已解析的 `egret.bones/1` JSON、图集文本和从图页名称到可信图片地址的映射。完整挂载代码、时间单位和释放方式见[播放指南](guide/playback.zh-CN.md)。Agent 可从 [llms.txt](llms.txt) 开始。

## 7.1.2 安装说明

独立播放器仍可脱离 Wing 和引擎使用。Mesh2D 示例现在搭配白鹭引擎 7.4.0。使用 GitHub 镜像时，只把 `@cnedwin` 指向 GitHub Packages，让 npm 从公共源获取引擎。播放器代码与类型声明沿用 7.1.1。

## 7.1.1 新增能力

`@egret/bones/egret` 已补齐 `idleBounds()` 的类型声明。执行 `const mount = prepareBones(skeleton, atlasText)` 后，可调用 `mount.idleBounds()` 按待机姿态缩放角色，排除仅在攻击时出现的特效。返回的骨架坐标矩形已冻结。没有可用的待机姿态时返回 `null`。详见[按待机姿态缩放角色](guide/playback.zh-CN.md#按待机姿态缩放角色)。仍可直接调用 `mount(host)`。

## 7.1 新增能力

多个角色使用同一套骨架时，`createBonesPoseCache` 可以复用姿势完全相同的几何数据。每个角色仍独立计时和触发事件。自定义渲染器可调用 `rig.renderPose(options, { regionBindings: true })` 请求单骨绑定。请逐项检查绘制数据，缺少绑定时使用 CPU 顶点。详见[渲染示例](guide/playback.zh-CN.md)。现有导出文件和常规播放代码无需修改。

## 分发

播放器与引擎、Wing 独立编号。安装包采用所标提交中 Wing 使用的同一份播放源码，原有 Wing 导出工程无需修改。旧 DragonBones 5.x 素材请先在 Wing 中转换。输入骨架 JSON、图集 JSON 和一张 PNG，支持单骨架、局部变换、默认皮肤和图片附件。请保留原件，二进制文件、编辑器工程、嵌套骨架、约束和网格变形不在当前导入范围内。此入口不直接播放旧龙骨或 Spine 原始文件。游戏美术资产需自行取得授权。

### 维护者发布

在干净的检出目录运行 `node Bones/pack.mjs <新目录>` 可检查本地构建。正式发布时，在已合入 `main` 的提交上推送与 `Bones/manifest.json` 一致的 `bones-vX.Y.Z` 标签。发行任务核对 GitHub 上的测试归档和 `bones-release.json` 后，自动启动 `main` 上的 `npm-publish.yml` 并等待结果。

受信发布流程将 `@egret/bones` 发布到 `latest`。独立作业在空工程中不指定版本安装，核对版本和源提交，再运行风筝示例。随后工作流补齐缺失或落后的 `next`，读回两个标签。若 `next` 已指向更高版本的预览版，则保留该版本。中断恢复见[发行指南](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/Cns/docs/release-archives.md)。

采用 Apache-2.0 许可证，详见 LICENSE 和 NOTICE。
