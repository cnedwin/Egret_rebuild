# 白鹭引擎 7 · 墨羽智能
# Egret Engine 7 — Visual Identity v1.0

## 交付文件 / Deliverables

- **brand-guide.pdf**：完整可打印品牌视觉规范；**brand-guide.html**：同内容的可编辑规范源文件。
- **brand-preview.png**：使用实际 SVG 渲染的品牌预览板；brand-preview.html 是其可编辑布局。
- **svg/**：33 个正式矢量标志，所有文字都已转换为可编辑轮廓，不嵌入位图，不依赖系统字体或网络。
- **png/**：50 个透明 PNG 导出和 1 个多分辨率 ICO。适用于网页、README、社交头像及不直接支持 SVG 的工具。
- **brand-tokens.json / brand-tokens.css**：开发者可直接使用的色彩、字体、间距等品牌变量。
- **source/**：曲线、字标数据和重建脚本。SVG 本身即为正式可编辑矢量源，不要求安装生成工具。

## 建议入口 / Recommended files

| 用途 | File |
|---|---|
| 英文正式主标（叠放） | svg/egret7-stacked-en.svg |
| 英文网站 / 文档横标 | svg/egret7-horizontal-en.svg |
| 中文横标 | svg/egret7-horizontal-zh.svg |
| 独立白鹭图形 | svg/egret7-mark-color.svg |
| 深色背景白鹭图形 | svg/egret7-mark-reverse.svg |
| 单色、丝印、雕刻 | svg/egret7-mark-mono.svg / svg/egret7-mark-white.svg |
| 头像、应用入口 | svg/egret7-icon.svg / svg/egret7-icon-dark.svg |
| 小尺寸图形 | svg/egret7-compact-mark.svg |
| 标签图标 | svg/egret7-favicon.svg / png/egret7-favicon.ico |

标准组合文件的颜色后缀：无后缀为浅底主色，-reverse 是深底白+亮青，-mono 是墨黑，-white 是纯白。独立图形的主色文件显式标为 -color。

## 设计原则 / Design rationale

从历史 Egret Labs 书法白鹭标志和已选定的第一款视觉设计出发，保留原字母形体、左向长喙、S 形颈部、优雅的笔墨轮廓。原有三处空心节点和青色羽脉保留，内侧仅增加两个更小的连接节点，借由可追踪的神经连接表达 AI 与上下文协作；避免具象芯片、实心大节点或过量科技装饰。数字 7 明确表达新世代。AI 元素描述的是品牌理念，并非对任何具体引擎 AI 功能的保证。

Full name: Egret Engine 7 / 白鹭引擎 7. Short name: Egret 7.

历史参考：Egret Labs GitHub 组织标志（https://github.com/egret-labs）；原品牌图形的使用权与商标管理继续服从品牌方的安排。正式字标使用本机已有字体的固定轮廓，不分发字体文件，也不得以相似字体临时重排字标。

## 重建 / Rebuild (optional)

Node: node source/build-identity.mjs
PNG: node source/export-png.mjs (requires sharp installed locally, or set EGRET_SHARP_PATH to its package path).
Existing SVGs are the final assets, not previews. There is no need to re-run tracing or install a font to use them. The original approved direction and current vector are preserved separately from rejected experiments.
