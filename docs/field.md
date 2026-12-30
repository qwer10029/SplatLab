# 手机实拍、重建与测试

[返回项目首页](../README.md) · [交互操作](../SplatLab/README.md) · [教室重建记录](../ClassroomLoop/tools/REBUILD.md)

## 选择运行方式

| 目标 | 已随仓库提供 | 额外条件 |
| --- | --- | --- |
| 离线播放和规划 | 三套地图、328 个回放机位、深度与相机参数、浏览器依赖 | 免安装包只需现代浏览器。源码使用 Node.js 20+ 或 Python 3.9+ |
| 重算报告统计 | [测量记录](../verification/measurements)与[核验脚本](../verification/audit.py) | Python 3.9+ 标准库 |
| 自动化界面测试 | 三场景测试与模拟采集测试 | Playwright、桌面 Edge、可用的本机 8791 端口 |
| 手机实时定位 | 观察相机跟踪、地标库、USB 桥、叠加和断流保护 | 已建图的实际场地、安卓手机、adb、Node.js 22.4+、带 NVIDIA GPU 的 Docker 环境和原项目镜像 |
| 重新建图 | [建图脚本](../mobile)与[教室重建工具](../ClassroomLoop/tools) | 原始视频、GPU 训练环境、深度与分割模型、独立的输出目录 |

## 离线测试

从仓库根目录运行。场景核验脚本对照 28 份输入文件的版本摘要，检查三套地图、语义标签、深度图、实拍帧和渲染图。

```sh
node tools/check-assets.mjs
node SplatLab/tools/test.mjs --all-views
node ClassroomLoop/verify.mjs
python -X utf8 verification/audit.py
```

界面测试需要在 Node.js 中可加载的 `playwright` 包和已安装的 Microsoft Edge。测试环境使用 Playwright 1.62.1。脚本自行启停测试服务，运行前请先关闭占用 8791 端口的回放页面服务。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
node tools/test-ui.mjs
```

[三场景交互检查](../SplatLab/tools/interaction.cjs)覆盖选点、深度、虚拟障碍、撤销、曲线对比和播放到达。[模拟采集检查](../SplatLab/tools/field-test.cjs)使用回放帧构造手机响应，覆盖暂停、断流、恢复和重新选取起点，无需真实手机。

## 打包与回归

- `python tools/portable.py` 用 Python 3.9+ 标准库生成 `dist/SplatLab-Offline.zip` 和对应 SHA-256 文件，逐项比对归档数据。将 ZIP 解压到 `dist/replay`，在已配置上述界面测试工具的环境运行 `node SplatLab/tools/interaction.cjs --portable dist/replay/SplatLab.html`，即可在浏览器断网状态下测试三场景。
- `python SplatLab/tools/bundle.py` 打包可编辑的精简源码，输出 `dist/SplatLab-Loop-Offline.zip`，在临时目录内解压并运行 Python 数据检查和 Node.js 导航回归。运行此命令需要同时安装 Python 与 Node.js。
- `python ClassroomLoop/tools/package.py --test-extract` 导出独立教室查看器和所需共用模块，输出 `dist/ClassroomLoop-Offline.zip`。已有同名文件时用 `--tag` 指定新的字母或数字后缀。

## 实拍服务

[Compose 文件](../compose.yaml)引用本地镜像 `cv2026-gs:torch24cu124`，仓库不分发该镜像。原环境使用 Python 3.10、NumPy 1.26.4、OpenCV 4.11、PyTorch 2.4.0 与 gsplat 1.5.3，CUDA 12.4。运行实时渲染前需要确认镜像存在、Docker 可用 GPU，并确保电脑上已安装 adb。

1. 在已建图环境中通过 USB 连接安卓手机。在手机上确认电脑的调试授权。电脑端运行 `adb devices` 可检查连接。
2. 在 Windows 上运行 [SplatLab/Field.cmd](../SplatLab/Field.cmd)。它启动本地定位服务，检查健康状态，打开浏览器，再连接采集页。`Field.cmd room` 和 `Field.cmd classic` 可切换到房间和教室 A。
3. 手机 Chrome 允许使用后置相机。保持横屏，使用主摄 1 倍视角，将地面与桌腿、过道端点等特征同时纳入画面。电脑端访问[状态页](http://127.0.0.1:8790/health)查看定位服务。
4. 在手机端停止采集并关闭连接窗口。需要停止容器时在仓库根目录运行 `docker compose stop field`。

每张地图的 `anchors.npz` 与 `landmarks.npz` 已随仓库提供，基础匹配使用 SIFT 和 PnP。可选的 XFeat 检索库、第三方网络权重和 `learned.npz` 未打包。场地、拍摄焦距与遮挡变化可能导致重定位失败。现场临时出现的物体不会自动写入静态地图。

## 重新建图

[重建步骤](../ClassroomLoop/tools/REBUILD.md)记录了视频选帧、相机配准、地面对齐、3DGS 训练、标签生成和留出帧评价。记录中的 `local/VID_*.mp4`、`local/models`、`local/deps` 和 `work` 属于原制作环境。当前 Compose 服务只读挂载导出地图。训练和重导出请使用独立的可写工作目录，以免改变报告核验所依赖的输入。

`mobile` 保存早期建图与算法验证程序，`SplatLab/legacy` 保存兼容页面。仓库的三场景演示统一从 `SplatLab/src/serve.mjs` 启动。早期喷雾瓶场景、旧版服务与课程原始录像不在本次分发范围内。
