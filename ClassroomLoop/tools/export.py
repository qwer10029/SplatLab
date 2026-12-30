"""Publish a separately addressable map. Refuse any existing output contents."""
import json, argparse, shutil, os, sys
from pathlib import Path
import numpy as np
from scene_io import WORK, CAP, OUT, save_json, read_json, load_train, views_from, camera_K

def copy(src,dst):
    if dst.exists():raise FileExistsError(dst)
    dst.parent.mkdir(exist_ok=True,parents=True)
    shutil.copyfile(src,dst)

def navigation_config(plan):
    A,B,C,D=plan['stops'][:4]
    return dict(name='教室环线',start=A,goals=[C,B,D],labels=['对角','左侧','下侧'],center=[2.65,-1.58],scale=102)

def simulation(plan):
    return {k:plan[k] for k in ('winding','gap','length','steps','bad','bodyFails','minK','chords','floor','obstacles')}

def update_waypoints(name,variant):
    # Only update a matching, previously exported loop map after full validation.
    assert name.isalnum() and variant.isalnum()
    gen=WORK/name
    metrics=read_json(OUT/'metrics.json')
    assert metrics['source']==name and metrics['semantic']==variant
    assert (gen/'room.splat').read_bytes()==(OUT/'room.splat').read_bytes()
    assert (gen/f'semantic-{variant}.bin').read_bytes()==(OUT/'semantic.bin').read_bytes()
    plan=read_json(gen/f'loop-{variant}.json')
    assert not plan['bad'] and not plan['bodyFails'] and plan['minK']>1.00001
    assert abs(abs(plan['winding'])-1)<1.e-6 and plan['gap']<.018
    metrics['simulation']=simulation(plan)
    save_json(OUT/'navigation.json',plan)
    save_json(OUT/'config.json',navigation_config(plan))
    save_json(OUT/'metrics.json',metrics)

def export(name,variant):
    assert name.isalnum() and variant.isalnum()
    target=OUT
    target.mkdir(exist_ok=True)
    if any(target.iterdir()):raise FileExistsError('Output is not empty. Use a fresh /out mount.')
    gen=WORK/name
    opt=read_json(gen/'train.json')
    sfm=WORK/opt['run']/opt['model']
    d=load_train(gen)
    audit=read_json(sfm/'audit.json')
    cam=read_json(CAP/'frames.json')
    test=read_json(sfm/'replay/poses.json')
    scores=read_json(gen/'eval.json')
    plan=read_json(gen/f'loop-{variant}.json')
    grid=read_json(gen/f'grid-{variant}.json')
    labels=np.fromfile(gen/f'semantic-{variant}.bin','u1')
    pts=len(labels)
    assert (gen/'room.splat').stat().st_size==32*pts
    assert len(test['views'])==len(test['info'])==len(scores)
    assert [v['frame'] for v in scores]==[v['frame'] for v in test['info']]
    assert not set(v['frame'] for v in scores)&set(d['frames'])
    assert grid['loop'] and not plan['bad'] and not plan['bodyFails']
    assert abs(abs(plan['winding'])-1)<1e-6 and plan['gap']<.018
    for src,dst in [('room.splat','room.splat'),(f'semantic-{variant}.bin','semantic.bin'),
                    ('ortho.json','ortho.json'),('top.jpg','top.jpg'),('floor.jpg','floor.jpg'),
                    ('depth.bin','replay/depth.bin'),('eval.json','render-evaluation.json'),
                    ('train.json','training.json'),('history.json','training-history.json'),
                    ('votes.npz','votes.npz'),(f'loop-{variant}.json','navigation.json'),
                    (f'grid-{variant}.json','access.json')]:
        copy(gen/src,target/dst)
    copy(sfm/'validation.json',target/'validation.json')
    copy(sfm/'audit.json',target/'sfm-audit.json')
    copy(sfm/'replay/poses.json',target/'replay/poses.json')
    for j in range(len(scores)):
        for n,folder in [('replay',sfm),('rendered',gen)]:
            filename=f'{j:04d}.jpg'
            copy(folder/n/filename,target/n/filename)
    names=[f'{j:04d}.jpg' for j in d['indices']]
    save_json(target/'registered.json',names)
    save_json(target/'video.json',dict(fps=cam['fps'],frames=d['frames'].tolist(),times=(d['frames']/cam['fps']).tolist()))
    anchors=dict(np.load(sfm/'anchors.npz'));anchors['des']=anchors['des'].astype('f')
    np.savez(target/'anchors.npz',**anchors)
    save_json(target/'demo-poses.json',dict(K=camera_K(d,800).tolist(),views=views_from(d).tolist()))
    centers=d['C'][:,[0,2]]
    cell=.05
    start=np.floor((np.min(centers,axis=0)-5)/cell)*cell
    w,h=np.ceil((np.max(centers,axis=0)+5-start)/cell).astype(int)
    save_json(target/'grid.json',dict(w=int(w),h=int(h),x=float(start[0]),z=float(start[1]),cell=cell,gaussians=pts,
              frames=len(centers),kind='video',steps=opt['steps'],start=centers[0].tolist(),height=float(np.median(d['C'][:,1])),
              scaleSource='estimated'))
    fr={int(j):c for j,c in zip(d['frames'],d['C'])}
    for e,M in zip(test['info'],test['views']):
        M=np.array(M);fr[e['frame']]=-M[:,:3].T@M[:3,3]
    metrics=dict(video='VID_20261221_204032.mp4',inputFrames=662,registered=len(centers),
             firstLastTracks=audit['shared'][0],adjacentMinTracks=min(audit['shared'][1:]),
             firstLastXZ=float(np.linalg.norm(centers[0]-centers[-1])),
             firstLastXYZ=float(np.linalg.norm(d['C'][0]-d['C'][-1])),
             projectedLength=float(np.linalg.norm(np.diff(centers,axis=0),axis=1).sum()),
             largestInterval=float(np.linalg.norm(np.diff(d['C'],axis=0),axis=1).max()),
             previousProblemPairs=[dict(frames=[a,b],displacement=float(np.linalg.norm(fr[a]-fr[b]))) for a,b in [(183,192),(231,240)]],
             cameraHeightMedian=float(np.median(d['C'][:,1])),scale='monocular estimate',
             renderPSNRMedian=float(np.median([e['psnr'] for e in scores])),gaussians=pts,steps=opt['steps'],
             relocalization=dict(tested=test['total'],passed=len(test['views'])),connectedCells=grid['counts'][0],
             semantic=variant,source=name,simulation=simulation(plan))
    save_json(target/'metrics.json',metrics)
    # A separate viewer serves its own config, never changing the SplatLab scene map.
    save_json(target/'config.json',navigation_config(plan))
    save_json(target/'source-pose.json',dict(K=d['K'].tolist(),R=d['R'].tolist(),C=d['C'].tolist(),frames=d['frames'].tolist()))
    print(json.dumps(metrics,ensure_ascii=False,indent=2))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('train')
    ap.add_argument('--variant',default='strict')
    ap.add_argument('--waypoints-only',action='store_true')
    opt=ap.parse_args()
    if opt.waypoints_only:update_waypoints(opt.train,opt.variant)
    else:export(opt.train,opt.variant)
