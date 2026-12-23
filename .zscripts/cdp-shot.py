#!/usr/bin/env python3
"""CDP 直连截图（绕过 agent-browser 超时）: cdp-shot.py [outfile] [wait_ms]"""
import sys, json, time, urllib.request, websocket
PORT = 36133
def get_target():
    tabs = json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/list', timeout=10))
    for t in tabs:
        if t.get('type')=='page' and 'localhost:3000' in t.get('url',''):
            return t
    raise RuntimeError('tab not found')
t = get_target()
ws = websocket.create_connection(t['webSocketDebuggerUrl'], timeout=180, max_retries=2)
def cmd(id_, method, params=None):
    ws.send(json.dumps({'id':id_,'method':method,'params':params or {}}))
    while True:
        msg = json.loads(ws.recv())
        if msg.get('id') == id_:
            return msg
if len(sys.argv) > 2:
    time.sleep(int(sys.argv[2])/1000)
r = cmd(1, 'Page.captureScreenshot', {'format':'png'})
ws.close()
data = r.get('result',{}).get('data')
if data:
    import base64
    out = sys.argv[1] if len(sys.argv)>1 else 'cdp.png'
    open(out,'wb').write(base64.b64decode(data))
    print('saved', out, len(data)//1024, 'KB-b64')
else:
    print('ERROR:', json.dumps(r)[:300])
