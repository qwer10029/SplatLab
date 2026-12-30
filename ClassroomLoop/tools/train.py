"""Train the independent loop model, directly export 32-byte Gaussian records."""
from scene_io import WORK, CAP, camera_K, pack, save_json, tensor as t, views_from
import argparse,time
from pathlib import Path
from scipy.spatial import cKDTree
import cv2, numpy as np, torch, gsplat
from torch.nn import functional as F
from surface import evidence_masks

def load_support(d,folder,paths):
    # Independent source RGB consistency protects the training loss from
    # projecting furniture or moving people onto the floor below them.
    e=dict(np.load(folder/'floor-evidence.npz'))
    hit=evidence_masks(e)&(e['high']<1.8)&(e['count']>=4)&(e['contrast']>72)
    s=e['res'];x0=e['x0'];z0=e['z0']
    G=np.array([[1/s,0,x0],[0,0,0],[0,1/s,z0],[0,0,1]])
    K=camera_K(d,800)
    yy,xx=np.mgrid[:450,:800].astype('f')
    ray=np.stack([(xx+.5-K[0,2])/K[0,0],(yy+.5-K[1,2])/K[1,1],np.ones_like(xx)],2)
    masks=[]
    for j,(r,c,path) in enumerate(zip(d['R'],d['C'],paths)):
        H=K@np.c_[r,-r@c]@G
        rgb=cv2.resize(cv2.imread(str(path)),(800,450),interpolation=cv2.INTER_AREA)
        use=cv2.warpPerspective(hit.astype('u1'),H,(800,450),flags=cv2.INTER_NEAREST)>0
        exp=cv2.warpPerspective(e['bgr'],H,(800,450))
        diff=cv2.absdiff(rgb,exp).mean(axis=2)
        with np.load(CAP/'depth'/f'{path.stem}.npz') as meta:
            mono=meta['d'].astype('f')
        zz=c[1]/np.maximum(-(ray@r[:,1]),.001)
        ok=use&(diff<23)&(rgb[:,:,2].astype('f')-rgb[:,:,0]>10)&(rgb.mean(axis=2)>66)&(mono>.67*zz)
        masks.append(cv2.erode(ok.astype('u1'),np.ones((5,5),'u1')))
    print('source-verified floor fraction',np.percentile(np.mean(masks,axis=(1,2)),[0,5,50,95,100]))
    return masks

def appearance_loss(pred,truth):
    # 7x7-window SSIM with a 2-pixel stride and full-resolution L1.
    l1=(pred-truth).abs().mean()
    x=pred.permute(2,0,1)[None];y=truth.permute(2,0,1)[None]
    stat=F.avg_pool2d(torch.cat((x,y,x*x,y*y,x*y),1),7,2)
    u,v,x2,y2,xy=stat.split(3,1)
    a=(2*u*v+.0001)/(u*u+v*v+.0001)
    b=(2*(xy-u*v)+.0009)/(x2+y2-u*u-v*v+.0009)
    return .84*l1+.16*(1-(a*b).mean()),l1

