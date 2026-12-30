"""Loopback-only field demo. One active map, one in-memory phone frame."""
import base64,json,re,threading,time,math
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
import cv2,numpy as np
from tracking import Tracker

src=Path(__file__).parent
maps={'class':Path('/data/video-204032-loop'),'classic':Path('/data/video-204032'),'room':Path('/data/video-162144')}
legacy={'today':'room','monday':'classic'}
shared={'planner.mjs','simulation.mjs','live.mjs'}
mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html;charset=utf-8','.jpg':'image/jpeg','.json':'application/json'}
lock=threading.Lock()
pool=ThreadPoolExecutor(1)
scene='class'
last={}
drive=None
model=None

@lru_cache(2)
def load(root):
    return Tracker(root,live=True)

def activate(key):
    global scene,last,model,drive
    if key!=scene or model is None or (model.done() and model.exception()):
        last={};drive=None
        scene=key
        model=pool.submit(load,maps[key])
    return status()

def status():
    ready=model is not None and model.done()
    failed=ready and model.exception() is not None
    return dict(scene=scene,map=maps[scene].name,ready=ready and not failed,failed=failed)

def accept_drive(msg):
    """Only validated scene-space simulation data may be returned to the USB camera."""
    global drive
    if not isinstance(msg,dict) or msg.get('scene')!=scene or msg.get('map')!=maps[scene].name:return False
    number=lambda x:type(x) in (int,float) and abs(x)<10000 and math.isfinite(x)
    pair=lambda x:isinstance(x,list) and len(x)==2 and all(number(v) for v in x)
    stamp=msg.get('stamp')
    if type(stamp) not in (int,float) or not math.isfinite(stamp) or not 0<=time.time()-stamp<1.3:return False
    if stamp>last.get('stamp',0) or drive and stamp<drive['stamp']:return False
    if not msg.get('show'):
        drive=None
        return True
    if not pair(msg.get('p')) or not all(number(msg.get(k)) for k in ('length','yaw')):return False
    line=msg.get('points')
    if not isinstance(line,list) or not 1<=len(line)<=180 or not all(pair(p) for p in line):return False
    drive=dict(stamp=stamp,p=msg['p'],yaw=msg['yaw'],length=msg['length'],points=line,
               moving=msg.get('moving') is True,occlusion=msg.get('occlusion') is True)
    return True

def capture(im,jpg):
    global last
    start=time.monotonic()
    meta=dict(status(),shape=im.shape[:2])
    overlay={}
    if meta['ready']:
        tracker=model.result()
        if not last.get('ready'):tracker.prev=None
        scale=min(1,1080/max(im.shape))
        if scale<1:im=cv2.resize(im,None,fx=scale,fy=scale,interpolation=cv2.INTER_AREA)
        try:
            pose=tracker.match(im)
            if pose:
                pose['focal']/=scale
                overlay=tracker.overlay(pose,meta['shape'])
        except Exception as error:
            tracker.prev=None
            print('Tracking failed:',error)
    meta.update(stamp=time.time(),pose=overlay.get('pose'),ms=round(1000*(time.monotonic()-start)))
    last={**meta,**overlay,'jpg':base64.b64encode(jpg).decode()}
    return meta

