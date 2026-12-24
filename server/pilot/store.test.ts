import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {PilotStore,BusinessError} from './store.ts';
import {actualTotal,balance} from '../../src/pilot/contract.ts';
import type {Action,Order,Role,Command} from '../../src/pilot/contract.ts';

const key=()=>randomUUID();
const draft={client:'عميل اختبار',city:'دمشق',fuel:'مازوت',liters:1000};
const fails=(fn:()=>unknown,status:number)=>assert.throws(fn,(e:unknown)=>e instanceof BusinessError&&e.status===status);
const cmd=(db:PilotStore,o:Order,action:Action,body:Partial<Command>={},role:Role='operator',idempotencyKey=key())=>db.command(role,idempotencyKey,o.id,{action,expectedVersion:o.version,...body});
function quote(db:PilotStore,liters=1000){let o=db.create('sales',key(),{...draft,liters});o=cmd(db,o,'submit',{},'sales');return cmd(db,o,'quote',{},'sales')}
function accepted(db:PilotStore,liters=1000){const o=quote(db,liters);return cmd(db,o,'accept',{quoteRevision:o.quoteRevision,reference:'approval-'+key()},'sales')}
function delivered(db:PilotStore,liters=1000,actual=900){let o=accepted(db,liters);o=cmd(db,o,'reserve',{},'dispatch');o=cmd(db,o,'dispatch',{reference:'JOB-TEST'},'dispatch');return cmd(db,o,'deliver',{actualLiters:actual,reference:'DELIVERY-TEST'},'dispatch')}
function stock(db:PilotStore){return db.snapshot('audit').stock.find(s=>s.fuel==='مازوت')!}
function fixture(t:any,clock?:()=>Date){const dir=mkdtempSync(join(tmpdir(),'taiba-pilot-test-')),path=join(dir,'db.sqlite');const db=new PilotStore(path,clock),connections:{close:()=>void}[]=[db];t.after(()=>{for(const connection of connections.reverse())connection.close();rmSync(dir,{recursive:true,force:true})});return {db,path,connections}}

test('full workflow: quote snapshot, partial delivery, released stock, partial payments and closure',t=>{
 const {db}=fixture(t);let o=delivered(db);
 assert.equal(o.state,'delivered');assert.equal(o.actualLiters,900);assert.equal(actualTotal(o),108000);
 assert.deepEqual(stock(db),{fuel:'مازوت',onHand:64100,reserved:0});
 o=cmd(db,o,'payment',{amount:40000,method:'cash',reference:'PAY-001'},'finance');
 assert.equal(balance(o),68000);fails(()=>cmd(db,o,'close',{},'finance'),409);
 o=cmd(db,o,'payment',{amount:68000,method:'transfer',reference:'PAY-002'},'finance');
 o=cmd(db,o,'close',{},'finance');assert.equal(o.state,'closed');assert.equal(balance(o),0);
 const s=db.snapshot('audit');assert.equal(s.payments.length,2);assert.equal(s.quotes.length,1);
 assert.equal(s.audit.length,10);assert.equal(s.audit[0].version,o.version);assert.equal(s.audit[0].actor,'finance');
});

