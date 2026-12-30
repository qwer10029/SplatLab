"""Classify existing Gaussian centres. Never synthesize cells or connect gaps by drawing a path."""
from scene_io import WORK,CAP,load_train,views_from,unpack,camera_K,tensor as t,save_json
import torch,gsplat,time,cv2,argparse
import numpy as np

@torch.no_grad()
def main(root):
    d=load_train(root)
    rec=tuple(t(x) for x in unpack(root/'room.splat'))
    xyz,quat,scale,alpha,color=rec
    n=len(xyz)
    K=t(camera_K(d,800));small=K.clone();small[:2]*=.5
    views=t(views_from(d))
    y=xyz[:,1]
    zero=torch.zeros(n,device='cuda')
    vis=zero.clone();floor=zero.clone()
    seen=zero.clone();flat=zero.clone();floor2=zero.clone()
    start=time.time()
    for j,M in enumerate(views):
        xy=(xyz@M[:3,:3].T+M[:3,3])@K.T
        z=xy[:,2]
        uv=torch.round(xy[:,:2]/z[:,None].clamp(min=.01)).long()
        u,v=uv.T
        ok=(z>.25)&(z<6)&(u>=0)&(u<800)&(v>=0)&(v<450)
        idx=torch.where(ok)[0]
        u,v,z=u[idx],v[idx],z[idx]
        with np.load(CAP/'depth'/(str(int(d['indices'][j])).zfill(4)+'.npz')) as meta:
            depth=t(meta['d'])[v,u];p=t(meta['p'])[v,u]/255
        q=torch.median(z/depth)
        keep=(q*depth-z).abs()<torch.maximum(z*.21,torch.full_like(z,.27))
        if j%2==0:
            vis[idx[keep]]+=1
            floor[idx[keep]]+=p[keep]
        # Supplement noisy semantic segmentations by checking the actual rendered
        # surface, its alpha, camera-space depth, and the calibrated ground plane.
        out,op,_=gsplat.rasterization(*rec,M[None],small[None],400,225,near_plane=.12,
                                       far_plane=12.,render_mode='RGB+ED',packed=False)
        zz=out[0,v//2,u//2,3]
        aa=op[0,v//2,u//2,0]
        visible=((zz-z).abs()<.035+.026*z)&(aa>.80)
        seen[idx[visible]]+=1
        floor2[idx[visible]]+=p[visible]
        # Distance to y=0 for the RGB-D surface along the projection ray.
        cam_y=float(d['C'][j,1])
        hit_y=cam_y+(y[idx]-cam_y)*zz/z
        groundview=visible&(hit_y.abs()<.04)&keep
        flat[idx[groundview]]+=1
    print('votes seconds',round(time.time()-start,1))
    r=floor/vis.clamp(min=1)
    base=((vis>=2)&(r>.56)&(y.abs()<.16))|((y.abs()<.055)&(r>.3))
    label=torch.where(base,1,torch.where((y>.055)&(r<.5),2,0))
    arr=lambda x:x.detach().cpu().numpy()
    arr(label).astype('u1').tofile(root/'semantic-original.bin')
    print('original labels',np.bincount(arr(label)))
    np.savez(root/'votes.npz',vis=arr(vis),floor=arr(floor),seen=arr(seen),flat=arr(flat),floor2=arr(floor2))
    # Additional floor support only for genuinely visible, flat, near-ground surfaces.
    # Use conservative obstacle tests even if a plane around a desk is segmented as floor.
    plane=(flat>=3)&(flat>=.55*seen)&(y.abs()<.038)
    sem=(floor2>.55*seen)&(seen>=2)&(y.abs()<.055)
    support=plane|sem
    obstacle=(y>.055)&(seen>=2)
    labels=torch.where(support,1,torch.where(obstacle,2,0))
    arr(labels).astype('u1').tofile(root/'semantic-observed.bin')
    print('observed labels',np.bincount(arr(labels)))
    # Frame all observed desks and open ends, including the short upper spur.
    area=((-1.40,-5.10),(6.85,1.88))
    res=200
    (x,z),(xx,zz)=area;w,h=int(round((xx-x)*res)),int(round((zz-z)*res))
    V=t([[1,0,0,-(xx+x)*.5],[0,0,1,-(zz+z)*.5],[0,-1,0,4],[0,0,0,1]])
    cam=t([[res,0,w/2],[0,res,h/2],[0,0,1]])
    bg=t([[.045,.071,.096]])
    for tag,mask in [('top', (y>-.18)&(y<1.5)),('floor', (y>-.06)&(y<.27))]:
        sub=tuple(item[mask] for item in rec)
        image,aa,_=gsplat.rasterization(*sub,V[None],cam[None],w,h,near_plane=.1,
                camera_model='ortho',backgrounds=bg,packed=False)
        im=arr(image[0].clip(0,1))
        cv2.imwrite(str(root/(tag+'.jpg')),np.rint(im[:,:,::-1]*255).astype('u1'),[cv2.IMWRITE_JPEG_QUALITY,95])
    save_json(root/'ortho.json',dict(extent=area,width=w,height=h,res=res))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('train')
    ap.add_argument('--evaluate',action='store_true')
    opt=ap.parse_args()
    assert opt.train.isalnum()
    main(WORK/opt.train)
    if opt.evaluate:
        from surface import classify
        from render_check import main as render
        classify(WORK/opt.train)
        render(WORK/opt.train,'strict')
