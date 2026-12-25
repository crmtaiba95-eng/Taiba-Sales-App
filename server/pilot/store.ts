import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {fuels,canAct,canCreate,actualTotal,balance,canMaster} from '../../src/pilot/contract.ts';
import type {Order,Role,Stock,Price,Quote,Payment,AuditEvent,Snapshot,Action,State,Fuel} from '../../src/pilot/contract.ts';

export {BusinessError} from './validation.ts';
import {reject,record,stringValue,integer,keyValue,fingerprint} from './validation.ts';
import {Enterprise} from './enterprise.ts';
const actions:Action[]=['submit','quote','accept','requote','reserve','dispatch','deliver','payment','close','cancel'];
const statesSql="'draft','review','quoted','accepted','reserved','dispatch','delivered','closed','cancelled'";
const schema=`
CREATE TABLE IF NOT EXISTS products (
 fuel TEXT PRIMARY KEY, unitPrice INTEGER NOT NULL CHECK(unitPrice>0 AND unitPrice<=10000000),
 version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS stock (
 fuel TEXT PRIMARY KEY REFERENCES products(fuel), onHand INTEGER NOT NULL CHECK(onHand>=0),
 reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved>=0 AND reserved<=onHand));
CREATE TABLE IF NOT EXISTS orders (
 id TEXT PRIMARY KEY, client TEXT NOT NULL, city TEXT NOT NULL, fuel TEXT NOT NULL REFERENCES products(fuel),
 liters INTEGER NOT NULL CHECK(liters BETWEEN 500 AND 250000), state TEXT NOT NULL CHECK(state IN (${statesSql})),
 version INTEGER NOT NULL CHECK(version>0), quoteRevision INTEGER NOT NULL DEFAULT 0,
 unitPrice INTEGER, quoteExpires TEXT, acceptanceRef TEXT, dispatchRef TEXT, deliveryRef TEXT,
 actualLiters INTEGER NOT NULL DEFAULT 0 CHECK(actualLiters>=0 AND actualLiters<=liters),
 paid INTEGER NOT NULL DEFAULT 0 CHECK(paid>=0 AND paid<=COALESCE(unitPrice,0)*actualLiters),
 createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotes (
 orderId TEXT NOT NULL REFERENCES orders(id), revision INTEGER NOT NULL, unitPrice INTEGER NOT NULL CHECK(unitPrice>0),
 priceVersion TEXT NOT NULL, liters INTEGER NOT NULL CHECK(liters>0), expiresAt TEXT NOT NULL, issuedAt TEXT NOT NULL,
 PRIMARY KEY(orderId,revision));
CREATE TABLE IF NOT EXISTS payments (
 id TEXT PRIMARY KEY, orderId TEXT NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL CHECK(amount>0),
 method TEXT NOT NULL CHECK(method IN ('cash','transfer')), reference TEXT NOT NULL UNIQUE, createdAt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, orderId TEXT NOT NULL REFERENCES orders(id), action TEXT NOT NULL,
 actor TEXT NOT NULL, fromState TEXT, toState TEXT NOT NULL, version INTEGER NOT NULL, at TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests (
 actor TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(actor,key));
CREATE INDEX IF NOT EXISTS orders_created ON orders(createdAt);
CREATE INDEX IF NOT EXISTS audit_order ON audit(orderId,id);
CREATE INDEX IF NOT EXISTS payments_order ON payments(orderId);
CREATE TRIGGER IF NOT EXISTS protect_quotes_update BEFORE UPDATE ON quotes BEGIN SELECT RAISE(ABORT,'immutable quote'); END;
CREATE TRIGGER IF NOT EXISTS protect_quotes_delete BEFORE DELETE ON quotes BEGIN SELECT RAISE(ABORT,'immutable quote'); END;
CREATE TRIGGER IF NOT EXISTS protect_payments_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'immutable payment'); END;
CREATE TRIGGER IF NOT EXISTS protect_payments_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'immutable payment'); END;
CREATE TRIGGER IF NOT EXISTS protect_audit_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER IF NOT EXISTS protect_audit_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'immutable audit'); END;
CREATE TRIGGER IF NOT EXISTS protect_orders_delete BEFORE DELETE ON orders BEGIN SELECT RAISE(ABORT,'retain order'); END;
`;

