import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as key} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PilotStore,BusinessError} from './store.ts';
import {actualTotal,balance,walletAvailable} from '../../src/pilot/contract.ts';
import type {Order,Action,Command,Role,WalletKind,Fuel,MasterCommand} from '../../src/pilot/contract.ts';

function fixture(t:any){
 const dir=mkdtempSync(join(tmpdir(),'taiba-dev3-test-')),path=join(dir,'erp.sqlite'),db=new PilotStore(path,undefined,'enterprise'),connections:{close:()=>void}[]=[db];
 t.after(()=>{for(const c of connections.reverse())c.close();rmSync(dir,{recursive:true,force:true})});
 return {db,path,connections};
}
const snap=(db:PilotStore)=>db.snapshot('audit').enterprise!;
const master=(db:PilotStore,b:MasterCommand,role:Role='operator',k=key())=>db.master(role,k,b);
const wallet=(db:PilotStore,id:string)=>snap(db).wallets.find(w=>w.id===id)!;
const stock=(db:PilotStore)=>db.snapshot('audit').stock.find(s=>s.fuel==='مازوت')!;
const fails=(fn:()=>unknown,status:number)=>assert.throws(fn,(e:unknown)=>e instanceof BusinessError&&e.status===status);
const cmd=(db:PilotStore,o:Order,action:Action,body:Partial<Command>={},role:Role='operator',k=key())=>db.command(role,k,o.id,{action,expectedVersion:o.version,...body});
function addWallet(db:PilotStore,kind:WalletKind,amount:number,cust=snap(db).customers[0].id,fuel:Fuel='مازوت'){
 const w=master(db,{action:'openWallet',customerId:cust,kind,...(kind==='credit'?{creditLimit:amount}:kind==='quota'?{fuel}:{})},'finance');
 if(kind!=='credit'&&amount>0)master(db,{action:'fundWallet',walletId:w.id,amount,reference:'FUND-'+key(),expectedVersion:1},'finance');
 return w.id;
}
function order(db:PilotStore,liters=1000,walletId?:string,cust=snap(db).customers[0].id,fuel:Fuel='مازوت'){
 return db.create('sales',key(),{customerId:cust,walletId,fuel,liters,client:'FORGED',city:'FORGED'})
}
function accept(db:PilotStore,o:Order){o=cmd(db,o,'submit',{},'sales');o=cmd(db,o,'quote',{},'sales');return cmd(db,o,'accept',{quoteRevision:o.quoteRevision,reference:'AC-'+key()},'sales')}
function assign(db:PilotStore,o:Order,vehicleId=snap(db).vehicles[0].id,driverId=snap(db).drivers[0].id){return cmd(db,o,'dispatch',{reference:'JOB-'+key(),vehicleId,driverId},'dispatch')}
function delivery(db:PilotStore,o:Order,actual=900){o=cmd(db,o,'reserve',{},'dispatch');o=assign(db,o);return cmd(db,o,'deliver',{reference:'DLV-'+key(),actualLiters:actual},'dispatch')}

test('dev.3 directory, immutable order ownership snapshot and optimistic rep reassignment',t=>{
 const {db}=fixture(t);
 const rep=master(db,{action:'createRep',name:'مندوب اختبار'},'sales'),customer=master(db,{action:'createCustomer',name:'عميل اختبار',city:'حمص',repId:rep.id},'sales');
 let o=order(db,1000,undefined,customer.id);assert.equal(o.client,'عميل اختبار');assert.equal(o.city,'حمص');assert.equal(o.repId,rep.id);assert.equal(o.repName,'مندوب اختبار');
 const newRep=master(db,{action:'createRep',name:'مندوب جديد'},'sales');
 master(db,{action:'assignRep',customerId:customer.id,repId:newRep.id,expectedVersion:1},'sales');
 fails(()=>master(db,{action:'assignRep',customerId:customer.id,repId:rep.id,expectedVersion:1},'sales'),409);
 assert.equal(db.snapshot('audit').orders.find(x=>x.id===o.id)?.repId,rep.id);
 const second=order(db,1000,undefined,customer.id);assert.equal(second.repId,newRep.id);
 fails(()=>db.create('sales',key(),{client:'free',city:'free',fuel:'مازوت',liters:1000}),400);
 assert.ok(snap(db).events.some(a=>a.action==='assignRep'));
});

