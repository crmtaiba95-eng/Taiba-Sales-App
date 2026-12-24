import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {PilotStore} from './store.ts';
import {makeTokens,pilotApp} from './http.ts';

test('HTTP API enforces local address, role tokens, input checks, idempotency and no legacy exposure',async t=>{
 const db=new PilotStore(':memory:'),tokens=makeTokens(),server=pilotApp(db,tokens).listen(0,'127.0.0.1');
 await once(server,'listening');t.after(async()=>{await new Promise<void>(r=>server.close(()=>r()));db.close()});
 const address=server.address();assert.ok(address&&typeof address==='object');const base='http://127.0.0.1:'+address.port;
 const snap=base+'/api/v1/snapshot',orders=base+'/api/v1/orders';
 const headers=(token:string,k=randomUUID())=>({Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':k});
 const body=JSON.stringify({client:'TEST',city:'TEST',fuel:'مازوت',liters:1000});
 assert.equal((await fetch(snap)).status,401);
 assert.equal((await fetch(snap,{headers:{Authorization:'Bearer '+'a'.repeat(64)}})).status,401);
 assert.equal((await fetch(snap,{headers:{...headers(tokens.sales),Origin:'https://untrusted.example'}})).status,403);
 // Node fetch can set the Host header; ensure DNS-rebinding host names fail.
 const http=await import('node:http');
 const hostStatus=await new Promise<number|undefined>((resolve,reject)=>{const req=http.get(snap,{headers:{Host:'untrusted.example',Authorization:'Bearer '+tokens.sales}},r=>{r.resume();resolve(r.statusCode)});req.on('error',reject)});
 assert.equal(hostStatus,403);
 assert.equal((await fetch(orders,{method:'POST',headers:headers(tokens.audit),body})).status,403);
 assert.equal((await fetch(orders,{method:'POST',headers:headers(tokens.sales),body:'{'})).status,400);
 const k=randomUUID(),first=await fetch(orders,{method:'POST',headers:headers(tokens.sales,k),body});assert.equal(first.status,201);const order=await first.json();
 const retry=await fetch(orders,{method:'POST',headers:headers(tokens.sales,k),body});assert.deepEqual(await retry.json(),order);
 const result=await fetch(snap,{headers:headers(tokens.audit)});assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'no-store');
 const snapshot=await result.json();assert.equal(snapshot.role,'audit');assert.equal(snapshot.orders.length,1);assert.equal(snapshot.audit.length,1);
 assert.equal((await fetch(base+'/legacy.html')).status,404);
 assert.equal((await fetch(base+'/api/v1/unknown',{headers:headers(tokens.audit)})).status,404);
});

test('enterprise HTTP master endpoints use server permissions, versioned snapshots and request replay',async t=>{
 const db=new PilotStore(':memory:',undefined,'enterprise'),tokens=makeTokens(),server=pilotApp(db,tokens).listen(0,'127.0.0.1');
 await once(server,'listening');t.after(async()=>{await new Promise<void>(r=>server.close(()=>r()));db.close()});
 const address=server.address();assert.ok(address&&typeof address==='object');const base='http://127.0.0.1:'+address.port+'/api/v1/';
 const headers=(token:string,k=randomUUID())=>({Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':k});
 const input=JSON.stringify({action:'createRep',name:'HTTP-TEST'});
 assert.equal((await fetch(base+'masters',{method:'POST',headers:headers(tokens.audit),body:input})).status,403);
 assert.equal((await fetch(base+'masters',{method:'POST',headers:headers(tokens.dispatch),body:input})).status,403);
 const k=randomUUID(),first=await fetch(base+'masters',{method:'POST',headers:headers(tokens.sales,k),body:input});assert.equal(first.status,200);const r=await first.json();
 assert.deepEqual(await (await fetch(base+'masters',{method:'POST',headers:headers(tokens.sales,k),body:input})).json(),r);
 const s=await (await fetch(base+'snapshot',{headers:headers(tokens.audit)})).json();
 assert.equal(s.enterprise.representatives.filter((rep:any)=>rep.id===r.id).length,1);assert.equal(s.role,'audit');
 const invalid=await fetch(base+'orders',{method:'POST',headers:headers(tokens.sales),body:JSON.stringify({customerId:'UNKNOWN',fuel:'مازوت',liters:1000})});assert.equal(invalid.status,404);
});
