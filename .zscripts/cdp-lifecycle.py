#!/usr/bin/env python3
import sys, json, urllib.request, websocket
PORT=36133
tabs=json.load(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/list',timeout=10))
t=[x for x in tabs if x.get('type')=='page' and 'localhost:3000' in x.get('url','')][0]
ws=websocket.create_connection(t['webSocketDebuggerUrl'],timeout=60)
cmd=sys.argv[1]
if cmd in ('freeze','active'):
    state='frozen' if cmd=='freeze' else 'active'
    ws.send(json.dumps({'id':1,'method':'Page.setWebLifecycleState','params':{'state':state}}))
    r=json.loads(ws.recv()); print('lifecycle:', state, '->', 'ok' if 'result' in r else r)
elif cmd=='eval':
    ws.send(json.dumps({'id':1,'method':'Runtime.evaluate','params':{'expression':sys.argv[2],'returnByValue':True,'awaitPromise':False}}))
    r=json.loads(ws.recv())
    print(json.dumps(r.get('result',{}).get('result',{}).get('value'))[:400])
ws.close()
