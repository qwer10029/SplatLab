"""Obtain floor support and reject appearance-only floaters with independent evidence."""
from scene_io import WORK, CAP, load_train, read_json, unpack, save_json
import numpy as np
import argparse

def evidence_masks(e):
    # This clip has wood flooring, black chair feet, and a white lectern.
    # Colour alone cannot declare a cell free. Use either baseline-separated views
    # or a local concentration of distinct triangulated near-floor features.
    wood=(e['temperature']>=14)&(e['contrast']>=67)
    multi=(e['consensus']>=3)&(e['baseline']>=.14)
    floor3d=(e['low']>=6)&(e['high']<.20*e['low'])&(e['count']>=4)
    near=(e['low']>=1.2)&(e['high']<np.maximum(1.8,e['low']*.28))
    repeated=(e['high']<.8)&(e['consensus']>=5)&(e['baseline']>.25)&(e['frac']>=.36)
    return wood&((multi&near)|floor3d|repeated)

def classify(root):
    spec=read_json(root/'train.json')
    path=WORK/spec['run']/spec['model']
    e=dict(np.load(path/'floor-evidence.npz'))
    v=dict(np.load(root/'votes.npz'))
    xyz,q,s,a,rgb=unpack(root/'room.splat')
    x,y,z=xyz.T
    h,w=e['low'].shape
    u=np.rint((x-e['x0'])*e['res']).astype(int)
    j=np.rint((z-e['z0'])*e['res']).astype(int)
    inside=(u>=0)&(u<w)&(j>=0)&(j<h)
    u=u.clip(0,w-1);j=j.clip(0,h-1)
    clear=inside&evidence_masks(e)[j,u]
    seen=v['seen'];flat=v['flat']
    semantic=v['floor2']/seen.clip(min=1)
    support=inside&(abs(y)<.045)&(seen>=2)&((flat>=2)|(semantic>.55)|clear)&(e['count'][j,u]>=3)&(e['contrast'][j,u]>55)
    # Ground support and obstacle rejection are different decisions. An excluded
    # floater remains unlabelled. It does not create synthetic navigable floor.
    obstacle=(y>.055)&~clear
    raw=np.where(support,1,np.where(obstacle,2,0)).astype('u1')
    raw.tofile(root/'semantic-consensus.bin')
    print('consensus counts',np.bincount(raw),'supported by at least',int(seen[support].min()),'views')
    # Alternative with independent preservation of dark, repeatedly observed
    # elevated structure, even above a patch of confident floor.
    retained=(y>.055)&(seen>=3)&(rgb.mean(axis=1)<.22)&((e['high'][j,u]>=1.)|(e['contrast'][j,u]<85))
    strong=(y>.055)&(e['high'][j,u]>4)&(seen>=3)
    strict=np.where(support,1,np.where(obstacle|retained|strong,2,0)).astype('u1')
    strict.tofile(root/'semantic-strict.bin')
    print('strict counts',np.bincount(strict),'extra obstacles',int((strict!=raw).sum()))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('train')
    args=ap.parse_args()
    assert args.train.isalnum()
    classify(WORK/args.train)
