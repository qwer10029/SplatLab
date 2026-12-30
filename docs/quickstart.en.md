# SplatLab

Choose a point in real indoor footage and watch a simulated quadruped follow a route through a 3D Gaussian Splatting map. Add a virtual obstacle while it moves to see how the path changes. The overhead map and the camera view show the same simulation.

**[Download the offline demo](https://github.com/qwer10029/SplatLab/releases/latest/download/SplatLab-Offline.zip)** · [Video](../media/class.mp4) · [Chinese README](../README.md) · [Report](report.pdf) · [Experiment data](../verification/tables)

## Run in a browser

Extract the entire ZIP, keep the `assets` directory beside `SplatLab.html`, and open that HTML file in a recent desktop browser with WebGL 2. The demo works offline. No camera access, training, package installation or server is required.

| Chinese control | What to try |
| --- | --- |
| 教室环线 | Press Space to play or pause a 16.60 m classroom circuit. Use the arrow keys to inspect the planning stages. |
| 前方投障 · 撤销 | Insert an obstacle ahead of the robot, then undo it. The dashed line shows the original route. |
| 设起点 · 设终点 | Select a start and goal on the floor in either view. Invalid selections keep the previous route. |
| 房间 · 遮挡示例 · 深度遮挡 | Switch to the room scene and toggle depth occlusion at the box. |
| 旧教室 · 曲线对比 | Compare the constrained path with a curve computed without corridor constraints. |

## Run from source

```sh
git clone --depth 1 https://github.com/qwer10029/SplatLab.git
cd SplatLab
node SplatLab/src/serve.mjs
```

Open the local address printed in the terminal. Use Node.js 20+ or replace the last command with `python3 tools/serve.py --open` for Python 3.9+. Neither requires third-party packages. On Windows, double-click [Offline.cmd](../SplatLab/Offline.cmd).

## Technical scope

[**Splat-Nav**](https://arxiv.org/abs/2403.02751) provides the geometric separation test, safe-corridor construction and constrained curve formulation. SplatLab implements a ground-plane A* planner, floor support checks, planar corridor clipping, camera reprojection, depth occlusion, and interactive replanning in a browser. The three reconstructions come from two phone videos.

The reported motion and stopping errors refer to simulation. A center-sphere test passed on 120 sampled routes, while 78 passed the additional two-sphere body check. The demo does not establish physical robot safety. See [source attribution](credits.md) and [validation records](../verification/README.md).

Run `node tools/check-assets.mjs` to check the archived inputs and `python3 -X utf8 verification/audit.py` to recompute the reported statistics.
