"""Export a classic local script for a double-clickable, server-free inspection view."""
import json, shutil, numpy as np
from scene_io import OUT, WORK, read_json

def project(route,views,K):
    p=np.array(route)
    P=np.c_[p[:,0],np.zeros(len(p)),p[:,1],np.ones(len(p))]
    Q=P[None]@views.transpose(0,2,1)@K.T
    x,y=(Q[:,:,:2]/Q[:,:,2,None].clip(.1)*1.2).transpose(2,0,1)
    depth=np.fromfile(OUT/'replay/depth.bin',np.uint8).reshape(len(views),180,320)
    d=depth[np.arange(len(views))[:,None],np.floor(y/3).astype(int).clip(0,179),np.floor(x/3).astype(int).clip(0,319)]
    visible=(Q[:,:,2]>.20)&(x>24)&(x<936)&(y>24)&(y<516)&((d==0)|(d*.025+.055>=Q[:,:,2]))
    # Minimise local framing error while avoiding jitter and toggling back and forth
    # between neighbouring photographs. Never invent a viewpoint or move the route.
    cost=np.hypot(x-480,y-310)+5000*(~visible)
    seq=np.arange(len(views))
    jump=abs(seq[:,None]-seq[None,:])
    jump=np.minimum(jump,len(views)-jump)
    transition=(jump!=0)*80+6*jump
    table=cost[:,0];prev=[]
    for j in range(1,len(p)):
        candidates=table[:,None]+transition
        parent=np.argmin(candidates,axis=0)
        table=candidates[parent,seq]+cost[:,j]
        prev.append(parent)
    path=[np.argmin(table)]
    for step in reversed(prev):path.append(step[path[-1]])
    path=np.array(path[::-1])
    sel=(path,np.arange(len(path)))
    valid=visible[sel]
    print('Ground marker visible',int(valid.sum()),'/',len(path),'views used',len(set(path)))
    return [[int(j),int(round(u)),int(round(v))] if ok else [int(j),None,None]
            for j,u,v,ok in zip(path,x[sel],y[sel],valid)]

def main():
    load=lambda name:read_json(OUT/(name+'.json'))
    meta=load('replay/poses')
    scores=load('render-evaluation')
    plan=load('navigation')
    train=load('source-pose')
    video=load('video')
    views=np.array(meta['views'])
    K=np.array(meta['K'])
    centers=-np.einsum('nji,nj->ni',views[:,:,:3],views[:,:,3])
    angles=np.arctan2(views[:,2,2],views[:,2,0])
    camera=np.c_[centers[:,[0,2]],angles]
    positions=np.array(train['C'])[:,[0,2]]
    train_frames=train['frames']
    # Display the actual per-frame PnP pose, including the difference from the fitted track.
    records=[]
    for i,(m,s) in enumerate(zip(meta['info'],scores)):
        assert s['frame']==m['frame'] and train_frames[i]<m['frame']<train_frames[i+1]
        records.append(dict(frame=m['frame'],inliers=m['inliers'],psnr=round(s['psnr'],2),
                         pose=camera[i].round(6).tolist(),index=i,base=i))
    sequence=load('sequence')
    assert sequence['summary']['interpolated']==[]
    folder=OUT/'ends'
    folder.mkdir(exist_ok=True)
    for f,idx in [(0,0),(train_frames[-1],len(records)+1)]:
        row=sequence['rows'][f]
        assert row['frame']==f and row['train']
        m=np.array(row['M'])
        pose=[row['C'][0],row['C'][2],float(np.arctan2(m[2,2],m[2,0]))]
        records.insert(idx,dict(frame=f,psnr=round(row['psnr'],2),pose=pose,index=None,
                                 base=0 if f==0 else len(positions)-1))
        for leaf in ['real','rendered']:
            shutil.copyfile(WORK/'movie'/leaf/f'{f:04d}.jpg',folder/f'{leaf}-{f}.jpg')
    nav=np.array(plan['route'])
    pointers=project(nav,views,K)
    grid=load('access')
    payload=dict(ortho=load('ortho'),summary=load('metrics'),sequence=sequence['summary'],cameras=records,
                 keyframes=train_frames,track=positions.round(6).tolist(),fps=video['fps'],
                 dog=nav.round(6).tolist(),pins=pointers,stops=plan['stops'][:4],
                 legs=[[leg['first'],leg['last']] for leg in plan['legs']],
                 access=grid['component'],step=grid['step'])
    js='window.LOOP_DATA='+json.dumps(payload,ensure_ascii=False,allow_nan=False,separators=(',',':'))+';\n'
    (OUT/'preview.js').write_text(js,encoding='utf-8')

if __name__=='__main__':main()
