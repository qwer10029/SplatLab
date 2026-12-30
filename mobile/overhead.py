"""Depth and floor probability for video training."""
from pathlib import Path
import os,sys,threading
os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1')
sys.path.insert(0,'/tmp/navlib' if Path('/tmp/navlib/transformers/__init__.py').exists() else '/data/deps')
nets=None
model_lock=threading.Lock()
def models():
 global nets
 with model_lock:
    if nets is None:
        import torch
        from transformers import DepthAnythingForDepthEstimation,SegformerForSemanticSegmentation
        device='cuda' if torch.cuda.is_available() else 'cpu'
        nets=[m.from_pretrained('/data/models/'+n,local_files_only=True,use_safetensors=True).eval().to(device) for m,n in [(DepthAnythingForDepthEstimation,'depth'),(SegformerForSemanticSegmentation,'seg')]]
 return nets
def infer(im):
 import torch,torch.nn.functional as F
 dep,seg=models()
 h,w=im.shape[:2]
 x=torch.from_numpy(im[:,:,::-1].copy()).to(dep.device).permute(2,0,1)[None].float()/255
 def vec(a):return x.new_tensor(a)[None,:,None,None]
 x=(x-vec([.485,.456,.406]))/vec([.229,.224,.225])
 with torch.inference_mode():
    size=[max(14,round(42*a/max(h,w))*14) for a in [h,w]]
    depth=dep(F.interpolate(x,size,mode='bicubic',align_corners=False)).predicted_depth
    z=F.interpolate(depth[:,None],(h,w),mode='bicubic',align_corners=False)[0,0]
    logits=seg(F.interpolate(x,(512,512),mode='bilinear',align_corners=False)).logits
    prob=logits.softmax(1)[:,[3,28]].sum(1,keepdim=True)
    floor=F.interpolate(prob,(h,w),mode='bilinear',align_corners=False)[0,0]
 return z.cpu().numpy().clip(.08,12),floor.cpu().numpy()
