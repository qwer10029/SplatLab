"""One clocked controller per client. Call under the server walk lock."""
from visual import Renderer, Roadmap, iterate, np
import time

class Sessions:
    def __init__(self):
        self.key=None
        self.sessions={}

    def tick(self,root,req):
        token=req.get('token','')
        seq=req.get('seq')
        if not isinstance(token,str) or not 16<=len(token)<=64 or type(seq)!=int or not 0<=seq<600:
            raise ValueError('无效的仿真请求')
        now=time.monotonic()
        if self.key!=root:
            self.sessions.clear()
            self.key=root
            self.renderer=None
            self.road=Roadmap(root)
        for old in list(self.sessions):
            if now-self.sessions[old]['time']>180:del self.sessions[old]
        s=self.sessions.get(token)
        if s is None:
            if seq!=0:raise ValueError('仿真已过期，请重新选择目标')
            pts=np.asarray(req.get('points'),float)
            if pts.ndim!=2 or pts.shape[1]!=2 or not 2<=len(pts)<=512 or not np.isfinite(pts).all() or np.linalg.norm(np.diff(pts,axis=0),axis=1).sum()>16:
                raise ValueError('路线无效或过长')
            if not all(self.road.free(a,b) for a,b in zip(pts,pts[1:])):raise ValueError('高斯碰撞复查未通过')
            if self.renderer is None:self.renderer=Renderer(root)
            if len(self.sessions)>=5:del self.sessions[min(self.sessions,key=lambda k:self.sessions[k]['time'])]
            s=self.sessions[token]=dict(time=now,seq=-1,steps=iterate(pts,self.renderer,self.road),points=pts.tolist())
        if seq==0 and req.get('points')!=s['points']:raise ValueError('路线已更改')
        if seq==s['seq']:return s['last']
        if seq!=s['seq']+1 or 'steps' not in s:raise ValueError('请求顺序错误，请重新选点')
        try:
            packet=next(s['steps'])
        except StopIteration as done:
            r=done.value
            del s['steps']
            packet={k:r[k] for k in ('accepted','attempts','dt','gap','result','rmse')}
            packet.update(frame=r['frames'][-1],image=r['images'][-1] if seq%3==0 else None)
        except Exception:
            del self.sessions[token]
            raise
        packet.update(seq=seq,token=token)
        s.update(seq=seq,last=packet,time=time.monotonic())
        return packet

sessions=Sessions()
