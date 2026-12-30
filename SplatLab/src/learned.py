import sys,cv2,numpy as np,torch
sys.path.insert(0,'/data/xfeat')
from modules.xfeat import XFeat

def load():
 return XFeat(weights=torch.load('/data/xfeat/weights/xfeat.pt',map_location='cpu',weights_only=True),top_k=1200)

def extract(net,im):
 f=net.detectAndCompute(torch.as_tensor(im,device='cuda')[None,None].float()/255)[0]
 return f['keypoints'].cpu().numpy(),f['descriptors']

class ReferenceBank:
 def __init__(self,root):
    self.net=load()
    from modules.lighterglue import LighterGlue
    self.glue=LighterGlue()
    A=np.load(root/'anchors.npz')
    a=np.load(root/'learned.npz')
    self.xyz=[];self.last=None
    count=650
    self.bank=torch.zeros((a['ids'].max().item()+1,count,64),device='cuda',dtype=torch.float16)
    for j in range(len(self.bank)):
        ids=np.where(a['ids']==j)[0][:count]
        self.xyz.append(a['xyz'][ids])
        self.bank[j,:len(ids)]=torch.as_tensor(a['des'][ids],device='cuda')
    V=A['views']
    X=np.zeros((len(V),count,3))
    for j,points in enumerate(self.xyz):X[j,:len(points)]=points
    P=(X@V[:,:3,:3].transpose(0,2,1)+V[:,None,:3,3])@A['K'].T
    self.uv=torch.tensor(np.clip(P[:,:,:2]/P[:,:,2:].clip(.01),[0,0],[799,449]),device='cuda',dtype=torch.float32)
 @torch.inference_mode()
 def query(self,gray,angle):
    h,w=gray.shape
    im=np.ascontiguousarray(np.rot90(gray,angle))
    sx,sy=im.shape[1]/800,im.shape[0]/450
    p,F=extract(self.net,cv2.resize(im,(800,450),interpolation=cv2.INTER_AREA))
    if len(p)<12:return []
    uv=torch.tensor(p,device='cuda')
    x,y=p[:,0]*sx,p[:,1]*sy
    p=np.column_stack({0:(x,y),1:(w-1-y,x),-1:(y,h-1-x),2:(w-1-x,h-1-y)}[angle]).astype('f')
    # Mutual nearest neighbors in each reference independently.
    sim=self.bank@F.half().T
    val,idx=sim.max(2)
    back=sim.argmax(1)
    valid=(val>.72)&(back.gather(1,idx)==torch.arange(idx.shape[1],device='cuda'))
    scores=(valid*(val-.68)).sum(1)
    # Include separated views so one cluster of almost identical frames cannot dominate.
    ranked=scores.argsort(descending=True).tolist()
    top=ranked[:5]
    for j in ranked[5:]:
        if min(abs(j-k) for k in top)>3:top.append(j)
        if len(top)==9:break
    size=torch.tensor([[800.,450.]],device='cuda').expand(len(top),2)
    matches=self.glue(dict(keypoints0=uv[None,:800].expand(len(top),-1,-1),
        descriptors0=F[None,:800].expand(len(top),-1,-1),
        keypoints1=self.uv[top],descriptors1=self.bank[top].float(),
        image_size0=size,image_size1=size),min_conf=.1)['matches']
    results=[]
    pool={}
    for j,pairs in zip(top,matches):
        if not len(pairs):continue
        i,k=pairs.cpu().numpy().T
        mask=k<len(self.xyz[j]);i,k=i[mask],k[mask]
        if len(i)>=12:results.append((p[i],self.xyz[j][k],j))
        for u,v in zip(i,k):pool.setdefault(u,[]).append(self.xyz[j][v])
    # A feature seen in several views casts just one vote in PnP.
    if len(pool)>=16:
        idx=np.array(list(pool))
        results.append((p[idx],np.float32([np.median(v,axis=0) for v in pool.values()]),-1))
    return results

