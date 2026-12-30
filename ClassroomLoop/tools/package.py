"""Build an offline-only archive. Keep it separate from SplatLab-Offline.zip."""
import zipfile, json, argparse
from pathlib import Path

BASE=Path(__file__).resolve().parents[2]
APP=BASE/'ClassroomLoop'
SCENE=BASE/'local'/'video-204032-loop'

def files():
    for entry in ('Offline.cmd','README.md','index.html','loop.css','loop.js','map.js','loop.mp4','overview.jpg',
                  'orbit.html','orbit.mjs','tour.mjs','serve.mjs','verify.mjs'):
        yield APP/entry
    for entry in ('index.html','planner.mjs','simulation.mjs'):
        yield APP/'runtime'/entry
    for entry in ('style.css','app.mjs','camera.mjs','draw.mjs','notes.mjs','planner.mjs','simulation.mjs','tour.mjs'):
        yield BASE/'SplatLab'/'src'/entry
    for entry in ('dog.mjs','three.js','splats.mjs','THREE-LICENSE.txt'):
        yield BASE/'demo'/entry
    yield BASE/'tools'/'find-node.cmd'
    yield BASE/'verification'/'public'/'LICENSE'
    for entry in ('room.splat','semantic.bin','config.json','preview.js','top.jpg','floor.jpg','metrics.json',
                  'navigation.json','access.json','sequence.json','ortho.json','validation.json','tracker-check.json',
                  'sfm-audit.json','render-evaluation.json','replay/poses.json','replay/depth.bin'):
        yield SCENE/entry
    for view in ('real','rendered'):
        for end in (0,661):yield SCENE/'ends'/f'{view}-{end}.jpg'
    n=json.loads((SCENE/'replay/poses.json').read_text(encoding='utf-8'))['total']
    for view in ('replay','rendered'):
        for nframe in range(n):yield SCENE/view/f'{nframe:04d}.jpg'

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--test-extract',action='store_true')
    p.add_argument('--tag',default='')
    args=p.parse_args()
    assert not args.tag or args.tag.isalnum()
    name='ClassroomLoop-Offline'+('-'+args.tag if args.tag else '')
    dest=BASE/'dist'/(name+'.zip')
    dest.parent.mkdir(exist_ok=True)
    queue=list(files())
    assert all(path.is_file() and path.stat().st_size>0 for path in queue)
    assert len(queue)==len(set(queue))
    with zipfile.ZipFile(dest,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for src in queue:
            rel=src.relative_to(BASE).as_posix()
            assert src.resolve()==src and (rel.startswith(('ClassroomLoop/','local/video-204032-loop/','demo/','SplatLab/src/'))
                                           or rel in ('tools/find-node.cmd','verification/public/LICENSE'))
            z.write(src,name+'/'+rel,compress_type=zipfile.ZIP_STORED if src.suffix in ('.jpg','.mp4') else zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(dest,'r') as z:
        assert z.testzip() is None
        print('checked',len(z.namelist()),'files,',dest.stat().st_size,'bytes in',dest)
        if args.test_extract:
            target=BASE/'work'/'classroom-loop'/'package-test'
            target.mkdir(parents=True,exist_ok=True)
            if (target/name).exists():raise FileExistsError(target/name)
            z.extractall(target)
            print('unpacked',target/name)
if __name__=='__main__':main()
