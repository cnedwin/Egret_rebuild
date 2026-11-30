# 原生 World3D 大规模实例组（R6）

独立协商的 E3DB v12 档位将每组活动实例上限从 4,096 提高到 16,384，总上限从 8,192 提高到 24,576，以支持密集植被、粒子场景，但不扩大既有版本的默认范围。组数仍不超过 64，单个桥接包及完整恢复包仍不超过 2 MiB，保持现有几何与纹理预算。大组支持不保证任意场景都能载入；完整恢复包超限时须缩小实际活动范围。

共享游戏显式要求 `world3d.composable` 与 `world3d.composableLargeInstances`，并通过 `createPortableWorld3D(getView, {residentGeometry:true, streamGeometry:true, composableWorld3D:true, composableLargeInstances:true})` 启用。Android、iOS、HarmonyOS 实际渲染器能力版本必须至少为 12。E3DB 实例段组数的第 31 位是独立档位标识，旧版 E3DB、E3D9 和 E3DA 均拒绝。

矩阵、颜色维持独立增量范围及已确认的活动数据；完整重置／恢复使用原先捕获的数据，而非之后修改的实时内容。几何独立驻留。JS 宿主、Android 桥和原生解析器校验行数预算；生产者还将完整附加数据及 HUD 纳入 2 MiB 恢复预算。这是有界协议能力，不是性能结论。

源码回归构造 15,100 个活动实例，验证单行变更、零几何分包、完整恢复，以及拒绝旧版／伪造档位、超限行数及超预算包。原生解析器独立接受带标识的全量与增量数据，拒绝无标识、旧版和超限行数。实体设备的复杂场景验收与本协议测试分开记录。

## 独立的不透明 HDR 实例颜色

真实植被或雪地芦苇可能将超过 1 的亮度写入不透明实例颜色。独立声明 `world3d.composableHdrInstances` 并设置适配器 `composableHdrInstances:true` 后，v12 将 E3DB 实例组数第 30 位设为标识。不透明／裁剪实例的 RGB 分量允许有限 [0,16] 数值，Alpha 仍严格等于 1。v5 归一化加法粒子及 v9 透明 HDR 档位保持独立。原生解码对增量中的新行及保留行使用同一规则；不引入归一化或裁剪源值。既有 Standard 着色器在线性空间乘入实例颜色。本档位独立于行数扩容，未启用另一项大组档位时仍保留原行数上限。