test('master access denied by role and replay is content-bound',t=>{
 const {db}=fixture(t),k=key(),b={action:'createRep',name:'TEST'} as const;
 fails(()=>master(db,b,'audit'),403);fails(()=>master(db,b,'finance'),403);
 fails(()=>master(db,{action:'createDriver',name:'D'},'sales'),403);
 fails(()=>master(db,{action:'openWallet',customerId:snap(db).customers[0].id,kind:'prepaid'},'dispatch'),403);
 const r=master(db,b,'sales',k);assert.deepEqual(master(db,b,'sales',k),r);
 fails(()=>master(db,{...b,name:'OTHER'},'sales',k),409);
 assert.equal(snap(db).representatives.filter(r=>r.name==='TEST').length,1);
});

test('prepaid reserve and partial settlement are atomic; no double cash collection; delivery releases fleet',t=>{
 const {db}=fixture(t);const w=addWallet(db,'prepaid',150000);
 let o=accept(db,order(db,1000,w));o=cmd(db,o,'reserve',{},'dispatch');
 assert.equal(wallet(db,w).reserved,120000);assert.equal(walletAvailable(wallet(db,w)),30000);assert.equal(stock(db).reserved,1000);
 o=assign(db,o);assert.equal(snap(db).jobs[0].state,'active');
 const deliveryKey=key(),before=o;
 o=cmd(db,o,'deliver',{reference:'DELIVER',actualLiters:900},'dispatch',deliveryKey);
 assert.deepEqual(cmd(db,before,'deliver',{reference:'DELIVER',actualLiters:900},'dispatch',deliveryKey),o);
 assert.equal(o.walletCovered,108000);assert.equal(o.paid,0);assert.equal(balance(o),0);assert.equal(actualTotal(o),108000);
 assert.equal(wallet(db,w).balance,42000);assert.equal(wallet(db,w).reserved,0);
 assert.equal(stock(db).reserved,0);assert.equal(stock(db).onHand,64100);
 assert.equal(snap(db).holds[0].status,'settled');assert.equal(snap(db).holds[0].actual,108000);assert.equal(snap(db).jobs[0].state,'delivered');
 fails(()=>cmd(db,o,'payment',{amount:1,method:'cash',reference:'R'},'finance'),400);
 o=cmd(db,o,'close',{},'finance');assert.equal(o.state,'closed');assert.equal(db.snapshot('audit').payments.length,0);
 assert.equal(snap(db).ledger.filter(l=>l.action==='settle').length,1);
});

