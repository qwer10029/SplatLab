# 运行与排错

[项目首页](../README.md) · [操作指南](../SplatLab/README.md) · [打包和测试](field.md)

## 选择下载方式

| 目的 | 下载内容 | 本机要求 |
| --- | --- | --- |
| 体验三场景交互 | [SplatLab-Offline.zip](https://github.com/qwer10029/SplatLab/releases/latest/download/SplatLab-Offline.zip) | 新版桌面浏览器，支持 WebGL 2 |
| 修改回放界面与规划器 | 下方轻量克隆 | Node.js 20+ 或 Python 3.9+ |
| 复算实验、查看报告和独立三维场景 | [完整克隆](../README.md)或 GitHub 的 Code → Download ZIP | 按任务选择 Node.js 和 Python |

浏览器包与源码版都包含三张地图和 328 个实拍机位。免安装包将脚本与地图转换为浏览器能从本机读取的资源，保留相同的规划、仿真和遮挡计算。浏览器包没有手机摄像头和训练入口。

## 轻量克隆

以下命令适用于支持部分克隆与稀疏检出的 Git。命令中的双引号用于保留路径通配符。只下载回放源码和数据，跳过定位特征、对照渲染图、视频和实验归档。

```sh
git clone --depth 1 --filter=blob:none --sparse https://github.com/qwer10029/SplatLab.git
cd SplatLab
git sparse-checkout set --no-cone "/.gitignore" "/.gitattributes" "/README.md" "/package.json" "/SplatLab/" "/demo/" "/tools/" "/local/video-*/room.splat" "/local/video-*/semantic.bin" "/local/video-*/config.json" "/local/video-*/replay/"
node SplatLab/src/serve.mjs
```

也可用 `python tools/serve.py --open` 启动。运行 `git sparse-checkout disable` 可补齐当前版本的全部文件，再进行实验核验。若网络环境不支持部分克隆，可下载免安装包或直接执行完整克隆。

## 常见问题

| 现象 | 处理方式 |
| --- | --- |
| 打开网页后停在加载状态 | 免安装包须完整解压，`SplatLab.html` 与 `assets` 位于同一目录。源码中的 `SplatLab/src/index.html` 需要本机服务。 |
| 8791 端口已占用 | 在根目录运行 `python tools/serve.py --open --port 0`，打开终端实际打印的地址。 |
| Windows 找不到运行环境 | 使用 `SplatLab\Offline.cmd --check` 自检。可用 `SPLATLAB_NODE` 环境变量指定 node.exe 完整路径。仅有 Python 时可直接运行 `py -3 tools/serve.py --open`。 |
| 画面可见但机身或遮挡显示异常 | 使用支持 WebGL 2 的新版浏览器，确认图形加速可用。可先查看[对照视频](../ClassroomLoop/loop.mp4)。 |
| 提示缺少地图、帧或深度文件 | 运行 `python tools/serve.py --check` 查看缺失项。完整克隆还可用 `node tools/check-assets.mjs` 对照实验输入版本。 |
| 提示缺少 Docker 镜像、adb 或手机 | 这些条件仅用于[现场定位](field.md)等扩展工作。使用 `Offline.cmd` 或浏览器包进入离线演示。 |

本机服务绑定 `127.0.0.1`。窗口关闭或在终端按 `Ctrl+C` 后服务停止。普通回放只访问运行所需的静态文件。

## 校验下载包

[Release 页面](https://github.com/qwer10029/SplatLab/releases/latest)同时提供 `SplatLab-Offline.zip.sha256`。将两个文件放在同一目录。Windows PowerShell 运行 `Get-FileHash .\SplatLab-Offline.zip -Algorithm SHA256` 并对照摘要。Linux 可运行 `sha256sum -c SplatLab-Offline.zip.sha256`，macOS 可运行 `shasum -a 256 -c SplatLab-Offline.zip.sha256`。
