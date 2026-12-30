# 技术来源与第三方代码

[项目介绍](../README.md) · [研发报告](report.pdf) · [原函数对照输入与结果](../verification/measurements/comparison.json)

## 规划及场景表示

- Chen 等人的 [Splat-Nav](https://arxiv.org/html/2403.02751v3) 提供 Splat-Plan 的球体与椭球分离检验、走廊构造与曲线约束思路。作者代码固定至 [e996e229](https://github.com/chengine/splatnav/tree/e996e229daca4e25703a13243541371290a6f7f8)。用于对照的文件存放于 [verification/public](../verification/public)，保留原 [MIT 许可](../verification/public/LICENSE)。
- 项目在 [planner.mjs](../SplatLab/src/planner.mjs) 中实现固定高度的地面 A*、空间索引、分离计算、平面走廊及固定接点的三次曲线求解。[crosscheck.py](../verification/crosscheck.py) 调用作者原函数复算同一组几何输入。原函数的数值对照只覆盖分离检验。
- 场景采用 Kerbl 等人的 [3D Gaussian Splatting](https://repo-sam.inria.fr/fungraph/3d-gaussian-splatting/) 表示。相机恢复和训练使用 [COLMAP](https://colmap.github.io/) 与 [gsplat](https://github.com/nerfstudio-project/gsplat)。现场观察相机定位由本项目的地标检索、PnP 与光流跟踪实现。

## 运行时与数据

- 本地浏览器使用 [Three.js](https://threejs.org/)。主程序与独立查看器共用 [Three.js](../demo/three.js)，分发包保留其 [MIT 许可](../demo/THREE-LICENSE.txt)。机器狗模型由 [dog.mjs](../demo/dog.mjs) 用几何体和关节运动生成。
- 实拍定位的可选特征匹配路径引用 [XFeat](https://github.com/verlab/accelerated_features)。该实现与权重须按其原项目要求单独配置。
- 回放图像、地图、报告和实验记录来自本项目。仓库未为这些内容添加新的开源许可，第三方组件保留各自的许可。
