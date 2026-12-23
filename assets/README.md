# 素材实现

## 冷杉

[枝序](abies/runtime/fir-growth.ts)用同一个种子生成树干、轮生枝和末梢。针叶按小枝实例化，银杏和挂饰从[枝叉位置](abies/runtime/arrange.ts)选取支点。避让时局部弯曲相邻枝条。树顶纸星及缠绕的灯串在世界坐标中给雪地和飘雪提供光源。

## 篝火

[柴堆](campfire/runtime/logs.ts)和[火床](campfire/runtime/bed.ts)使用独立的劈裂纹理、炭层和余烬遮罩。[火焰](campfire/runtime/flame.ts)在柴堆的深度范围内做体积采样。[火星](campfire/runtime/sparks.ts)与[木柴爆裂声](../src/sound/embers.ts)共享事件种子，声音按传播距离延迟。

## 围巾

[针图](scarf/design/chart.json)以列和行记录颜色。雪人使用[单独的绕颈曲线](../src/christmas/scarf.ts)，先挂在后颈，长端再绕一圈并穿入前襟。为适应颈围，中段增加三次 96 行的重复花纹，保留两端的图案。布面贴着肩部展开，垂尾和流苏随风偏转。

通用[双人围巾](scarf/runtime/scarf.ts)与雪人共享纱线模型。需要更新平铺贴图时，用安装了 NumPy、Pillow 和 SciPy 的 Python 运行 [bake_wool.py](scarf/tools/bake_wool.py)。海湾使用实时生成的材质，构建时无需 Python。

## 制作命令

从项目根目录运行。静态 GLB 留给建模软件使用，网页直接运行 TypeScript 模型。下列命令会更新相应的设计或模型文件。

| 命令 | 输出 |
| --- | --- |
| `npm run assets:chart` | 从可编辑针图生成 [SVG](scarf/design/chart.svg) |
| `npm run assets:chart -- --from-source` | 从[图案算法](scarf/tools/chart-source.ts)重写针图 JSON 和 SVG |
| `npm run assets:spec` | 冷杉和篝火的几何与材质规格 |
| `npm run assets:models` | 三件素材的静态 GLB，火焰、灯光和风场由场景实时计算 |
