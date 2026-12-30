"""Package the editable three-scene demo. For the browser-only ZIP see tools/portable.py."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
from replay_assets import replay_assets

README = """# SplatLab 三场景回放

解压整个目录。Windows 可双击 SplatLab/Offline.cmd。其他系统在本目录执行
node SplatLab/src/serve.mjs 或 python tools/serve.py --open。
需要 Node.js 20+ 或 Python 3.9+，无需安装额外依赖。

按空格播放，方向键单步。可在俯视图与实拍画面中选点，添加或撤销虚拟障碍。
点击“绕行一圈”恢复默认教室路线。手机实时定位需要完整工程和现场环境。

[详细操作与技术说明](https://github.com/qwer10029/SplatLab)
"""


def main():
    files = list(replay_assets().values()) + [
        "SplatLab/Offline.cmd", "SplatLab/tools/test.mjs", "SplatLab/src/usb.mjs",
        "SplatLab/src/live.mjs", "SplatLab/src/serve.mjs", "tools/find-node.cmd",
        "tools/serve.py", "tools/replay_assets.py", "demo/THREE-LICENSE.txt",
        "verification/public/LICENSE",
    ]
    dest = ROOT / "dist" / "SplatLab-Loop-Offline.zip"
    dest.parent.mkdir(exist_ok=True)
    temp = dest.with_suffix(".zip.tmp")
    with ZipFile(temp, "w", compression=ZIP_DEFLATED) as z:
        for name in files:
            z.write(ROOT / name, name)
        z.writestr("README.md", README)
    with tempfile.TemporaryDirectory() as folder, ZipFile(temp) as z:
        if z.testzip():
            raise ValueError("Damaged ZIP entry")
        z.extractall(folder)
        subprocess.run([sys.executable, "-B", "tools/serve.py", "--check"], cwd=folder, check=True)
        subprocess.run(["node", "SplatLab/tools/test.mjs"], cwd=folder, check=True)
        print("Verified", len(z.namelist()), "files in", dest.name)
    temp.replace(dest)


if __name__ == "__main__":
    main()
