# SplatLab · 基于 3DGS 的虚实融合机器狗导航仿真

在手机实拍的室内画面中点选地面，虚拟机器狗沿规划路线绕过桌椅。行驶中加入一个障碍，可以同时看到俯视图中的新旧路线和实拍画面中的转向、遮挡与停靠。

**[下载三场景免安装包（61.3 MiB）](https://github.com/qwer10029/SplatLab/releases/latest/download/SplatLab-Offline.zip)** · [研发报告 PDF](docs/report.pdf) · [演示视频](media/class.mp4) · [实验数据](verification/README.md) · [技术来源](docs/credits.md) · [English](docs/quickstart.en.md)

![教室投障后的重规划画面。左侧是带虚拟障碍和规划路线的俯视图，右侧是真实教室中的虚拟机器狗。](docs/preview.png)

## 直接体验

完整解压上方的 **SplatLab-Offline.zip**，用新版桌面浏览器打开 `SplatLab.html`。保留同级的 `assets` 文件夹。首次打开默认进入教室环线，无需联网、安装软件或开启摄像头。GitHub 自动生成的 Source code 压缩包用于开发，运行方法见下一节。

1. 按空格播放。点击「前方投障」，观察灰色虚线标出的原轨迹与绿色新路线。无法绕行时，界面会说明原因并保留原路线。
2. 点击「设起点」，在俯视图或实拍画面中依次选两个地面点。用左右方向键逐步查看 A* 搜索、走廊裁剪、曲线求解和轨迹复验。
3. 切换到「房间」，点击「遮挡示例」，再开关「深度遮挡」，比较虚拟机身经过纸箱后方时的画面。

| 场景 | 回放机位 | 演示内容 |
| --- | ---: | --- |
| 教室环线 | 186 | 沿四条过道行驶约 16.60 m，各段承接上段的停车位置和朝向。[实拍与 3DGS 渲染对照](ClassroomLoop/loop.mp4) |
| 旧教室 | 67 | 选择「转弯」与「曲线对比」，观察取消走廊约束后出现的碰撞弦。 |
| 房间 | 75 | 实拍选点、机身遮挡、插入与撤销障碍。[房间演示](media/room.mp4) |

## 从源码运行

完整克隆包含三个场景、独立查看器、报告和实验数据。只需 **Node.js 20+** 或 **Python 3.9+**，任选其一。两种运行方式均无第三方安装步骤。

```sh
git clone --depth 1 https://github.com/qwer10029/SplatLab.git
cd SplatLab
node SplatLab/src/serve.mjs
```

打开终端显示的[本机页面](http://127.0.0.1:8791/)。Windows 也可双击 [SplatLab/Offline.cmd](SplatLab/Offline.cmd)。使用 Python 时，将最后一行换为 `python tools/serve.py --open`（macOS 和 Linux 可用 `python3`）。Python 启动器在端口占用时会自动选择空闲端口，按 `Ctrl+C` 退出。

[轻量克隆与常见问题](docs/run.md) · [操作指南](SplatLab/README.md) · [浏览教室三维重建](ClassroomLoop/README.md) · [可选的手机实拍与建图](docs/field.md)

## 技术来源与实现

本项目沿用 [Splat-Nav 论文](https://arxiv.org/html/2403.02751v3)中 Splat-Plan 的球体与椭球分离判据、凸走廊和 Bézier 曲线约束。下表区分了原方法和面向地面运动及虚实交互的实现。详细技术对照与出处见研发报告第 2 页。

| 环节 | Splat-Nav 参考方法 | 本项目实现 |
| --- | --- | --- |
| 引导路径 | [三维体素六邻域 Dijkstra](verification/public/initialization/astar_utils.py) | [固定高度的八邻域 A*](SplatLab/src/planner.mjs)，逐边检验地面支撑，简化折线 |
| 碰撞检验 | [运动球体与椭球的分离计算](verification/public/ellipsoids/intersection_utils.py) | JavaScript 移植、竖直范围筛选、平面空间索引和逐弦复验 |
| 曲线求解 | [凸多面体与样条约束](verification/public/splatplan/spline_utils.py) | 平面凸多边形裁剪，固定接点的三次曲线，共享切向量投影 |
| 定位与显示 | Splat-Loc 估计导航相机位姿 | [观察相机地标匹配与跟踪](SplatLab/src/tracking.py)，[实拍反投影与深度遮挡](SplatLab/src/camera.mjs)，[仿真机身跟踪与重规划](SplatLab/src/simulation.mjs) |

## 实验结果

房间与教室来自两段手机视频。教室 A 和教室 B 对应同一教室的两次重建，页面中分别标为「旧教室」和「教室环线」。三个地图各抽取 40 对中心球可达的起终点。性能对照在本项目中切换单项设置，未对 Splat-Nav 全流程计时。

| 检验 | 结果 |
| --- | --- |
| 原函数与移植实现 | 12,288 组地图输入的判定全部一致。另有 3 组临界输入，其中 1 组因分离阈值不同而出现差异。 |
| 地面与曲线约束 | 加入支撑检验后，越出地面观测区的路线由 12 条降至 0 条。启用走廊投影后，未通过曲线复验的路线由 44 条降至 0 条。 |
| 规划与页面响应 | 六条预设路线的完整规划耗时中位数从关闭竖直分离筛选时的 139.16 ms 降至 28.20 ms。186 次离线目标切换的响应中位数为 48 ms，P95 为 72 ms。 |
| 机身包络 | 120 条路线完成中心轨迹跟踪，78 条通过前后双球复核。另 42 条中，34 条在起始或停靠姿态就存在干涉或支撑不足。 |
| 实拍点击与障碍 | 96 次实拍选点中，23 个目标到达，73 次保留原路线。32 次有效重规划中，31 次完成绕行，1 次回退。 |

浏览器响应计时以加载完成后的离线交互为准，包含规划、跟踪仿真和页面绘制。真实机器人部署还需评估足端接触、机身包络、定位误差和动态障碍。这里的里程与停靠误差均来自仿真。

[通道封堵实验](verification/README.md)中，一条原长 0.80 m 的直行路径在投障后绕行 13.20 m。对这条路线重复测量 31 次，从点击投障到浏览器下一次绘制的中位数为 248 ms，P95 为 316 ms。

## 测试与复现

```sh
node tools/check-assets.mjs
node SplatLab/tools/test.mjs --all-views
node ClassroomLoop/verify.mjs
python -X utf8 verification/audit.py
```

- 前三条命令检查三个场景的导出文件、位姿与帧数、全部 186 个教室环线起跑机位、曲线、投障、撤销、断流保护和独立教室浏览器的本机服务。
- 已安装 npm 的环境可用 `npm run test:all` 运行上述三项测试，`npm test` 只抽检部分起跑机位。查看三维对照时运行 `node ClassroomLoop/serve.mjs`，打开终端打印的本机网址。
- `verification/audit.py` 使用 Python 3.9+ 标准库按归档逐条复算主要统计。可直接查看 [六张 CSV 明细表](verification/tables)，或按[实验说明](verification/说明.md)重跑单项测试。
- [手机实拍与重建说明](docs/field.md)列出 NVIDIA GPU、Docker 镜像、USB 和原始数据等额外条件。日常回放与上述核验均不依赖这些条件。

## 目录

| 路径 | 用途 |
| --- | --- |
| [SplatLab/src](SplatLab/src) · [SplatLab/tools](SplatLab/tools) | 主程序、规划与控制、浏览器回放、现场定位及测试 |
| [local](local) · [demo](demo) | 三场景的导出数据、定位特征、Three.js 与机器狗模型 |
| [ClassroomLoop](ClassroomLoop) · [mobile](mobile) | 教室独立浏览器、地图制作脚本和早期建图工具 |
| [docs](docs) · [media](media) | 定稿报告、操作说明、截图和演示视频 |
| [verification](verification) | 实验原始记录、复测脚本、第三方判据源码及版本校验 |

[可编辑研发报告](docs/report.docx) · [数据格式](local/README.md) · [依赖与归属](docs/credits.md)
