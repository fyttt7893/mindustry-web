#!/usr/bin/env python3
"""CDP startScreencast 截帧: cdp-cast.py <outfile>"""
import sys, json, base64, urllib.request, websocket, threading, time
PORT=36133
tabs=json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/list',timeout=10))
t=[x for x in tabs if x.get('type')=='page' and 'localhost:3000' in x.get('url','')][0]
ws=websocket.create_connection(t['webSocketDebuggerUrl'],timeout=120)
got=threading.Event(); frame={}
def reader():
    while True:
        try: msg=json.loads(ws.recv())
        except Exception: return
        if msg.get('method')=='Page.screencastFrame':
            frame.update(msg['params']); got.set(); return
threading.Thread(target=reader,daemon=True).start()
ws.send(json.dumps({'id':1,'method':'Page.startScreencast','params':{'format':'png','maxWidth':1280,'maxHeight':720}}))
if got.wait(60):
    sid=frame.get('sessionId'); data=frame.get('data')
    if data:
        open(sys.argv[1],'wb').write(base64.b64decode(data))
        print('saved',sys.argv[1],len(data)//1024,'KB-b64; sid',sid)
    if sid:
        ws.send(json.dumps({'id':2,'method':'Page.screencastFrameAck','params':{'sessionId':sid}}))
else:
    print('TIMEOUT no frame')
ws.close()