test('quota is fuel-specific, actual liters deducted and value covered separately',t=>{
 const {db}=fixture(t);const w=addWallet(db,'quota',1500);
 fails(()=>order(db,1000,w,undefined,'بنزين 90'),409);
 let o=accept(db,order(db,1000,w));o=delivery(db,o,800);
 assert.equal(wallet(db,w).balance,700);assert.equal(wallet(db,w).reserved,0);
 assert.equal(o.walletCovered,96000);assert.equal(o.paid,0);assert.equal(balance(o),0);
 assert.equal(snap(db).holds[0].actual,800);
});
test('wallet ownership and duplicate type rules',t=>{
 const {db}=fixture(t),s=snap(db),w=addWallet(db,'prepaid',120000);
 const c=master(db,{action:'createCustomer',name:'عميل آخر',city:'حلب',repId:s.representatives[0].id});
 fails(()=>order(db,1000,w,c.id),409);
 fails(()=>master(db,{action:'openWallet',customerId:s.customers[0].id,kind:'prepaid'},'finance'),409);
 fails(()=>order(db,1000,'NOT-FOUND'),404);
});
test('wallet insufficient reservation rolls back stock and state; cancellation releases both',t=>{
 const {db}=fixture(t);const w=addWallet(db,'prepaid',150000);
 let a=accept(db,order(db,1000,w)),b=accept(db,order(db,1000,w));
 a=cmd(db,a,'reserve',{},'dispatch');
 fails(()=>cmd(db,b,'reserve',{},'dispatch'),409);
 assert.equal(stock(db).reserved,1000);assert.equal(wallet(db,w).reserved,120000);assert.equal(db.snapshot('audit').orders.find(o=>o.id===b.id)?.state,'accepted');
 a=cmd(db,a,'cancel',{reason:'اختبار'},'sales');
 assert.equal(stock(db).reserved,0);assert.equal(wallet(db,w).reserved,0);assert.equal(wallet(db,w).balance,150000);
 assert.equal(snap(db).holds.find(h=>h.orderId===a.id)?.status,'released');
 b=cmd(db,b,'reserve',{},'dispatch');assert.equal(wallet(db,w).reserved,120000);
});
test('credit uses debt plus holds, settles actual, order payment reopens credit and idempotent payment',t=>{
 const {db}=fixture(t);const w=addWallet(db,'credit',150000);
 let a=accept(db,order(db,1000,w)),b=accept(db,order(db,1000,w));
 a=cmd(db,a,'reserve',{},'dispatch');fails(()=>cmd(db,b,'reserve',{},'dispatch'),409);
 assert.equal(wallet(db,w).reserved,120000);assert.equal(walletAvailable(wallet(db,w)),30000);
 a=assign(db,a);a=cmd(db,a,'deliver',{reference:'D',actualLiters:900},'dispatch');
 assert.equal(wallet(db,w).debt,108000);assert.equal(wallet(db,w).reserved,0);assert.equal(walletAvailable(wallet(db,w)),42000);assert.equal(balance(a),108000);assert.equal(a.walletCovered,0);
 fails(()=>cmd(db,b,'reserve',{},'dispatch'),409);
 const k=key(),before=a,body={amount:80000,method:'cash' as const,reference:'P1'};
 a=cmd(db,a,'payment',body,'finance',k);assert.deepEqual(cmd(db,before,'payment',body,'finance',k),a);
 assert.equal(wallet(db,w).debt,28000);assert.equal(walletAvailable(wallet(db,w)),122000);
 b=cmd(db,b,'reserve',{},'dispatch');assert.equal(wallet(db,w).reserved,120000);assert.equal(walletAvailable(wallet(db,w)),2000);
 a=cmd(db,a,'payment',{amount:28000,method:'transfer',reference:'P2'},'finance');
 assert.equal(wallet(db,w).debt,0);assert.equal(walletAvailable(wallet(db,w)),30000);
 a=cmd(db,a,'close',{},'finance');assert.equal(a.state,'closed');
 fails(()=>master(db,{action:'fundWallet',walletId:w,amount:100,reference:'X',expectedVersion:wallet(db,w).version},'finance'),400);
});
test('funding references are unique across wallets and direct collections, stale version/duplicate replay safe',t=>{
 const {db}=fixture(t);const w=addWallet(db,'prepaid',0),k=key(),b={action:'fundWallet',walletId:w,amount:400000,reference:' shared-ref ',expectedVersion:1} as const;
 const a=master(db,b,'finance',k);assert.deepEqual(master(db,b,'finance',k),a);assert.equal(wallet(db,w).balance,400000);
 fails(()=>master(db,{...b,amount:200000},'finance',k),409);
 fails(()=>master(db,{...b,reference:'OTHER'},'finance'),409);
 const q=addWallet(db,'quota',0);fails(()=>master(db,{action:'fundWallet',walletId:q,amount:1000,reference:'SHARED-REF',expectedVersion:1},'finance'),409);
 let o=delivery(db,accept(db,order(db)),900);
 fails(()=>cmd(db,o,'payment',{amount:1,method:'cash',reference:'shared-ref'},'finance'),409);
 o=cmd(db,o,'payment',{amount:1,method:'cash',reference:'CASH-ONLY'},'finance');
 fails(()=>master(db,{action:'fundWallet',walletId:w,amount:100,reference:'cash-only',expectedVersion:wallet(db,w).version},'finance'),409);
});
test('fleet capacity, driver and vehicle mutual exclusion and release',t=>{
 const {db}=fixture(t);const s=snap(db),v=s.vehicles[0].id,d=s.drivers[0].id;
 const small=master(db,{action:'createVehicle',code:'DEMO-SMALL',capacity:500},'dispatch').id;
 const otherV=master(db,{action:'createVehicle',code:'DEMO-NEW',capacity:20000},'dispatch').id;
 const otherD=master(db,{action:'createDriver',name:'سائق اختبار'},'dispatch').id;
 fails(()=>master(db,{action:'createVehicle',code:'demo-small',capacity:500},'dispatch'),409);
 let a=cmd(db,accept(db,order(db)),'reserve',{},'dispatch'),b=cmd(db,accept(db,order(db)),'reserve',{},'dispatch');
 fails(()=>assign(db,a,small,d),409);a=assign(db,a,v,d);
 fails(()=>assign(db,b,v,otherD),409);fails(()=>assign(db,b,otherV,d),409);
 fails(()=>cmd(db,a,'deliver',{actualLiters:1001,reference:'D'},'dispatch'),400);
 assert.equal(snap(db).jobs[0].state,'active');
 a=cmd(db,a,'deliver',{actualLiters:1000,reference:'D'},'dispatch');assert.equal(snap(db).jobs[0].state,'delivered');
 fails(()=>cmd(db,b,'dispatch',{reference:a.dispatchRef!.toLowerCase(),vehicleId:v,driverId:d},'dispatch'),409);
 b=assign(db,b,v,d);assert.equal(b.state,'dispatch');assert.equal(snap(db).jobs.filter(j=>j.state==='active').length,1);
});
test('v1 database is untouched; mode mismatch fails closed, v2 survives reopen; ledger cannot be deleted',t=>{
 const {db,path,connections}=fixture(t);const first=snap(db).customers[0].id;
 assert.throws(()=>new PilotStore(path),/Not a TAIBA pilot database/);
 let newer=new PilotStore(path,undefined,'enterprise');connections.push(newer);assert.equal(snap(newer).customers[0].id,first);
 const raw=new DatabaseSync(path);connections.push(raw);
 const w=addWallet(db,'prepaid',10000);
 for(const sql of ["DELETE FROM wallet_entries","UPDATE wallet_entries SET amount=0","DELETE FROM wallet_funding","DELETE FROM master_events"])assert.throws(()=>raw.exec(sql));
 assert.equal(wallet(newer,w).balance,10000);
 const oldPath=join(path,'..','dev2.sqlite'),old=new PilotStore(oldPath);connections.push(old);
 let oldOrder=old.create('sales',key(),{client:'OLD',city:'OLD',fuel:'مازوت',liters:1000});
 assert.throws(()=>new PilotStore(oldPath,undefined,'enterprise'),/Not a TAIBA pilot database/);
 assert.equal(old.snapshot('audit').orders[0].id,oldOrder.id);assert.equal(old.snapshot('audit').enterprise,undefined);
});
test('two simultaneous wallet reservations cannot consume the same credit capacity',async t=>{
 const {Worker}=await import('node:worker_threads');const {db,path}=fixture(t);const w=addWallet(db,'credit',150000);const orders=[accept(db,order(db,1000,w)),accept(db,order(db,1000,w))];
 const barrier=new SharedArrayBuffer(8),view=new Int32Array(barrier);
 const source=`
 const {parentPort,workerData}=require('node:worker_threads');
 (async()=>{const {PilotStore,BusinessError}=await import(workerData.module);const store=new PilotStore(workerData.path,undefined,'enterprise');const flags=new Int32Array(workerData.barrier);Atomics.add(flags,0,1);parentPort.postMessage('ready');Atomics.wait(flags,1,0);
 try{store.command('dispatch',workerData.key,workerData.order.id,{action:'reserve',expectedVersion:workerData.order.version});parentPort.postMessage({status:200})}catch(e){parentPort.postMessage({status:e instanceof BusinessError?e.status:500})}finally{store.close()}})().catch(()=>parentPort.postMessage({status:500}));`;
 const workers=orders.map(order=>new Worker(source,{eval:true,workerData:{module:new URL('./store.ts',import.meta.url).href,path,barrier,order,key:key()}}));
 try{
 const results=workers.map(w=>new Promise<number>((resolve,reject)=>{w.on('message',m=>{if(m==='ready'){if(Atomics.load(view,0)===2){Atomics.store(view,1,1);Atomics.notify(view,1,2)}}else resolve(m.status)});w.on('error',reject);w.on('exit',code=>{if(code)reject(new Error('worker failed'))})}));
 const statuses=await Promise.race([Promise.all(results),new Promise<never>((_,reject)=>{setTimeout(()=>reject(new Error('timeout')),10000).unref()})]);
 assert.deepEqual(statuses.sort(),[200,409]);assert.equal(wallet(db,w).reserved,120000);assert.equal(stock(db).reserved,1000);assert.equal(snap(db).holds.filter(h=>h.status==='active').length,1);
 }finally{Atomics.store(view,1,1);Atomics.notify(view,1,2);await Promise.all(workers.map(w=>w.terminate()))}
});
