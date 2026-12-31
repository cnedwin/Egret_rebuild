# Egret Migrate：把白鹭 5 游戏变成白鹭 7 游戏

[English](README.md) | 简体中文

`egret-migrate` 把经典白鹭 5 网页游戏，以及 Cocos Creator 3.8 的 2D 游戏，变成**白鹭引擎 7** 的游戏：画面和玩法照原样，代码换成白鹭 7 的，以后可以继续开发。你只要运行一条命令，重写和对照都由它调用你电脑上的 AI 来做。

## 重写一款游戏

电脑上要有这三样：

- [Node.js](https://nodejs.org) 26 或更新的版本。运行 `node --version` 能看到现在是几，比 26 小就到官网下载安装包装上；
- [Git](https://git-scm.com) 2.34 或更新的版本。运行 `git --version` 能看到现在是几；
- 一个编程 Agent，也就是会自己写代码的 AI：Claude Code、Codex 或 WorkBuddy。装着 ChatGPT 或 Claude 的桌面应用也行，里面就带着 Codex 或 Claude Code。工具自己会找到它，不用另外配置。

然后一条命令就够了。在旧工程的文件夹里运行，也就是有 `egretProperties.json` 的那个文件夹。Cocos Creator 的游戏，就是有 `assets` 和 `package.json` 的那个，里面还要有[一份网页版](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/COCOS.zh-CN.md)：

```sh
npx --yes @egret/migrate@1.7.1 auto
```

Windows 上如果提示“禁止运行脚本”，把 `npx` 换成 `npx.cmd`，或者改用“命令提示符”。

它自己玩一遍原作，再让 Agent 照着重写，直到新旧两个游戏玩起来一样。新工程放在旧工程旁边，旧工程不会改动。过程可以在浏览器里看着，做完就能在那里试玩新旧两个游戏，还会有一个可以直接放到网站上的文件夹。

第一次要先下载约 300 MB 的工具，以后不用再下。之后小游戏约一小时，大游戏要好几个小时。用的是你自己的 Agent 额度：包月的账号不另外收钱；按量付费的话，实测一款 20 个类的小游戏，Claude Code 干的那部分约合 35 美元，做完以后再提一个小要求约合 1 到 2 美元。电脑上有几种 Agent 时会一起用，只想用一种就加上 `--agent codex`、`--agent claude` 或 `--agent workbuddy`。

**只想重写一款游戏，看到这里就够了。** 它会做什么、哪里可以由你参与，见[自动重写整个游戏](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/AUTO.zh-CN.md)。

## 还能做什么

| 命令 | 得到什么 |
| --- | --- |
| `auto` | 上面说的：一条命令重写整个游戏，并和原作逐屏对照 |
| `guard`、`web` | 给重写好的游戏用。`guard` 在改动以后把前后两个版本各玩一遍，指出玩家会注意到什么；`web` 做出可以直接放到网站上的文件夹 |
| `study`、`rewrite`、`review` | 同样的白鹭 7 游戏，由你一步一步来做：一个可以继续开发的 [Egret Wing](https://github.com/cnedwin/Egret_rebuild#play-a-template-in-egret-wing) 工程。Egret Wing 是做白鹭 7 游戏的工具，能改、能预览，也能导出到各个平台。图片、声音、数据、界面、骨骼（龙骨 2 到 5.6）、粒子和 Tiled 地图按规则转换，微信好友排行沿用原来的排行程序，游戏的行为由你或 Agent 对着原作重新写 |
| `port`、`compare` | 原样运行的老游戏，仍带着自己的白鹭 5 模块，由白鹭 7 画出舞台。它还是白鹭 5 工程：要改就改旧源码，再移植一次 |
| `inspect`、`convert`、`verify` | 只用到受支持接口的工程，按规则改用白鹭 7 的显示对象 |

Migrate 1.7.1 默认使用引擎 7.7.0。`auto`、`guard` 和 `web` 自己会准备好引擎，其余命令要你先备好：运行 `npx --yes @egret/migrate@1.7.1 doctor` 核对本机找到的是哪一个。要指定其他构建，可给 `doctor`、`inspect`、`convert`、`port`、`study` 或 `review` 加上 `--engine ./egret2d.mjs`。`rewrite` 不接受这个参数。

一步一步重写时这样开始：

```sh
npm install --save-dev --save-exact @egret/migrate@1.7.1 @egret/2d@7.7.0 typescript@5.9.3 playwright-core
npx egret-migrate doctor
npx egret-migrate study --source ./old-game --out ./study
npx egret-migrate rewrite --source ./old-game --study ./study --out ./new-game
```

`study` 读完源码，在浏览器里实际玩一遍原作，列出游戏做的每一件事。`rewrite` 建出新工程，一打开就能看到老游戏的全部界面，工程里的 `design.md` 写着还有什么要重写。每写好一部分，就用 `review` 让新旧两版执行相同的步骤，指出哪张画面、哪句文字、哪个声音不同。每一步的做法见[重写白鹭 5 游戏](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/REWRITE.zh-CN.md)。

## 让老游戏继续运行

```sh
npx egret-migrate port --source ./old-game --out ./ported
npx egret-migrate compare --ported ./ported --old ./old-game --out ./compared
```

`./ported/web` 就是移植好的网页游戏，`./compared/index.html` 并排显示两边的画面。支持白鹭 5.1.0 到 5.4.1 的工程和已发布的网页版。选项、步骤脚本和限制见[移植白鹭 5 游戏](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/PORT.zh-CN.md)。

全部报错代码见[诊断码说明](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/DIAGNOSTICS.zh-CN.md)。

## 面向 AI 编码 Agent（Codex / Claude Code / WorkBuddy）快速上手

`egret-migrate` 也是供编程 Agent 使用的技能：导出以后，它们就知道每条命令该怎样用。

只有成功转换到龙骨 7 的工程才会复制命令行包内的三个龙骨 7.1.2 播放模块。这三个文件与 7.1.0 和 7.1.1 逐字节一致。技能 ZIP 仅含指引。

经典工程声明了 dragonBones 时，在 `inspect` 和 `convert` 中都传入 `--auto-bones`，检查 `conversion.json` 的 `original.bones[].playback`。名称有歧义时通过 `--bones` 提供核对后的 RES 三元组映射。在单组映射中添加 `"compatibilityOnly": true` 可保留原有播放器。详见[转换规则和浏览器验证](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.zh-CN.md)。

从 [Migrate 1.7.1 发行页](https://github.com/cnedwin/Egret_rebuild/releases/tag/migrate-v1.7.1) 下载 CLI 归档和便携技能 ZIP。要通过公共 npm 安装 CLI，请运行下面的命令。

```sh
npm install --save-exact @egret/migrate@1.7.1
```

使用 GitHub Packages 时，在项目的 `.npmrc` 中加入 `@cnedwin:registry=https://npm.pkg.github.com`，并用有读取权限的账号登录 GitHub Packages。让 `@egret` 继续使用公共 npm，以便安装引擎。

```sh
npm install --save-exact @cnedwin/egret-migrate@1.7.1
```

一键将内置 Agent 技能导出到 Agent 的 `skills/` 目录（例如 `~/.codex/skills`、`./.claude/skills` 或 WorkBuddy 技能目录）：

```sh
npx --no-install egret-migrate skill --out ./.claude/skills
```

导出后，AI Agent 即可读取 `egret-migrate/SKILL.md`（或中文版 `SKILL.zh-CN.md`）。技能默认重写游戏，做法写在旁边的 `rewrite.zh-CN.md` 里；老游戏只需要重新跑起来时，使用 `port` 和 `compare`；需要转换后的工程时，再使用 `inspect`、`convert`、`rebuild` 和 `verify`。

## 核查 7.7.0 迁移

检查 `doctor` 的 `engine.features.display` 和 `inspect` 的 `routes.targetHost.display`。用 `--with migrate-full,display` 构建带显示模块的引擎。对照重叠控件的排序与点击目标、透明像素、缓存失效和离场重入。7.5 或精简构建的点击可能回退到几何范围。保留同步 `drawToTexture`。只有在能等待结果的 Web 代码中才显式用 `drawToTextureAsync` 读取已绑定本局引擎的对象。即使开启 `--strict-api`，可选显示功能的提示也不会阻止转换。请逐项核对 `engineReview.hosts.web.pending`。

使用 `inspect --source ./old-game --target-host web --engine ./egret2d.mjs` 核对实际引擎的 `CustomFilter` 支持和图片尺寸。查看 `routes.targetHost`。检查旧 Android 适配器时，改用 `--target-host legacy-android` 并去掉 `--engine`。该适配器的页数和像素限制只适用于它本身。

`review` 分开检查直接和离屏绘制。指定 WebGPU 后回落到 WebGL2 会导致检查失败。`compare` 报告缺图、半尺寸绘制、着色器预算警告和重复上传。`rewrite` 生成的加载画面只预热已加载的首屏图片，最多四页。预热失败时仍可在绘制时上传。

自动发现仅选择本地版本为 7.7.0 的 `egret2d.mjs` 或 `@egret/2d`。要指定其他构建，可用 `--engine` 或 `EGRET_MIGRATE_ENGINE`。用 `egret-migrate doctor --engine ./egret2d.mjs` 核对引擎版本和 SHA-256。`rebuild` 沿用原工程锁定的引擎。要升级到 7.7.0，运行 `egret-migrate upgrade --source ./converted --engine ./egret2d.mjs --engine-version 7.7.0 --out ./upgraded`。核对 `conversion.json` 中的 `previousTarget` 和 `target`，在新目录复测同一场景和存档，并单独保留旧版结果。

已有工程锁定 7.3.2、7.4.0、7.5.0 或 7.6.0 时，重建仍支持符合要求的独立 RES KTX2 图片。升级到 7.7.0 时，请保留原目录，核对工程 ID，并在同一浏览器、协议、主机和端口下先存档，再用升级版读档。

### 在 Web 中使用独立 KTX2 图片

选用支持 KTX2 的白鹭 7.7.0 浏览器包。在 RES 中将已有文件声明为 `image`，扩展名用小写 `.ktx2`。每个文件仅含一张 2D sRGB UASTC 4×4 图片，且只有一个 mip 级别。带透明通道时，须将颜色分量乘以 Alpha 并设置预乘标记。Migrate 保留原始字节，不会自动把 PNG 压缩成 KTX2。查看 `gap-report` 和 `convert` 对无效文件、扩展名与内容不符和用作图集页等情况的提示。图集、位图字体、需要逐像素读取的图片和原生项目请保留 PNG。

仅当工程含有这类图片时，Migrate 才会将校验过的 Basis Universal 2.50 转码器复制到 `web/basis/`。核对 `conversion.json` 的 `ktx2` 中列出的图片和运行时文件。一并保留 JS、WASM、`LICENSE.txt` 和 `NOTICE.txt`。通过 HTTP 或 HTTPS 提供游戏，在内容安全策略（CSP）中允许 `blob:` Worker。容器检查通过后，还须在目标浏览器中实测解码和显示。

### Migrate 1.3.0 的龙骨绘制

请从原工程重新转换，将 CSS 纯色背景放在透明画布后方。对照加色特效，并检查切换旋转附件时是否保留着色。开启平滑时，白鹭 7.2.7 起的共享 WebGL2 和 WebGPU 宿主可使用 `linear-srgb`。默认在子区域内采样（`region`）。当图集只绑定一次、没有旋转区域、所有区域的透明留边均通过检查且纹理与矩形匹配时，Web 可使用 `page` 配合 `linear-srgb`。7.2.6 浏览器包回退到 `linear`。原生即使遇到有透明留边的图集，也须使用 `region`，滤波限于 `linear` 或 `nearest`。使用 `pixel-crisp` 可选用最近邻采样。

Migrate 1.3.0 按白鹭 5 的经典变换换算插槽颜色。闪白在所有纹素上与白鹭 5 一致，其他着色也接近白鹭 5，但纯乘数着色与此前的转换结果不同。乘数加偏移超过满量程的着色会被截断，并列为 `MIGRATE_DRAGONBONES_TINT_CLAMPED` 发现。多段缓动曲线会播放每一段，格式不符的曲线以 `MIGRATE_DRAGONBONES_UNSUPPORTED` 拒绝。用旧版本转换的游戏保留原有颜色和曲线，重新转换后才会更新。

### 资源与可选模块

目标为 7.2.6、7.2.7、7.3.0、7.3.1、7.3.2、7.4.0、7.5.0、7.6.0 或 7.7.0 时，如果非交错的 8 位 RGB 或 RGBA PNG 满足浏览器纹理限制，且首个 IDAT 前仅有一个非空 caBX 块，可以保留原始字节。每个块都须通过 CRC 校验。加载不会验证凭证真伪。如果工程锁定的引擎早于 7.2.6，或图片需要重新编码，请保留原图，另用兼容的运行时副本。

参照 `egret-migrate compatibility --source-version 5.2.7 --symbol eui.TextInput` 查询游戏所用版本、接口及其要求。查看 `gap-report` 的 `adapters`，核对自定义模块和重复的宿主调用，再用 `inspect` 检查选中的脚本。使用 `convert --strict-api`，让报告中的接口和引擎功能缺口阻止转换。

分析别名和静态 EXML 字符串时，单独安装 `typescript@5.9.3`，用 `--typescript <path-to-lib/typescript.js>` 指定文件。CLI 会按锁定的 SHA-256 校验编译器。工具可预编译赋给已识别 EUI 控件 `.skinName` 的匿名 EXML 字面量和同文件常量。内联皮肤的部件在上舞台前即可访问。请在目标构建中实测动态绑定、点击页签、文本输入和页面切换。动态生成的 XML 需单独适配。

受支持的 5.0.15、5.1 或 5.2 工程缺少 `manifest.json` 时，在 `gap-report`、`inspect` 和 `convert` 中同时使用 `--auto-source-order` 和 `--typescript`。核对 `sourceOrderPlan` 并实测启动。若顺序有疑问，可改用 `--source-order <order.json>`。只有复核了报告提示的旧版 sRGB 配置，才给 `gap-report` 和 `convert` 加上 `--allow-legacy-srgb`。未知或非 sRGB 配置需重新导出。请对照原版核实颜色。

`rebuild` 和 `upgrade` 沿用已记录的严格检查、自动排序和旧版 sRGB 配置授权。经过语义分析的工程须再次传入 `--typescript`。

请核对实际使用的浏览器引擎文件。默认的 `@egret/2d@7.7.0` 不含位图字体和文本编辑能力。严格转换返回 `MIGRATE_ENGINE_FEATURES` 时，选择含所需模块的同版本引擎。例如，先在本地构建 [v7.7.0 引擎源码](https://github.com/cnedwin/Egret_rebuild/tree/v7.7.0)，将 `ESBUILD` 指向已安装的 esbuild 模块，再从仓库根目录运行以下命令，输出到新目录。

```sh
node tools/pack-single-file.mjs --esbuild "$ESBUILD" --version 7.7.0 --with migrate-full,display --out ./migrate-engine
egret-migrate doctor --engine ./migrate-engine/egret2d.mjs
```

给 `convert` 传入 `--engine ./migrate-engine/egret2d.mjs` 并保留文件的 SHA-256。安装 CLI 和构建引擎是两个独立步骤。

## 常用 CLI 命令

在装了这个包的文件夹里，前面加上 `npx`。在别处，把 `egret-migrate` 写成 `npx --yes @egret/migrate@1.7.1`。

```sh
egret-migrate --version
egret-migrate doctor
egret-migrate auto [--source <白鹭5或Cocos 3.8工程>] [--out <新工程>] [--old <能运行的旧版>] [--agent claude|codex|codebuddy]
egret-migrate guard [--project <新工程>] [--keep]
egret-migrate web [--project <新工程>] [--out <目录>]
egret-migrate study --source <白鹭5或Cocos 3.8工程> --out <新目录> [--old <能运行的旧版>] [--steps <步骤.mjs>] [--view 720x1280] [--query 名字=值]
egret-migrate rewrite --source <白鹭5或Cocos 3.8工程> --study <读懂目录> --out <新工程> [--old <能运行的旧版>] [--id <工程id>] [--title <游戏名>]
egret-migrate review --study <读懂目录> --game <构建好的网页> --out <新目录> [--project <新工程>] [--old <能运行的旧版>] [--steps <步骤.mjs>] [--view 720x1280] [--backend webgpu|webgl2] [--engine <egret2d.mjs>]
egret-migrate port --source <白鹭5工程或网页版> --out <新目录> [--release] [--classic-modules <白鹭5引擎目录>] [--backend webgl2|webgpu|auto]
egret-migrate compare --ported <移植目录> --out <新目录> [--old <能运行的旧版>] [--steps <步骤.mjs>] [--view 720x1280] [--density 1]
egret-migrate gap-report --source <白鹭5旧工程> --merge-manifests --auto-bones
egret-migrate inspect --source <白鹭5旧工程> [--target-host web|legacy-android] [--engine <egret2d.mjs>] --merge-manifests --auto-bones
egret-migrate convert --source <白鹭5旧工程> --out <白鹭7新工程> [--engine <egret2d.mjs> --engine-version <7.x.y> --esbuild <esbuild模块>] --merge-manifests --auto-bones
egret-migrate rebuild --source <可编辑转换工程> --out <新构建目录> [--esbuild <esbuild模块>]
egret-migrate verify [--old <旧版HTML入口>] --converted <白鹭7新工程> --scenario <对照脚本.mjs> [--playwright <playwright模块>] --out <证据目录>
egret-migrate upgrade --source <白鹭7新工程> --out <体验升级工程> --preset hd-smooth
```

通过 `convert` 生成的白鹭 7 工程已自动内置所需兼容桥接模块，无需额外安装其他兼容包即可独立运行。高阶手工组装场景也可按需从本包直接导入 `@egret/migrate/web`、`@egret/migrate/protocol`、`@egret/migrate/theme-factories`、`@egret/migrate/android` 或 `@egret/migrate/scene`。

完整命令参数与适用边界详见：[Egret Migrate 中文说明](https://github.com/cnedwin/Egret_rebuild/blob/migrate-v1.7.1/tools/egret-migrate/README.zh-CN.md)。