export class PilotStore {
 private db:DatabaseSync;
 private readonly clock:()=>Date;
 private readonly enterprise:Enterprise|null;
 private readonly secure:boolean;
 private actorId:string|null=null;
 constructor(path:string,clock:()=>Date=()=>new Date(),mode:'pilot'|'enterprise'|'secure'='pilot',branchId?:string){
  this.clock=clock;
  this.db=new DatabaseSync(path);
  this.secure=mode==='secure';
  if(this.secure&&!branchId){this.db.close();throw new Error('Secure pilot requires branch identity')}
  this.enterprise=mode==='pilot'?null:new Enterprise(this.db,this.secure?()=>this.actorId??'system:seed':undefined);
  const expected=mode==='secure'?3:mode==='enterprise'?2:1;
  try{
   this.db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
   this.tx(()=>{
    const v=Number((this.db.prepare('PRAGMA user_version').get() as {user_version:number}).user_version);
    const appId=Number((this.db.prepare('PRAGMA application_id').get() as {application_id:number}).application_id);
    if((v!==0&&v!==expected)||(v===expected&&appId!==1413564752)||(v===0&&(appId!==0||this.db.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get())))throw new Error('Not a TAIBA pilot database; refusing to initialize or modify it');
    if(v===0){
     this.db.exec(schema);
     if(this.secure){this.db.exec("ALTER TABLE audit ADD COLUMN actorId TEXT NOT NULL DEFAULT 'system:seed'; CREATE TABLE workspace_identity(branchId TEXT PRIMARY KEY);");this.db.prepare('INSERT INTO workspace_identity VALUES(?)').run(branchId!);}
     const prices=[120,135,150], quantities=[65000,35000,35000];
     for(let i=0;i<fuels.length;i++){
      this.db.prepare('INSERT INTO products VALUES (?,?,?)').run(fuels[i],prices[i],'PILOT-PRICE-1');
      this.db.prepare('INSERT INTO stock VALUES (?,?,0)').run(fuels[i],quantities[i]);
     }
     if(this.enterprise)this.enterprise.initialize(this.clock().toISOString());
     this.db.exec('PRAGMA application_id=1413564752; PRAGMA user_version='+expected);
    }
    if(this.secure&&this.db.prepare('SELECT branchId FROM workspace_identity').get()?.branchId!==branchId)throw new Error('Branch identity mismatch');
   });
   this.db.exec('PRAGMA journal_mode=WAL;');
  }catch(e){this.db.close();throw e}
 }
 close(){this.db.close()}
 private tx<T>(work:()=>T):T {
  this.db.exec('BEGIN IMMEDIATE');
  try{const result=work();this.db.exec('COMMIT');return result}catch(e){this.db.exec('ROLLBACK');throw e}
 }
 private get(id:string):Order {
  const row=this.db.prepare('SELECT * FROM orders WHERE id=?').get(id) as Order|undefined;
  return row?{...row}:reject('الطلب غير موجود.',404);
 }
 private runOnce<T>(actor:Role,key:unknown,body:unknown,work:()=>T,actorId?:string):T{
  if(this.secure&&(!actorId||actor==='operator'))return reject('يتطلب الإجراء حساباً فردياً مخولاً.',403);
  const scope=this.secure?'user:'+actorId+':'+actor:actor,k=keyValue(key),hash=fingerprint(body);
  const previous=this.actorId;this.actorId=actorId??null;
  try{return this.tx(()=>{
   const old=this.db.prepare('SELECT fingerprint,result FROM requests WHERE actor=? AND key=?').get(scope,k) as {fingerprint:string,result:string}|undefined;
   if(old){if(old.fingerprint!==hash)return reject('استُخدم معرف العملية لمحتوى مختلف.',409);return JSON.parse(old.result)}
   const result=work();
   this.db.prepare('INSERT INTO requests VALUES (?,?,?,?)').run(scope,k,hash,JSON.stringify(result));
   return result;
  })}finally{this.actorId=previous}
 }
 private event(actor:Role,action:string,prev:State|null,o:Order,at:string,detail:unknown){
  if(this.secure)this.db.prepare('INSERT INTO audit(orderId,action,actor,fromState,toState,version,at,detail,actorId) VALUES(?,?,?,?,?,?,?,?,?)').run(o.id,action,actor,prev,o.state,o.version,at,JSON.stringify(detail),this.actorId!);
  else this.db.prepare('INSERT INTO audit(orderId,action,actor,fromState,toState,version,at,detail) VALUES(?,?,?,?,?,?,?,?)').run(o.id,action,actor,prev,o.state,o.version,at,JSON.stringify(detail));
 }
 create(actor:Role,key:unknown,input:unknown,actorId?:string):Order{
  if(!canCreate(actor))return reject('لا صلاحية لإنشاء الطلب.',403);
  const b=record(input);
  const fuel=b.fuel as Fuel;
  if(!fuels.includes(fuel))return reject('صنف غير صالح.');
  const liters=integer(b.liters,'الكمية المطلوبة',500,250000);
  return this.runOnce(actor,key,{kind:'create',input:b},()=>{
   const now=this.clock().toISOString(),id='SO-'+randomUUID().toUpperCase();
   if(this.enterprise){
    const c=this.enterprise.resolveOrder(b,fuel);
    this.db.prepare("INSERT INTO orders(id,client,city,fuel,liters,state,version,createdAt,updatedAt,customerId,repId,repName,walletId) VALUES(?,?,?,?,?,'draft',1,?,?,?,?,?,?)").run(id,c.client,c.city,fuel,liters,now,now,c.customerId,c.repId,c.repName,c.walletId);
   }else{
    const client=stringValue(b.client,'العميل'),city=stringValue(b.city,'المنطقة');
    this.db.prepare("INSERT INTO orders(id,client,city,fuel,liters,state,version,createdAt,updatedAt) VALUES(?,?,?,?,?,'draft',1,?,?)").run(id,client,city,fuel,liters,now,now);
   }
   const order=this.get(id);this.event(actor,'create',null,order,now,{fuel,liters,...(this.enterprise?{customerId:order.customerId,repId:order.repId,walletId:order.walletId}:{})});return order;
  },actorId);
 }
 command(actor:Role,key:unknown,id:string,input:unknown,actorId?:string):Order{
  const b=record(input),action=b.action as Action;
  if(!actions.includes(action))return reject('أمر غير معروف.');
  const expectedVersion=integer(b.expectedVersion,'إصدار الطلب',1,Number.MAX_SAFE_INTEGER);
  // Deny non-authorized actors before replaying any stored response.
  if(actor==='audit'||(actor!=='operator'&&!['draft','review','quoted','accepted','reserved','dispatch','delivered','closed','cancelled'].some(s=>canAct(actor,s as State,action))))return reject('لا صلاحية لهذا الإجراء.',403);
  return this.runOnce(actor,key,{kind:'command',id,input:b},()=>{
   const original=this.get(id);
   if(original.version!==expectedVersion)return reject('تم تحديث الطلب. حدّث الشاشة ثم راجع البيانات.',409);
   if(!canAct(actor,original.state,action))return reject('هذا الإجراء غير مسموح في حالة الطلب الحالية.',409);
   if(original.version>=Number.MAX_SAFE_INTEGER-1)return reject('تجاوز إصدار الطلب الحد المسموح.',409);
   const o={...original,version:original.version+1,updatedAt:this.clock().toISOString()};
   const now=o.updatedAt;
   let detail:Record<string,unknown>={};
   switch(action){
    case 'submit':o.state='review';break;
    case 'quote':{
     const price=this.db.prepare('SELECT * FROM products WHERE fuel=?').get(o.fuel) as Price;
     o.quoteRevision+=1;o.unitPrice=price.unitPrice;o.quoteExpires=new Date(Date.parse(now)+86400000).toISOString();o.acceptanceRef=null;o.state='quoted';
     this.db.prepare('INSERT INTO quotes VALUES(?,?,?,?,?,?,?)').run(id,o.quoteRevision,o.unitPrice,price.version,o.liters,o.quoteExpires,now);
     detail={revision:o.quoteRevision,priceVersion:price.version,unitPrice:o.unitPrice,expiresAt:o.quoteExpires};break;
    }
    case 'accept':{
     const revision=integer(b.quoteRevision,'نسخة العرض',1,Number.MAX_SAFE_INTEGER);
     if(revision!==o.quoteRevision||!o.quoteExpires||Date.parse(o.quoteExpires)<=Date.parse(now))return reject('العرض غير صالح أو منتهي؛ أصدر عرضًا جديدًا.',409);
     o.acceptanceRef=stringValue(b.reference,'مرجع موافقة العميل');o.state='accepted';
     detail={revision,reference:o.acceptanceRef};break;
    }
    case 'requote':{
     detail={reason:stringValue(b.reason,'سبب إعادة المراجعة',240),oldRevision:o.quoteRevision};
     o.state='review';o.unitPrice=null;o.quoteExpires=null;o.acceptanceRef=null;break;
    }
    case 'reserve':{
     const r=this.db.prepare('UPDATE stock SET reserved=reserved+? WHERE fuel=? AND onHand-reserved>=?').run(o.liters,o.fuel,o.liters);
     if(r.changes!==1)return reject('المخزون المتاح لا يكفي للحجز.',409);
     const wallet=this.enterprise?.reserve(o,actor,now);
     o.state='reserved';detail={liters:o.liters,...(wallet?{wallet}: {})};break;
    }
    case 'dispatch':{
     o.dispatchRef=stringValue(b.reference,'مرجع مهمة التوزيع');if(this.enterprise)o.dispatchRef=o.dispatchRef.toUpperCase();o.state='dispatch';
     const fleet=this.enterprise?.dispatch(o,b,now);detail={reference:o.dispatchRef,...fleet};break;
    }
    case 'deliver':{
     const actual=integer(b.actualLiters,'الكمية الفعلية',1,o.liters);
     o.deliveryRef=stringValue(b.reference,'مرجع إثبات التسليم');
     const r=this.db.prepare('UPDATE stock SET onHand=onHand-?,reserved=reserved-? WHERE fuel=? AND reserved>=? AND onHand>=?').run(actual,o.liters,o.fuel,o.liters,actual);
     if(r.changes!==1)return reject('تعذر تسوية المخزون. راجع السجل.',409);
     o.actualLiters=actual;o.state='delivered';
     const wallet=this.enterprise?.settle(o,actor,now);this.enterprise?.finish(o,now);
     detail={actualLiters:actual,releasedLiters:o.liters-actual,value:actualTotal(o),reference:o.deliveryRef,...(wallet?{wallet}: {})};break;
    }
    case 'payment':{
     const amount=integer(b.amount,'مبلغ التحصيل',1,Math.max(0,balance(o)));
     if(b.method!=='cash'&&b.method!=='transfer')return reject('طريقة التحصيل غير صالحة.');
     const reference=stringValue(b.reference,'مرجع التحصيل').toUpperCase();
     if(this.enterprise?this.enterprise.referenceUsed(reference):this.db.prepare('SELECT 1 FROM payments WHERE reference=?').get(reference))return reject('مرجع التحصيل مُسجّل مسبقًا.',409);
     const paymentId='RC-'+randomUUID().toUpperCase();
     this.db.prepare('INSERT INTO payments VALUES(?,?,?,?,?,?)').run(paymentId,id,amount,b.method,reference,now);
     this.enterprise?.creditPayment(o,amount,actor,now,paymentId);
     o.paid+=amount;detail={paymentId,amount,method:b.method,reference};break;
    }
    case 'close':if(balance(o)!==0)return reject('لا يمكن الإقفال قبل تحصيل الرصيد بالكامل.',409);else{o.state='closed';break}
    case 'cancel':{
     detail={reason:stringValue(b.reason,'سبب الإلغاء',240)};
     if(o.state==='reserved'){
      const r=this.db.prepare('UPDATE stock SET reserved=reserved-? WHERE fuel=? AND reserved>=?').run(o.liters,o.fuel,o.liters);
      if(r.changes!==1)return reject('تعذر تحرير الحجز.',409);
      detail.releasedLiters=o.liters;const wallet=this.enterprise?.release(o,actor,now);if(wallet)detail.wallet=wallet;
     }
     o.state='cancelled';break;
    }
   }
   const args=[o.state,o.version,o.quoteRevision,o.unitPrice,o.quoteExpires,o.acceptanceRef,o.dispatchRef,o.deliveryRef,o.actualLiters,o.paid,o.updatedAt];
   const changed=this.enterprise?this.db.prepare('UPDATE orders SET state=?,version=?,quoteRevision=?,unitPrice=?,quoteExpires=?,acceptanceRef=?,dispatchRef=?,deliveryRef=?,actualLiters=?,paid=?,updatedAt=?,walletCovered=? WHERE id=? AND version=?').run(...args,o.walletCovered??0,id,expectedVersion):this.db.prepare('UPDATE orders SET state=?,version=?,quoteRevision=?,unitPrice=?,quoteExpires=?,acceptanceRef=?,dispatchRef=?,deliveryRef=?,actualLiters=?,paid=?,updatedAt=? WHERE id=? AND version=?').run(...args,id,expectedVersion);
   if(changed.changes!==1)return reject('تعارض إصدار الطلب.',409);
   this.event(actor,action,original.state,o,now,detail);return o;
  },actorId);
 }
 master(actor:Role,key:unknown,input:unknown,actorId?:string):{id:string}{
  const b=record(input);
  if(!this.enterprise)return reject('هذه الوحدة غير متاحة في الإصدار السابق.',404);
  if(!canMaster(actor,String(b.action??'')))return reject('لا صلاحية لهذا الإجراء.',403);
  return this.runOnce(actor,key,{kind:'master',input:b},()=>this.enterprise!.master(actor,b,this.clock().toISOString()),actorId);
 }
 snapshot(role:Role):Snapshot{
  // Consistent single-branch pilot snapshot; never use for multi-tenant production.
  this.db.exec('BEGIN');
  try{
   const data:Snapshot={role,
    orders:this.db.prepare('SELECT * FROM orders ORDER BY createdAt DESC,id').all().map(row=>({...row})) as Order[],
    stock:this.db.prepare('SELECT * FROM stock ORDER BY fuel').all().map(row=>({...row})) as Stock[],
    prices:this.db.prepare('SELECT * FROM products ORDER BY fuel').all().map(row=>({...row})) as Price[],
    quotes:this.db.prepare('SELECT * FROM quotes ORDER BY orderId,revision DESC').all().map(row=>({...row})) as Quote[],
    payments:this.db.prepare('SELECT * FROM payments ORDER BY createdAt DESC,id').all().map(row=>({...row})) as Payment[],
    audit:this.db.prepare('SELECT * FROM audit ORDER BY id DESC').all().map(row=>({...row})) as AuditEvent[],
   };
   if(this.enterprise)data.enterprise=this.enterprise.snapshot();
   this.db.exec('COMMIT');return data;
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
}
