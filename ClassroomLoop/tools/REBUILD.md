# 教室地图重建记录

本文件保留建图阶段的输入和环境记录，重建命令在独立的空工作目录中执行。当前仓库已包含导出成品，运行 `node ClassroomLoop/verify.mjs` 即可复验。原始手机录像、权重和建图时的暂存目录另存于制作环境中。

`node ClassroomLoop/tools/clearance.mjs` 会对每一步的中心、后球和前球分别计算最小分离指标。本次三者的最小值均约 1.526。原示例的碰撞函数使用球心高度 0.115 米、半径 0.28 / 3 米。前后两个检查球各沿机身移动 0.085 米。这里的长度均按单目估算尺度计算。

## 数据与方法

- 输入为项目内的 `local/VID_20261221_204032.mp4`。相机朝向、行走方向和地面假设都针对这段视频。训练选帧保存在 `local/video-204032-loop/video.json`。首尾保留，中间按清晰度在目标帧附近选取，转弯区域目标间隔为 3 帧，其他位置为 5 帧。
- SfM 使用 1280 × 720 的 PINHOLE 相机。焦距取自旧标定的近似值并随分辨率缩放。匹配限制在相差至多 15 帧的邻域和跨片尾相距小于 26 帧的组合。单独做双视图几何检验，减少重复桌椅造成的远距离误匹配。相邻匹配和三维共同观测点的定义不同，原片头尾直接匹配有 192 个内点，经过多帧跟踪后共享 255 个三维点。
- 用单目深度估算尺度，对地面进行稳健拟合。按两段长过道方向选择水平坐标轴，再对 10,450 个地面点施加软平面约束做联合优化。没有强行对齐片头片尾。导出后的 `aligned/0` 与 `images` 使用 800 × 450 的坐标，共 26,044 个三维点、143,307 个二维观测，读回后的平均投影残差为 0.488 像素。
- 训练用 800 和 960 像素两档宽度，损失包括 L1、局部 SSIM 和有原片支持的地面高度项。以同一组 186 帧比较两个候选模型。第一版 10,000 步，PSNR 中位数 29.60 dB。采用的第二版 18,000 步，同一组画面中位数为 30.77 dB。该组用于挑选版本，与其余 289 个非训练帧一起构成完整的 475 帧检查。最终模型不使用额外帧继续训练。
- `surface.py` 使用多视角平面、颜色和高度证据标注已存在的高斯。只应用项目早期标签规则时，第二版最大连通分量不含环路。改用多视角规则后，原规划器得到整圈，同时保留有深度和图像支持的高处结构。没有手动添加地面单元、去掉指定路线上的障碍或修改规划器阈值。
- `verify-loop.mjs` 的预设 C 为最终路线。四个路点经过比较后选出，规划仍由原项目执行。`navigation.json` 记录四段的实际停车位、逐步位姿和对应曲线。`sequence.json` 记录原片的 662 个机位。拍摄者与仿真机器狗的轨迹不同。
- `work/classroom-loop` 存放中间结果。`ring2/fixed` 是采用的几何模型，`gs2` 是采用的三维高斯版本。`original-sha256.json` 为建图前 236 个原项目文件的 SHA-256 清单。临时实验目录和打包复验目录均不参与日常启动。

## 在干净的工作副本中重建

下面是本次主要步骤，按顺序在项目根目录运行。仅复验成品时无需重训。需备有原片、本项目的 `demo`、`SplatLab`、`mobile`、本地依赖与深度和分割模型。建议使用不同的空工作副本，避免与已完成的独立版本混淆。训练和导出拒绝复用已有结果目录。CUDA、SfM 和多线程可能带来微小差异，复跑时应重新核验可通行性。

本次 GPU 为 RTX 4060 Laptop。镜像内使用 Python 3.10.12、NumPy 1.26.4、SciPy 1.15.3、PyTorch 2.4.0+cu124、gsplat 1.5.3+pt24cu124、pycolmap 0.6.1 和 OpenCV 4.11.0。渲染视频另需本机 FFmpeg 与 Node.js 模块 `@napi-rs/canvas`。

```powershell
$base = (Get-Location).Path
if ((Test-Path work\classroom-loop) -or (Test-Path local\video-204032-loop) -or (Test-Path ClassroomLoop\loop.mp4)) {
    throw 'Please use a clean working copy.'
}
New-Item -Type Directory -Path work\classroom-loop,local\video-204032-loop
docker run --detach --rm --init --pull never --name gs-class-loop-204032 --network none --gpus all --shm-size 1g --workdir /loop --env PYTHONPATH=/app:/lab/src:/loop --env PYTHONDONTWRITEBYTECODE=1 --env OMP_NUM_THREADS=4 --env OPENBLAS_NUM_THREADS=2 --env MKL_NUM_THREADS=2 --env PYTHONUNBUFFERED=1 --env MAX_JOBS=3 --mount "type=bind,source=$base\mobile,target=/app,readonly" --mount "type=bind,source=$base\SplatLab,target=/lab,readonly" --mount "type=bind,source=$base\local\deps,target=/data/deps,readonly" --mount "type=bind,source=$base\local\models,target=/data/models,readonly" --mount "type=bind,source=$base\local\VID_20261221_204032.mp4,target=/data/class.mp4,readonly" --mount "type=bind,source=$base\ClassroomLoop\tools,target=/loop,readonly" --mount "type=bind,source=$base\work\classroom-loop,target=/work" --mount "type=bind,source=$base\local\video-204032-loop,target=/out" --entrypoint tail cv2026-gs:torch24cu124 -f /dev/null
```

容器不联网，仅将新的工作区和输出目录挂载为可写。在 PowerShell 中执行下列步骤，每步成功后再继续。

```powershell
function Invoke-LoopPython {
    docker exec gs-class-loop-204032 python @args
    if ($LASTEXITCODE -ne 0) { throw 'Container step failed' }
}
function Invoke-LoopNode {
    node @args
    if ($LASTEXITCODE -ne 0) { throw 'Local step failed' }
}
try {
    Invoke-LoopPython extract.py
    Invoke-LoopPython match.py ring2
    Invoke-LoopPython map.py ring2 fixed
    Invoke-LoopPython depth.py
    Invoke-LoopPython align.py ring2 fixed
    Invoke-LoopPython ground_bundle.py ring2 fixed
    Invoke-LoopPython queries.py ring2 fixed
    Invoke-LoopPython evidence.py ring2 fixed
    Invoke-LoopPython train.py gs2 --width 960 --steps 18000 --start-width 800 --switch 0.32 --grad 0.00048 --cap 470000 --planes 0.40
    Invoke-LoopPython label.py gs2 --evaluate
    Invoke-LoopNode ClassroomLoop/tools/check-grid.mjs gs2 strict
    Invoke-LoopNode ClassroomLoop/tools/verify-loop.mjs gs2 strict C
    Invoke-LoopPython export.py gs2
    Invoke-LoopPython colmap_export.py
    Invoke-LoopPython landmarks.py
    Invoke-LoopPython movie_frames.py
    Invoke-LoopPython preview.py
} finally {
    docker stop gs-class-loop-204032
}
```

独立查看器直接引用主程序的规划器与渲染模块。打包脚本按清单一并收集所需代码。仅在重新制作对照视频时运行 `film.cjs`，其输入为临时帧目录。

```powershell
node ClassroomLoop/tools/film.cjs --encode
node ClassroomLoop/verify.mjs
python ClassroomLoop/tools/package.py --test-extract
node work/classroom-loop/package-test/ClassroomLoop-Offline/ClassroomLoop/verify.mjs
```
