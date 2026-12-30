"""Build and verify a local-file replay. No npm, network or external bundler."""
from base64 import b64encode, b64decode
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from replay_assets import CLIENT, ROOT, SCENES, replay_assets

PREFIX = "globalThis.replayData="
OUT = ROOT / "dist" / "SplatLab-Offline.zip"
NOTICE = """SplatLab  ·  基于 3DGS 的虚实融合机器狗导航仿真

请先解压整个压缩包，再用新版浏览器打开 SplatLab.html。保留旁边的 assets 文件夹。
默认进入教室环线。按空格播放或暂停，左右方向键单步检查规划过程。
在行驶过程中选择“前方投障”，观察重新规划，再点“撤销”。
切换至房间，打开“遮挡示例”并切换“深度遮挡”，比较机身与纸箱的前后关系。

本包在本机读取实拍帧和地图。无需联网、安装软件、相机权限或本地服务器。
需要支持 ES 模块导入映射、DecompressionStream 和 WebGL 2 的浏览器。
如果浏览器限制本地脚本，请使用源码仓库的 Node.js 或 Python 启动方式。

这是虚拟机身的离线导航仿真。现场手机定位、真机运动控制均不包含在此包内。
源码、报告与实验记录  https://github.com/qwer10029/SplatLab
技术参考  Splat-Nav (Chen et al.)  https://arxiv.org/abs/2403.02751
渲染库  Three.js  https://threejs.org/
第三方许可见 licenses 目录。
"""


def text(path):
    return (ROOT / path).read_text(encoding="utf-8")


def once(source, before, after):
    if source.count(before) != 1:
        raise ValueError(f"Check the portable adapter for {before!r}")
    return source.replace(before, after)


def encoded(data):
    return b64encode(data).decode("ascii")


def html():
    # file:// disallows module fetches in many browsers. Inline the module
    # graph with bare import names instead of weakening browser security.
    imports = {}
    for name, path in CLIENT.items():
        if not name.endswith((".js", ".mjs")):
            continue
        module = text(path)
        if name == "three.js":
            specifier = "three"
        else:
            specifier = "splat/" + name
            module = re.sub(r"""(\bfrom\s*['"])\./""", r"\1splat/", module)
            if name in ("app.mjs", "camera.mjs"):
                module = once(module, "fetch(key+", "globalThis.replayFile(key+")
            if name == "camera.mjs":
                frame = "key+'/'+String(i).padStart(4,'0')+'.jpg'"
                module = once(module, "img.src=" + frame, "img.src=globalThis.replayPhoto(" + frame + ")")
            if name == "app.mjs":
                module = once(module, "field=location.pathname.startsWith('/studio/')", "field=false")
        imports[specifier] = "data:text/javascript;base64," + encoded(module.encode())
    doc = text(CLIENT["index.html"])
    policy = ("default-src 'none'; script-src 'unsafe-inline' data: file: 'self'; "
              "style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'")
    doc = once(doc, "<title>", f'<meta http-equiv="Content-Security-Policy" content="{policy}">\n<title>')
    doc = once(doc, '{"imports":{"three":"/three.js"}}', json.dumps({"imports": imports}, separators=(",", ":")))
    doc = once(doc, '<link rel="stylesheet" href="style.css">', "<style>" + text(CLIENT["style.css"]) + "</style>")
    return once(doc, '<script type="module" src="app.mjs"></script>',
                '<script type="module">\n' + text("tools/portable.mjs") + "</script>")


def scene_script(files):
    data = {}
    for key, path in files.items():
        raw = (ROOT / path).read_bytes()
        data[key] = encoded(raw if key.endswith(".jpg") else gzip.compress(raw, compresslevel=6, mtime=0))
    return PREFIX + json.dumps(data, separators=(",", ":")) + ";\n"


def add(z, name, data):
    # Fixed ZIP timestamps, portable permissions, and no local path metadata.
    entry = ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    z.writestr(entry, data, compress_type=ZIP_DEFLATED, compresslevel=6)


def verify(path, scenes):
    with ZipFile(path) as z:
        if z.testzip() or len(z.namelist()) != len(scenes) + 4:
            raise ValueError("Portable archive has unexpected entries or errors")
        if z.read("SplatLab.html") != html().encode():
            raise ValueError("Portable viewer does not match the source modules")
        for key, files in scenes.items():
            script = z.read(f"assets/{key}.js").decode("ascii")
            if not script.startswith(PREFIX) or not script.endswith(";\n"):
                raise ValueError(f"Invalid wrapper for scene {key}")
            items = json.loads(script[len(PREFIX):-2])
            if items.keys() != files.keys():
                raise ValueError(f"Missing or extra files in scene {key}")
            for url, name in files.items():
                data = b64decode(items[url], validate=True)
                if not url.endswith(".jpg"):
                    data = gzip.decompress(data)
                if data != (ROOT / name).read_bytes():
                    raise ValueError(f"Portable asset differs from {name}")
            print(f"{key}: verified {len(files)} assets", flush=True)


def main():
    assets = replay_assets()
    scenes = {key: {url: path for url, path in assets.items() if url.startswith(key + "/")} for key in SCENES}
    OUT.parent.mkdir(exist_ok=True)
    temp = OUT.with_suffix(".zip.tmp")
    with ZipFile(temp, "w") as z:
        add(z, "SplatLab.html", html())
        add(z, "README.txt", NOTICE.encode("utf-8-sig"))
        add(z, "licenses/Three.js.txt", text("demo/THREE-LICENSE.txt"))
        add(z, "licenses/Splat-Nav.txt", text("verification/public/LICENSE"))
        for key, files in scenes.items():
            add(z, f"assets/{key}.js", scene_script(files))
    verify(temp, scenes)
    temp.replace(OUT)
    digest = sha256(OUT.read_bytes()).hexdigest()
    OUT.with_suffix(".zip.sha256").write_bytes(f"{digest}  {OUT.name}\n".encode())
    print(f"{OUT.name}: {OUT.stat().st_size / 2**20:.1f} MiB\nSHA-256 {digest}")


if __name__ == "__main__":
    main()
