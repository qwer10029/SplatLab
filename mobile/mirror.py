"""Transient, single-phone mirror. Accessed under the map lock."""
import base64,time,secrets,cv2,numpy as np
class Mirror:
    def __init__(self):
        self.reset()
    def reset(self):
        self.latest=None;self.pending=None;self.stamp=0;self.n=0
    def exchange(self,path,req,state,locator):
        now=time.monotonic()
        if now-self.stamp>3:self.reset()
        if state.get('kind')!='video' or state.get('stage')!='ready' or req.get('id')!=state.get('id'):
            return {'error':'训练地图已切换，请刷新页面'},409
        if path=='/share':
            jpg=base64.b64decode(req['jpg'],validate=True)
            im=cv2.imdecode(np.frombuffer(jpg,'u1'),cv2.IMREAD_COLOR)
            if im is None or im.shape[1]!=800 or not 320<=im.shape[0]<=1424:raise ValueError('画面尺寸异常')
            if self.latest and self.latest['source']!=req['source']:return {'error':'已有手机连接，请关闭旧页面'},409
            pose=locator.match(im)
            self.n+=1
            self.latest=dict(source=req['source'],seq=self.n,pose=pose,jpg=req['jpg'],ui=req['ui'])
            self.stamp=time.monotonic()
            if self.pending and (req.get('ack')==self.pending['key'] or now>self.pending['until']):self.pending=None
            return dict(id=state['id'],pose=pose,cmd=self.pending),200
        if not self.latest:return dict(offline=True),200
        if path=='/mirror':
            if req.get('source')==self.latest['source'] and req.get('seq')==self.n:return dict(same=True),200
            return self.latest,200
        if req.get('source')!=self.latest['source'] or self.pending:return {'error':'连接变更或操作未完成，请稍后重试'},409
        cmd=req['action']
        if cmd not in ('select','start','pause','again'):raise ValueError('无效的指令')
        if cmd=='select':
            v=np.asarray(req['target'],float)
            if v.shape!=(3,) or not np.isfinite(v).all() or np.max(np.abs(v))>100:raise ValueError('无效目标')
        self.pending=dict(key=secrets.token_hex(10),action=cmd,target=req.get('target'),until=now+2)
        return dict(sent=True),200
mirror=Mirror()