def train(opt):
    for name in (opt.run,opt.model,opt.geometry,opt.name):assert name.isalnum()
    assert opt.width%16==0 and opt.width<=1280 and opt.steps>=1000
    src=WORK/opt.run/opt.model/(opt.geometry+'.npz')
    root=WORK/opt.name
    d=dict(np.load(src))
    root.mkdir(exist_ok=False)
    save_json(root/'train.json',vars(opt))
    cv2.setNumThreads(2)
    torch.manual_seed(41)
    rng=np.random.default_rng(143)
    mask=(d['lens']>=3)&(d['err']<2)&(d['pts'][:,1]>-.22)
    xyz=d['pts'][mask];rgb=d['rgb'][mask].astype(float)/255
    print('registered',len(d['C']),'sparse seeds',len(xyz),'source',src)
    gap=cKDTree(xyz).query(xyz,4)[0][:,1:].mean(1).clip(.003,.11)
    q=np.tile([1.,0,0,0],(len(xyz),1))
    size=np.tile(gap[:,None]*.60,(1,3))
    ground=d.get('ground_prior',np.zeros(len(mask),bool))[mask]
    size[ground,1]=np.minimum(size[ground,1],.004)
    params=dict(means=xyz,scales=np.log(size),quats=q,opacities=np.full(len(xyz),-.85),
                colors=np.log((rgb+.005)/(1.005-rgb)))
    params={k:torch.nn.Parameter(t(v)) for k,v in params.items()}
    opts={k:torch.optim.Adam([params[k]],lr=lr,eps=1e-12) for k,lr in
          zip(params,[.00042,.005,.002,.045,.015])}
    strategy=gsplat.DefaultStrategy(refine_start_iter=240,refine_stop_iter=int(.77*opt.steps),
              refine_every=125,reset_every=opt.steps+10,grow_grad2d=opt.grad,prune_opa=.013)
    strategy.check_sanity(params,opts)
    state=strategy.initialize_state(scene_scale=2.5)
    cameras=t(views_from(d))
    paths=[CAP/'images'/f'{k:04d}.jpg' for k in d['indices']]
    support=load_support(d,src.parent,paths) if opt.planes else None
    start=time.time()
    running=[];hist=[]
    def load(width):
        height=width*9//16
        frames=np.stack([cv2.resize(cv2.imread(str(p)),(width,height),interpolation=cv2.INTER_AREA)[:,:,::-1] for p in paths])
        masks=None if support is None else torch.from_numpy(np.stack([
                cv2.resize(m,(width,height),interpolation=cv2.INTER_NEAREST) for m in support])).cuda()
        return width,height,t(camera_K(d,width)),torch.from_numpy(frames).cuda(),masks
    def arrays():
        return (params['means'],F.normalize(params['quats']),params['scales'].exp().clamp(.0007,.16),
                params['opacities'].sigmoid(),params['colors'].sigmoid())
    def render(i):
        args=arrays()
        if opt.planes:
            height=(args[0][:,1:2].abs()-.006).clamp(.0,.23)
            args=(*args[:4],torch.cat([args[4],height],dim=1))
        return gsplat.rasterization(*args,cameras[i:i+1],K[None],w,h,near_plane=.12,far_plane=12.,packed=False)
    @torch.no_grad()
    def save(step,final=False):
        values=[x.detach().cpu().numpy() for x in arrays()]
        buf=pack(*values)
        good=(buf[:,27]>=3)
        file='room.splat' if final else f'step-{step}.splat'
        buf[good].tofile(root/file)
        for i in (0,18,50,65,90,110,140,168,len(cameras)-1):
            out=render(i)[0][0,:,:,:3]
            cv2.imwrite(str(root/f'fit-{i:03d}.jpg'),(out.clamp(0,1).cpu().numpy()[:,:,::-1]*255).astype('u1'))
        print('saved',file,int(good.sum()))
    w,h,K,frames,masks=load(min(opt.start_width,opt.width))
    order=[]
    for step in range(1,opt.steps+1):
        if step==int(opt.switch*opt.steps) and opt.width!=w:
            del frames,masks
            w,h,K,frames,masks=load(opt.width)
        if not order:order=rng.permutation(len(paths)).tolist()
        j=order.pop()
        if len(params['means'])>=opt.cap:strategy.refine_stop_iter=step
        opts['means'].param_groups[0]['lr']=.00042*(.08**(step/opt.steps))
        opts['colors'].param_groups[0]['lr']=.015*(.40**(step/opt.steps))
        img,alpha,info=render(j)
        strategy.step_pre_backward(params,opts,state,step,info)
        loss,l1=appearance_loss(img[0,:,:,:3],frames[j].float()/255.)
        if opt.planes:
            loss=loss+opt.planes*(img[0,:,:,3]*masks[j]).mean()
        if not torch.isfinite(loss):raise ValueError('nonfinite loss')
        loss.backward()
        for optimizer in opts.values():
            optimizer.step()
            optimizer.zero_grad(set_to_none=True)
        strategy.step_post_backward(params,opts,state,step,info)
        running.append(float(l1.detach()))
        if step==1 or step%250==0 or step==opt.steps:
            entry={'step':step,'count':len(params['means']),'l1':float(np.mean(running)),
                   'width':w,'seconds':round(time.time()-start,2),'peak_mib':round(torch.cuda.max_memory_allocated()/2**20)}
            hist.append(entry);print(entry)
            save_json(root/'history.json',hist);running.clear()
        if step==int(.50*opt.steps):save(step)
    save(opt.steps,True)

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--run',default='ring2')
    ap.add_argument('--model',default='fixed')
    ap.add_argument('--geometry',default='ground')
    ap.add_argument('--width',type=int,default=800)
    ap.add_argument('--steps',type=int,default=10000)
    ap.add_argument('--grad',type=float,default=.00032)
    ap.add_argument('--cap',type=int,default=340000)
    ap.add_argument('--start-width',type=int,default=640)
    ap.add_argument('--switch',type=float,default=.55)
    ap.add_argument('--planes',type=float,default=0.)
    train(ap.parse_args())