def asset(path):
    parts=path.strip('/').split('/')
    area=parts[0]
    f='index.html' if path.endswith('/') else parts[-1]
    if path=='/camera':return src/'camera.html'
    if path in ('/three.js','/dog.mjs'):return Path('/site')/f
    if area=='studio' and len(parts)==3 and parts[1] in maps:
        root=maps[parts[1]]
        if f in ('room.splat','semantic.bin','config.json'):return root/f
        if f in ('poses.json','depth.bin') or re.fullmatch(r'\d{4}\.jpg',f):return root/'replay'/f
    if area not in (*legacy,'studio'):return
    if len(parts)<=2:
        if f in shared:return src/f
        if f in ('dog.mjs','three.js'):return Path('/site')/f
        if f in ('index.html','app.mjs'):return (src if area=='studio' else src.parent/'legacy')/f
        if area=='studio' and f in ('style.css','camera.mjs','draw.mjs','notes.mjs','tour.mjs','phone.mjs'):return src/f
    if area in legacy:
        root=maps[legacy[area]]
        if f in ('room.splat','semantic.bin','config.json','demo-poses.json'):return root/f
        if f=='replay.json':return root/'replay/poses.json'
        if len(parts)==3 and re.fullmatch(r'\d{4}\.jpg',f):
            if parts[1]=='replay':return root/'replay'/f
            if parts[1]=='images':
                names=json.loads((root/'registered.json').read_text())
                if int(f[:4])<len(names):return root/'images'/names[int(f[:4])]

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass

    def send(self,data,kind='application/json',code=200):
        if not isinstance(data,bytes):data=json.dumps(data).encode()
        self.send_response(code)
        self.send_header('Content-Type',kind)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        try:self.wfile.write(data)
        except (BrokenPipeError,ConnectionResetError):pass

    def valid(self):
        port=self.server.server_port
        return self.headers.get('Host') in (f'127.0.0.1:{port}',f'localhost:{port}')

    def do_POST(self):
        if not self.valid() or self.headers.get('X-Lab')!='1':return self.send({},code=403)
        parts=urlsplit(self.path)
        if parts.path=='/scene':
            q=parse_qs(parts.query,keep_blank_values=True)
            if list(q)!=['scene'] or len(q['scene'])!=1 or q['scene'][0] not in maps:return self.send({},code=400)
            with lock:result=activate(q['scene'][0])
            return self.send(result)
        if parts.path=='/drive':
            size=self.headers.get('Content-Length','')
            if not size.isdigit() or not 0<int(size)<20000:return self.send({},code=400)
            try:msg=json.loads(self.rfile.read(int(size)))
            except (ValueError,RecursionError):return self.send({},code=400)
            with lock:accepted=accept_drive(msg)
            return self.send(dict(accepted=accepted))
        if parts.path!='/camera':return self.send({},code=404)
        size=self.headers.get('Content-Length','')
        if not size.isdigit() or not 0<int(size)<1500000:return self.send({},code=400)
        b=self.rfile.read(int(size))
        im=cv2.imdecode(np.frombuffer(b,'u1'),1) if b.startswith(b'\xff\xd8') else None
        if im is None:return self.send({},code=400)
        params=parse_qs(parts.query)
        with lock:
            result=capture(im,b)
            last['phoneClient']=params.get('overlay')==['1']
            last['phoneAR']=last['phoneClient'] and params.get('shown')==['1']
            last['controller']=bool(drive and 0<=time.time()-drive['stamp']<1.25)
            if last['phoneClient'] and result['pose'] and last['controller']:
                result=dict(result,drive=drive,depth=last.get('depth') if drive['occlusion'] else None)
        self.send(result)

    def do_GET(self):
        if not self.valid():return self.send({},code=403)
        url=urlsplit(self.path)
        path=url.path
        if path in ('/live','/health'):
            snap=status()
            frame=last
            if frame.get('scene')==snap['scene']:snap={**frame,**snap}
            if path=='/health':return self.send({k:v for k,v in snap.items() if k not in ('jpg','depth')})
            query=parse_qs(url.query)
            # A pre-upgrade studio tab still has the original two-sided coordinate frame.
            if 'since' in query and snap['scene']=='class' and not query.get('map') and '/studio/' in self.headers.get('Referer',''):
                return self.send(dict(scene='class-loop',map=snap['map'],ready=False))
            if 'stamp' in snap and query.get('since')==[str(snap['stamp'])]:
                return self.send(dict(stamp=snap['stamp'],unchanged=True,scene=snap['scene'],map=snap['map']))
            return self.send(snap)
        if path in ('/','/today','/monday','/studio'):
            self.send_response(302)
            self.send_header('Location','/studio/?scene=class#live' if path=='/' else path+'/')
            self.end_headers()
            return
        p=asset(path)
        if not p or not p.is_file():return self.send({},code=404)
        self.send(p.read_bytes(),mime.get(p.suffix,'application/octet-stream'))

if __name__=='__main__':
    activate(scene)
    ThreadingHTTPServer.request_queue_size=64
    ThreadingHTTPServer(('0.0.0.0',8790),Handler).serve_forever()