test('input validation and price manipulation: server issues authoritative price',t=>{
 const {db}=fixture(t);
 for(const bad of [null,[],{...draft,liters:0},{...draft,liters:500.5},{...draft,liters:NaN},{...draft,fuel:'unknown'},{...draft,client:' '},{...draft,city:'a\nb'},{...draft,liters:'1000'}])fails(()=>db.create('sales',key(),bad),400);
 let o=db.create('sales',key(),{...draft,unitPrice:1,state:'closed',paid:100});
 assert.equal(o.unitPrice,null);assert.equal(o.paid,0);assert.equal(o.state,'draft');
 o=cmd(db,o,'submit');o=db.command('sales',key(),o.id,{action:'quote',expectedVersion:o.version,unitPrice:1});assert.equal(o.unitPrice,120);
});
test('role authorization and invalid transitions enforced by store',t=>{
 const {db}=fixture(t);
 fails(()=>db.create('audit',key(),draft),403);fails(()=>db.create('finance',key(),draft),403);
 const o=db.create('sales',key(),draft);
 fails(()=>cmd(db,o,'submit',{},'dispatch'),403);fails(()=>cmd(db,o,'submit',{},'audit'),403);
 fails(()=>cmd(db,o,'quote',{},'sales'),409);fails(()=>cmd(db,o,'deliver',{actualLiters:100},'operator'),409);
 assert.equal(db.snapshot('audit').audit.length,1);
});
test('expired and superseded quote cannot be accepted; history is retained',t=>{
 let at=Date.parse('2026-12-24T10:00:00Z');const {db}=fixture(t,()=>new Date(at));let o=quote(db);
 at+=86400000;
 fails(()=>cmd(db,o,'accept',{quoteRevision:1,reference:'REF'},'sales'),409);
 o=cmd(db,o,'requote',{reason:'انتهت الصلاحية'},'sales');assert.equal(o.unitPrice,null);
 o=cmd(db,o,'quote',{},'sales');assert.equal(o.quoteRevision,2);
 fails(()=>cmd(db,o,'accept',{quoteRevision:1,reference:'REF'},'sales'),409);
 o=cmd(db,o,'accept',{quoteRevision:2,reference:'REF'},'sales');assert.equal(o.state,'accepted');
 assert.equal(db.snapshot('audit').quotes.length,2);
});
test('stale version is rejected; identical request retries return same result',t=>{
 const {db}=fixture(t);const k=key();const o=db.create('sales',k,draft);
 assert.deepEqual(db.create('sales',k,draft),o);
 fails(()=>db.create('sales',k,{...draft,liters:2000}),409);
 const k2=key();const next=cmd(db,o,'submit',{},'sales',k2);
 assert.deepEqual(cmd(db,o,'submit',{},'sales',k2),next);
 fails(()=>cmd(db,o,'submit',{},'sales'),409);
 assert.equal(db.snapshot('audit').orders.length,1);assert.equal(db.snapshot('audit').audit.length,2);
});
test('stock contention across separate DB connections and cancellation releases reservation',t=>{
 const {db,path,connections}=fixture(t);const other=new PilotStore(path);connections.push(other);
 let a=accepted(db,50000),b=accepted(other,30000);
 a=cmd(db,a,'reserve',{},'dispatch');fails(()=>cmd(other,b,'reserve',{},'dispatch'),409);
 assert.equal(stock(other).reserved,50000);
 fails(()=>cmd(db,a,'cancel',{},'sales'),400);
 a=cmd(db,a,'cancel',{reason:'طلب العميل'},'sales');assert.equal(a.state,'cancelled');assert.equal(stock(other).reserved,0);
 b=cmd(other,b,'reserve',{},'dispatch');assert.equal(stock(db).reserved,30000);
});
test('failed delivery rolls back, rejects zero or extra quantity and disallows cancellation after dispatch',t=>{
 const {db}=fixture(t);let o=accepted(db);o=cmd(db,o,'reserve',{},'dispatch');o=cmd(db,o,'dispatch',{reference:'JOB'},'dispatch');
 for(const n of [0,1001,3.4])fails(()=>cmd(db,o,'deliver',{actualLiters:n,reference:'D'},'dispatch'),400);
 fails(()=>cmd(db,o,'cancel',{reason:'X'},'sales'),409);
 assert.equal(stock(db).reserved,1000);assert.equal(stock(db).onHand,65000);
 o=cmd(db,o,'deliver',{actualLiters:1000,reference:'D'},'dispatch');assert.equal(stock(db).onHand,64000);
});
test('payment idempotency, uniqueness, overpayment and duplicate reference',t=>{
 const {db}=fixture(t);let o=delivered(db);const k=key();
 fails(()=>cmd(db,o,'payment',{amount:108001,method:'cash',reference:'A'},'finance'),400);
 const body={amount:1000,method:'cash' as const,reference:'Ref-01'};
 const next=cmd(db,o,'payment',body,'finance',k);assert.deepEqual(cmd(db,o,'payment',body,'finance',k),next);
 assert.equal(db.snapshot('audit').payments.length,1);
 fails(()=>cmd(db,next,'payment',{...body,reference:'ref-01'},'finance'),409);
 fails(()=>cmd(db,next,'payment',{...body,amount:0,reference:'REF-02'},'finance'),400);
 assert.equal(db.snapshot('audit').orders[0].paid,1000);
});
test('persistence survives reopening; audit, quote and payment records cannot be updated/deleted through ordinary SQL',t=>{
 const {db,path,connections}=fixture(t);let o=delivered(db);o=cmd(db,o,'payment',{amount:1000,method:'cash',reference:'P'});const reopened=new PilotStore(path);connections.push(reopened);
 const snap=reopened.snapshot('audit');assert.equal(snap.orders[0].id,o.id);assert.equal(snap.orders[0].paid,1000);assert.equal(snap.payments.length,1);
 const raw=new DatabaseSync(path);connections.push(raw);
 for(const sql of ['UPDATE audit SET actor=\'other\'','DELETE FROM audit','UPDATE quotes SET unitPrice=1','DELETE FROM quotes','UPDATE payments SET amount=1','DELETE FROM payments','DELETE FROM orders'])assert.throws(()=>raw.exec(sql));
});

