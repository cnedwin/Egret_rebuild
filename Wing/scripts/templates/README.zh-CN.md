# 官方模板制作流程

Wing 的官方模板是 Wing 工作室按书面需求完整做出、再打磨到 Wing 模板标准的游戏（见[官方模板](../../docs/ARCHITECTURE.zh-CN.md#官方模板)）。这个文件夹存放这条流程用到的脚本，以及流程发给工作室 AI 的修改要求。最初几个模板是用这些脚本放在临时文件夹里的副本做出来的；现在它们收在这里，去掉了运行机器上的路径，下一个模板可以按同样的方式制作。

会调用 AI 的脚本要消耗 AI 的额度，不属于测试套件。导入脚本有测试，用一个小型的暂存游戏来跑（`tests/template-import.test.mjs`）。

| 文件 | 作用 | 是否调用 AI |
| --- | --- | --- |
| `template-polish.mjs` | 在 Wing 工作室里对一款游戏依次执行一组修改要求，然后试玩、运行规则测试并读取上线准备情况 | 是 |
| `curate-requests.json` | 整理要求（第 1 条）和界面要求（第 2 条），用中文写，和 Wing 平时问 AI 的语言一致 | — |
| `shrink-art.mjs` | 在不改变玩家所见的前提下缩小游戏美术：风格图转成宽 1024 像素的 JPEG；超过 600 KB 的图标缩到 512 像素；超过 300 KB 的不透明图片转成同尺寸的 JPEG，所有提到它文件名的地方随之改名；其余 PNG 无损重新存储 | 否 |
| `check-template.mjs` | 按模板标准检查暂存或已导入的游戏，不含导读和英文设计文档 | 否 |
| `import-template.mjs` | 把暂存游戏连同英文设计文档、导读和文件声明导入 `Wing/games/<id>/`；`--dry-run` 不写任何文件 | 否 |
| `example-config.json` | 《潮光显影》的导入配置，作为示例 | — |
| `example-briefs.json` | 《潮光显影》的需求，作为 `scripts/studio-benchmark.mjs` 需求列表的示例 | — |
| `adopt-studio.mjs` | 手动修复工具：挂载一个在最后一步失败的工作室文件夹 | 否 |

## 开始之前

- Node.js 26.7.0，并安装和构建 Wing：`cd Wing && npm ci --ignore-scripts --no-audit --no-fund && npm run build`。
- Microsoft Edge 或 Google Chrome。Wing 会在它们的默认安装位置查找；装在别处时，把 `WING_BROWSER_EXE` 设为浏览器的路径。
- 一个能写游戏的本机 AI（Codex 或 Claude Code），并按 Wing 的 AI 模型中心的用法登录好。
- 仓库之外的一个工作文件夹，下文记作 `<work>`，用来放需求、工作室的 Wing 主目录、暂存的游戏和导读。里面的内容都不提交。

下面的命令都在仓库根目录运行。

## 流程

### 1. 在工作室里构建

用中文写每个模板的需求，放进一个列表，格式见 [`example-briefs.json`](example-briefs.json)：是什么类型的游戏；代码按系统分模块、内容全部是数据；内容的规模；以及它的惊艳点，惊艳点在游戏自己玩的时候也要看得到。然后完整构建：

```sh
node Wing/scripts/studio-benchmark.mjs --briefs <work>/briefs.json --out <work>/batch-a --agent codex --build whole --rounds 1
```

完整做一款游戏要两到四个小时。几个需求列表可以同时构建，每个用自己的 `--out`。每次运行都会启动一个独立的 Wing，主目录在 `<out>/home`：它的构建记录在 `<out>/home/builds.json`，日志就是命令的输出；工作台的构建队列列出的是它所在的 Wing 主目录里的构建。做好的游戏在 `<out>/home/games/<项目 id>`，`<out>/results.json` 写明项目 id、用时和试玩看到的情况。

### 2. 整理

```sh
node Wing/scripts/templates/template-polish.mjs --home <work>/batch-a/home --project <项目 id> \
  --requests Wing/scripts/templates/curate-requests.json --only 1 --out <work>/polish/<id>-curate
```

`curate-requests.json` 的第一条要求在玩法、手感、数值和美术风格不变的前提下达到模板标准：内容只从 `tables.json` 和 `tuning.json` 读取；代码没有读取的表要么接上、要么删掉；惊艳点有规则测试，并在打开“减少动态效果”时简化；`release.json` 中英文齐全，有画好的图标；记录关键时刻；制作人员表写明工作室的 AI。每次运行把 AI 的回复存进 `results.json`，进度写进 `polish.log`，结束后的试玩、测试和上线准备情况写进 `summary.json`，试玩截图放在 `final/` 下。

### 3. 界面

同一条命令，换成 `--only 2` 和另一个 `--out`：AI 先读 Wing 的界面规范，在设计文档里写出 `## 界面` 一节，包括游戏的设计令牌和每个画面唯一的主操作，再用 `wing.ui.theme` 设定这些令牌，并修好 Wing 在手机尺寸上测出的问题（小于 12 CSS 像素的文字、小于 44 像素的按钮、互相重叠或压住暂停按钮的控件）。

### 4. 独立评审

由另一个 AI 评审，不能是构建这款游戏的那个：它读 `design.md`、`plan.json`、数据表、模块和测试，以及最近一次的 `summary.json` 和截图，并试玩游戏；然后用中文写出带编号的修改清单，每一条写明哪里有问题、问题在什么位置、怎样算改好，整份清单作为一条要求存成列表 `<work>/review/<id>.json`。再由构建它的 AI 按清单修改：

```sh
node Wing/scripts/templates/template-polish.mjs --home <work>/batch-a/home --project <项目 id> \
  --requests <work>/review/<id>.json --out <work>/polish/<id>-review
```

### 5. 最终一致性检查

最后一条要求让设计文档、计划、数据表、商店信息和测试所写的内容与代码的实际行为一致，例如：

```text
核对 design.md、plan.json、tables.json、release.json 和规则测试与代码是否一致：文档写了而代码没有做到的，以代码的实际行为为准改文档，或补上代码，不删玩法；玩法、数值和美术风格保持不变，测试全部通过。
```

把它存成只有一条要求的列表，按第 4 步的方式运行。这一次的 `summary.json` 应当没有 `bootError`、没有失败的测试，上线准备达到模板标准的要求；第 7 步核对导读时发现的问题也回到这一步来改。

### 6. 暂存并缩小美术

把游戏复制到暂存文件夹，在那里缩小美术，不要改工作室主目录里的游戏：

```sh
cp -r <work>/batch-a/home/games/<项目 id> <work>/stage/<id>
node Wing/scripts/templates/shrink-art.mjs <work>/stage/<id>
node Wing/scripts/templates/check-template.mjs --dir <work>/stage/<id>
```

导入脚本只从暂存文件夹里取游戏自己的文件：顶层文件、`src/`、`tests/`、`assets/`、`tools/`、`checks/`、`scripts/`，以及 `.wing/shots/` 里的试玩截图。`check-template.mjs` 把检查结果输出为 JSON；游戏缺少模板标准的某一项时，退出码为 1。

工作室里的 AI 把每张图都存成 PNG，手绘风格的每一笔都无损保留，一张 1360×765 的背景就占 2.8 MB。2026 年 12 月 8 日，`shrink-art.mjs` 把十一个官方模板从 247.6 MB 缩到 163.4 MB：72 张不透明图片转成了 JPEG，另外 342 张 PNG 以相同像素重新存储。`release.json` 列出的图片仍保留 PNG，因为商店只收 PNG。运行之后要跑一遍游戏自己的测试：原来要求图片必须是 `.png` 的测试，现在会遇到 `.jpg`。

### 7. 英文设计文档和导读

在 `<work>/guides/<id>/` 里写：

- `design.md`：工作室中文设计文档的英文版，章节、图片、声音和检查项都与中文版相同（`tests/templates.test.mjs` 用 `designSummary` 比较两份）；
- `GUIDE.md` 和 `GUIDE.zh-CN.md`：中英文导读，说明每个模块、系统和数据表，惊艳点是怎样做出来的，怎样扩充内容，并写明模板达到的标准和用到的引擎功能。

写导读时，每一句都要对照模板的文件核实，并运行它的测试。核对时发现的不一致，在导入之前回到第 5 步改游戏。

### 8. 导入

把 [`example-config.json`](example-config.json) 复制为 `<work>/<id>.config.json` 并填好。`source` 和 `guides` 相对于配置文件所在的文件夹；`guides` 默认为 `guides/<id>`。

| 字段 | 内容 |
| --- | --- |
| `source` | 暂存游戏的文件夹 |
| `id`、`name` | 模板的 id（小写短横线格式）和英文名 |
| `exampleOf` | 它作为范例的骨架，取 `Wing/server/skeletons/` 中的一个 |
| `wow` | 惊艳点，`zh` 和 `en` 各一份 |
| `date` | 写入 `createdAt` 和 `updatedAt` 的日期，ISO 格式 |
| `shots` | 从 `.wing/shots/` 保留的试玩截图；第一张是卡片封面 |
| `omit` | `wing.project.json` 里会误导模板读者的字段 |
| `role` | 文件在声明文件里的来源说明：谁构建的、依据什么、改过什么 |
| `guideRole`、`designRole` | 导读和英文设计文档的来源说明：谁写的、依据什么 |

先试运行，再导入：

```sh
node Wing/scripts/templates/import-template.mjs --config <work>/<id>.config.json --dry-run
node Wing/scripts/templates/import-template.mjs --config <work>/<id>.config.json
```

试运行会读取并检查全部内容，列出将要写入的文件，但不写任何东西。正式导入会替换 `Wing/games/<id>/`，以及 `contributions/egret-wing.json` 里这个模板的声明（`--contributions` 可以指定另一个声明文件，`--repo` 可以指定另一个仓库检出）。文本通过 `tools/write-repository-text.mjs` 写入；文件里游戏自己的地址 `/games-live/<项目 id>/` 会换成模板的 id。如果游戏的文本里有制作机器上的路径，或者缺少英文设计文档或导读，导入会被拒绝，不写任何文件。

### 9. 加入列表并测试

把 id 按项目主页的排列顺序加进 `Wing/server/workspace-manager.mjs` 的 `FEATURED_TEMPLATE_IDS`，并加到 `Wing/docs/ARCHITECTURE.md` 和 `Wing/docs/ARCHITECTURE.zh-CN.md` 的模板表里。然后运行模板标准测试：

```sh
cd Wing && node --test tests/templates.test.mjs
```

### 10. 提交拉取请求

在单独的分支上添加一个中英文的 `changes/<name>.json` 条目，推送前运行仓库检查：

```sh
node tools/format.mjs --check
EGRET_METADATA_BASE=origin/main node tools/contribution-metadata.mjs --merge
node tools/check-push.mjs --committed
```

拉取请求里写明模板由哪份需求、哪个 AI 构建，用了多长时间，经过了哪几轮打磨和评审修改，以及哪些内容没有核实。

## 最后一步失败的构建

`adopt-studio.mjs` 用来挂载这样的工作室游戏：它的文件夹已经复制进 Wing 主目录，但构建在最后一步失败了，例如在 Windows 上，AI 留下的程序占着旧文件夹。它写入 Wing 挂载时在移动文件夹之后写的内容：`wing.project.json`、改成游戏自己地址的槽位、布局、作品活体设定集、第一个修订版本和对话记录。

```sh
node Wing/scripts/templates/adopt-studio.mjs --home <work>/batch-a/home --studio <工作室 id> --project <项目 id> \
  --briefs <work>/briefs.json --brief <需求 id> --skeleton <骨架>
```

它仍然是手动工具，只对已经失败的运行手动执行一次，不属于 Wing 本身。Wing 现在在工作文件夹被占用时也会保留做好的游戏；恢复被中断的构建属于工作台的功能，不由这个脚本完成。
