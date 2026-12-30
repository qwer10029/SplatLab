"""The public replay is an allowlist, never a directory listing of local/."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
SCENES = {"class": ("204032-loop", 186), "room": ("162144", 75), "classic": ("204032", 67)}
CLIENT = {
    name: "SplatLab/src/" + name for name in (
        "index.html", "style.css", "app.mjs", "camera.mjs", "draw.mjs",
        "notes.mjs", "planner.mjs", "simulation.mjs", "tour.mjs",
    )
}
CLIENT.update({"three.js": "demo/three.js", "dog.mjs": "demo/dog.mjs"})


def replay_assets(root=ROOT):
    """Return URL -> repository path. Fail early if a checkout is incomplete."""
    assets = CLIENT.copy()
    for key, (scene, count) in SCENES.items():
        prefix = f"local/video-{scene}/"
        for name in ("room.splat", "semantic.bin", "config.json"):
            assets[f"{key}/{name}"] = prefix + name
        for name in ("poses.json", "depth.bin", *(f"{i:04d}.jpg" for i in range(count))):
            assets[f"{key}/{name}"] = prefix + "replay/" + name
    for name in assets.values():
        path = root / name
        if not path.is_file() or path.stat().st_size == 0 or path.resolve() != path:
            raise ValueError(f"Missing, empty or redirected file: {name}. Check the full download.")
    for key, (_, count) in SCENES.items():
        poses = json.loads((root / assets[key + "/poses.json"]).read_text(encoding="utf-8"))
        depth = root / assets[key + "/depth.bin"]
        if len(poses["views"]) != count or len(poses["info"]) != count or depth.stat().st_size != count * 320 * 180:
            raise ValueError(f"{key}: frame, pose and depth counts do not match")
    return assets