test('simultaneous reservation writes across worker threads cannot oversell',async t=>{
 const {Worker}=await import('node:worker_threads');
 const {db,path}=fixture(t);const orders=[accepted(db,50000),accepted(db,30000)];
 const barrier=new SharedArrayBuffer(8),view=new Int32Array(barrier);
 const source=`
 const {parentPort,workerData}=require('node:worker_threads');
 (async()=>{
 const {PilotStore,BusinessError}=await import(workerData.module);
 const store=new PilotStore(workerData.path);
 const flag=new Int32Array(workerData.barrier);
 Atomics.add(flag,0,1);parentPort.postMessage('ready');
 Atomics.wait(flag,1,0);
 try{
 const o=workerData.order;
 store.command('dispatch',workerData.key,o.id,{action:'reserve',expectedVersion:o.version});
 parentPort.postMessage({status:200});
 }catch(e){parentPort.postMessage({status:e instanceof BusinessError?e.status:500})}
 finally{store.close()}
 })().catch(()=>parentPort.postMessage({status:500}));
 `;
 const workers=orders.map(order=>new Worker(source,{eval:true,workerData:{module:new URL('./store.ts',import.meta.url).href,path,barrier,order,key:key()}}));
 try{
  const results=workers.map(w=>new Promise<number>((res,rej)=>{w.on('message',m=>{if(m==='ready'){if(Atomics.load(view,0)===2){Atomics.store(view,1,1);Atomics.notify(view,1,2)}}else res(m.status)});w.on('error',rej);w.on('exit',code=>{if(code)rej(new Error('worker failure'))})}));
  const statuses=await Promise.race([Promise.all(results),new Promise<never>((_,reject)=>{const timeout=setTimeout(()=>reject(new Error('concurrency test timed out')),10000);timeout.unref()})]);
  assert.deepEqual(statuses.sort(),[200,409]);const s=stock(db);assert.ok([30000,50000].includes(s.reserved));assert.equal(s.onHand,65000);
 }finally{Atomics.store(view,1,1);Atomics.notify(view,1,2);await Promise.all(workers.map(w=>w.terminate()))}
});
test('refuses to initialize another SQLite database',t=>{
 const dir=mkdtempSync(join(tmpdir(),'taiba-other-test-')),path=join(dir,'existing.sqlite');
 try{const raw=new DatabaseSync(path);raw.exec('CREATE TABLE existing (id INTEGER); INSERT INTO existing VALUES (42)');raw.close();assert.throws(()=>new PilotStore(path),/Not a TAIBA pilot database/);
 const check=new DatabaseSync(path);assert.equal(check.prepare('SELECT id FROM existing').get()?.id,42);assert.equal(check.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='orders'").get()?.n,0);check.close();
 }finally{rmSync(dir,{recursive:true,force:true})}
});
