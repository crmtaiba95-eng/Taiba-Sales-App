import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {fuels,canMaster,actualTotal,walletAvailable} from '../../src/pilot/contract.ts';
import type {Role,Order,Fuel,WalletKind,Wallet,WalletHold,WalletEntry,Customer,Representative,Vehicle,Driver,FleetJob,MasterEvent,EnterpriseSnapshot} from '../../src/pilot/contract.ts';
import {reject,record,stringValue,integer} from './validation.ts';

const MAX=1_000_000_000_000;
const uid=(prefix:string)=>prefix+'-'+randomUUID().toUpperCase();
const schema=`
CREATE TABLE representatives(id TEXT PRIMARY KEY,name TEXT NOT NULL,createdAt TEXT NOT NULL);
CREATE TABLE customers(id TEXT PRIMARY KEY,name TEXT NOT NULL,city TEXT NOT NULL,repId TEXT NOT NULL REFERENCES representatives(id),version INTEGER NOT NULL CHECK(version>0),createdAt TEXT NOT NULL);
CREATE TABLE vehicles(id TEXT PRIMARY KEY,code TEXT NOT NULL UNIQUE,capacity INTEGER NOT NULL CHECK(capacity BETWEEN 500 AND 250000),createdAt TEXT NOT NULL);
CREATE TABLE drivers(id TEXT PRIMARY KEY,name TEXT NOT NULL,createdAt TEXT NOT NULL);
CREATE TABLE wallets(
 id TEXT PRIMARY KEY, customerId TEXT NOT NULL REFERENCES customers(id),kind TEXT NOT NULL CHECK(kind IN ('prepaid','quota','credit')),
 fuel TEXT REFERENCES products(fuel),balance INTEGER NOT NULL CHECK(balance BETWEEN 0 AND 1000000000000),
 reserved INTEGER NOT NULL CHECK(reserved>=0),creditLimit INTEGER NOT NULL CHECK(creditLimit BETWEEN 0 AND 1000000000000),
 debt INTEGER NOT NULL CHECK(debt>=0),version INTEGER NOT NULL CHECK(version>0),createdAt TEXT NOT NULL,
 CHECK((kind='quota' AND fuel IS NOT NULL) OR (kind!='quota' AND fuel IS NULL)),
 CHECK((kind='credit' AND balance=0 AND creditLimit>0 AND debt+reserved<=creditLimit) OR (kind!='credit' AND creditLimit=0 AND debt=0 AND reserved<=balance))
);
CREATE UNIQUE INDEX one_wallet_kind ON wallets(customerId,kind,COALESCE(fuel,''));
ALTER TABLE orders ADD COLUMN customerId TEXT REFERENCES customers(id);
ALTER TABLE orders ADD COLUMN repId TEXT REFERENCES representatives(id);
ALTER TABLE orders ADD COLUMN repName TEXT;
ALTER TABLE orders ADD COLUMN walletId TEXT REFERENCES wallets(id);
ALTER TABLE orders ADD COLUMN walletCovered INTEGER NOT NULL DEFAULT 0 CHECK(walletCovered>=0 AND paid+walletCovered<=COALESCE(unitPrice,0)*actualLiters);
CREATE INDEX orders_customer ON orders(customerId);
CREATE INDEX orders_rep ON orders(repId);
CREATE TABLE wallet_holds(
 orderId TEXT PRIMARY KEY REFERENCES orders(id),walletId TEXT NOT NULL REFERENCES wallets(id),
 amount INTEGER NOT NULL CHECK(amount>0),status TEXT NOT NULL CHECK(status IN('active','released','settled')),
 actual INTEGER CHECK(actual>=0 AND actual<=amount),createdAt TEXT NOT NULL,updatedAt TEXT NOT NULL,
 CHECK((status='active' AND actual IS NULL) OR (status='released' AND actual=0) OR (status='settled' AND actual>0)));
CREATE TABLE wallet_entries(
 id INTEGER PRIMARY KEY AUTOINCREMENT,walletId TEXT NOT NULL REFERENCES wallets(id),orderId TEXT REFERENCES orders(id),
 action TEXT NOT NULL CHECK(action IN ('open','fund','hold','release','settle','credit-payment')),
 amount INTEGER NOT NULL CHECK(amount>=0),balanceAfter INTEGER NOT NULL CHECK(balanceAfter>=0),reservedAfter INTEGER NOT NULL CHECK(reservedAfter>=0),
 debtAfter INTEGER NOT NULL CHECK(debtAfter>=0),actor TEXT NOT NULL,reference TEXT,at TEXT NOT NULL);
CREATE TABLE wallet_funding(reference TEXT PRIMARY KEY,walletId TEXT NOT NULL REFERENCES wallets(id),amount INTEGER NOT NULL CHECK(amount>0),at TEXT NOT NULL);
CREATE TABLE fleet_jobs(orderId TEXT PRIMARY KEY REFERENCES orders(id),vehicleId TEXT NOT NULL REFERENCES vehicles(id),driverId TEXT NOT NULL REFERENCES drivers(id),reference TEXT NOT NULL UNIQUE,state TEXT NOT NULL CHECK(state IN ('active','delivered')),createdAt TEXT NOT NULL,deliveredAt TEXT,
 CHECK((state='active' AND deliveredAt IS NULL) OR (state='delivered' AND deliveredAt IS NOT NULL)));
CREATE UNIQUE INDEX one_active_vehicle ON fleet_jobs(vehicleId) WHERE state='active';
CREATE UNIQUE INDEX one_active_driver ON fleet_jobs(driverId) WHERE state='active';
CREATE TABLE master_events(id INTEGER PRIMARY KEY AUTOINCREMENT,entityType TEXT NOT NULL,entityId TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL,detail TEXT NOT NULL);
CREATE TRIGGER immutable_wallet_entries_update BEFORE UPDATE ON wallet_entries BEGIN SELECT RAISE(ABORT,'immutable entry'); END;
CREATE TRIGGER immutable_wallet_entries_delete BEFORE DELETE ON wallet_entries BEGIN SELECT RAISE(ABORT,'immutable entry'); END;
CREATE TRIGGER immutable_master_events_update BEFORE UPDATE ON master_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER immutable_master_events_delete BEFORE DELETE ON master_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER immutable_funding_update BEFORE UPDATE ON wallet_funding BEGIN SELECT RAISE(ABORT,'immutable funding'); END;
CREATE TRIGGER immutable_funding_delete BEFORE DELETE ON wallet_funding BEGIN SELECT RAISE(ABORT,'immutable funding'); END;
CREATE TRIGGER retain_hold BEFORE DELETE ON wallet_holds BEGIN SELECT RAISE(ABORT,'retain hold'); END;
CREATE TRIGGER retain_job BEFORE DELETE ON fleet_jobs BEGIN SELECT RAISE(ABORT,'retain fleet job'); END;
CREATE TRIGGER immutable_order_link BEFORE UPDATE OF customerId,repId,repName,walletId ON orders
 WHEN NEW.customerId IS NOT OLD.customerId OR NEW.repId IS NOT OLD.repId OR NEW.repName IS NOT OLD.repName OR NEW.walletId IS NOT OLD.walletId
 BEGIN SELECT RAISE(ABORT,'immutable order owner'); END;
`;

export class Enterprise {
 private readonly db:DatabaseSync;
 private readonly actorId?:()=>string;
 constructor(db:DatabaseSync,actorId?:()=>string){this.db=db;this.actorId=actorId}
 initialize(at:string){
  this.db.exec(schema);
  if(this.actorId)this.db.exec("ALTER TABLE master_events ADD COLUMN actorId TEXT NOT NULL DEFAULT 'system:seed'; ALTER TABLE wallet_entries ADD COLUMN actorId TEXT NOT NULL DEFAULT 'system:seed';");
  // Opening examples are generated reference records, not real company data.
  const rep=uid('REP'),customer=uid('CUST'),vehicle=uid('VEH'),driver=uid('DRV');
  this.db.prepare('INSERT INTO representatives VALUES(?,?,?)').run(rep,'مندوب تجريبي 01',at);
  this.db.prepare('INSERT INTO customers VALUES(?,?,?,?,1,?)').run(customer,'عميل تجريبي 01','دمشق',rep,at);
  this.db.prepare('INSERT INTO vehicles VALUES(?,?,?,?)').run(vehicle,'DEMO-TRUCK-01',20000,at);
  this.db.prepare('INSERT INTO drivers VALUES(?,?,?)').run(driver,'سائق تجريبي 01',at);
  this.event('representative',rep,'seed','operator',at,{name:'مندوب تجريبي 01'});
  this.event('customer',customer,'seed','operator',at,{repId:rep});
  this.event('vehicle',vehicle,'seed','operator',at,{capacity:20000});
  this.event('driver',driver,'seed','operator',at,{name:'سائق تجريبي 01'});
 }
 private get<T>(table:'customers'|'representatives'|'vehicles'|'drivers'|'wallets',id:unknown,label:string):T{
  const k=stringValue(id,label),r=this.db.prepare('SELECT * FROM '+table+' WHERE id=?').get(k);
  return r?{...r} as T:reject(label+' غير موجود.',404);
 }
 private list<T>(table:'customers'|'representatives'|'vehicles'|'drivers'|'wallets'|'wallet_holds'|'wallet_entries'|'fleet_jobs'|'master_events',sort:string):T[]{
  // Only hard-coded table and sort strings passed by snapshot().
  return this.db.prepare('SELECT * FROM '+table+' ORDER BY '+sort).all().map(x=>({...x})) as T[];
 }
 private event(entityType:string,entityId:string,action:string,actor:Role,at:string,detail:unknown){
  if(this.actorId)this.db.prepare('INSERT INTO master_events(entityType,entityId,action,actor,at,detail,actorId) VALUES(?,?,?,?,?,?,?)').run(entityType,entityId,action,actor,at,JSON.stringify(detail),this.actorId());
  else this.db.prepare('INSERT INTO master_events(entityType,entityId,action,actor,at,detail) VALUES(?,?,?,?,?,?)').run(entityType,entityId,action,actor,at,JSON.stringify(detail))
 }
 private entry(w:Wallet,actor:Role,action:WalletEntry['action'],amount:number,at:string,orderId:string|null=null,reference:string|null=null){
  if(this.actorId)this.db.prepare('INSERT INTO wallet_entries(walletId,orderId,action,amount,balanceAfter,reservedAfter,debtAfter,actor,reference,at,actorId) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(w.id,orderId,action,amount,w.balance,w.reserved,w.debt,actor,reference,at,this.actorId());
  else this.db.prepare('INSERT INTO wallet_entries(walletId,orderId,action,amount,balanceAfter,reservedAfter,debtAfter,actor,reference,at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(w.id,orderId,action,amount,w.balance,w.reserved,w.debt,actor,reference,at)
 }
 private wallet(id:unknown){return this.get<Wallet>('wallets',id,'المحفظة')}
 private updateWallet(w:Wallet,next:{balance?:number;reserved?:number;debt?:number}){
  const result=this.db.prepare('UPDATE wallets SET balance=?,reserved=?,debt=?,version=version+1 WHERE id=? AND version=?').run(next.balance??w.balance,next.reserved??w.reserved,next.debt??w.debt,w.id,w.version);
  if(result.changes!==1)return reject('تعارض إصدار المحفظة.',409);
  return this.wallet(w.id)
 }
 master(actor:Role,input:unknown,at:string):{id:string}{
  const b=record(input),action=String(b.action??'');
  if(!canMaster(actor,action))return reject('لا صلاحية لهذا الإجراء.',403);
  switch(action){
   case 'createRep':{
    const id=uid('REP'),name=stringValue(b.name,'اسم المندوب');
    this.db.prepare('INSERT INTO representatives VALUES(?,?,?)').run(id,name,at);
    this.event('representative',id,action,actor,at,{name});return {id};
   }
   case 'createCustomer':{
    const id=uid('CUST'),name=stringValue(b.name,'اسم العميل'),city=stringValue(b.city,'المنطقة'),rep=this.get<Representative>('representatives',b.repId,'المندوب');
    this.db.prepare('INSERT INTO customers VALUES(?,?,?,?,1,?)').run(id,name,city,rep.id,at);
    this.event('customer',id,action,actor,at,{name,city,repId:rep.id});return {id};
   }
   case 'assignRep':{
    const c=this.get<Customer>('customers',b.customerId,'العميل'),rep=this.get<Representative>('representatives',b.repId,'المندوب');
    if(integer(b.expectedVersion,'إصدار العميل',1,Number.MAX_SAFE_INTEGER)!==c.version)return reject('حدّث سجل العميل قبل تعديل الإسناد.',409);
    const r=this.db.prepare('UPDATE customers SET repId=?,version=version+1 WHERE id=? AND version=?').run(rep.id,c.id,c.version);
    if(r.changes!==1)return reject('تعارض إصدار العميل.',409);
    this.event('customer',c.id,action,actor,at,{oldRepId:c.repId,repId:rep.id});return {id:c.id};
   }
   case 'createVehicle':{
    const id=uid('VEH'),code=stringValue(b.code,'رمز المركبة').toUpperCase(),capacity=integer(b.capacity,'السعة باللتر',500,250000);
    if(this.db.prepare('SELECT 1 FROM vehicles WHERE code=?').get(code))return reject('رمز المركبة موجود مسبقاً.',409);
    this.db.prepare('INSERT INTO vehicles VALUES(?,?,?,?)').run(id,code,capacity,at);
    this.event('vehicle',id,action,actor,at,{code,capacity});return {id};
   }
   case 'createDriver':{
    const id=uid('DRV'),name=stringValue(b.name,'اسم السائق');
    this.db.prepare('INSERT INTO drivers VALUES(?,?,?)').run(id,name,at);
    this.event('driver',id,action,actor,at,{name});return {id};
   }
   case 'openWallet':{
    const c=this.get<Customer>('customers',b.customerId,'العميل'),kind=b.kind as WalletKind;
    if(!['prepaid','quota','credit'].includes(kind))return reject('نوع المحفظة غير صالح.');
    const fuel=kind==='quota'?b.fuel as Fuel:null;
    if(kind==='quota'&&!fuels.includes(fuel!))return reject('اختر صنف الحصة.');
    const limit=kind==='credit'?integer(b.creditLimit,'حد الائتمان',1,MAX):0;
    if(this.db.prepare("SELECT 1 FROM wallets WHERE customerId=? AND kind=? AND COALESCE(fuel,'')=COALESCE(?,'')").get(c.id,kind,fuel))return reject('توجد محفظة من هذا النوع والصنف لهذا العميل.',409);
    const id=uid('WAL');
    this.db.prepare('INSERT INTO wallets VALUES(?,?,?,?,0,0,?,0,1,?)').run(id,c.id,kind,fuel,limit,at);
    this.entry(this.wallet(id),actor,'open',0,at);
    this.event('wallet',id,action,actor,at,{customerId:c.id,kind,fuel,creditLimit:limit});return {id};
   }
   case 'fundWallet':{
    const w=this.wallet(b.walletId);
    if(w.kind==='credit')return reject('الائتمان يُسدّد من تحصيل الطلبات فقط.');
    if(integer(b.expectedVersion,'إصدار المحفظة',1,Number.MAX_SAFE_INTEGER)!==w.version)return reject('حدّث المحفظة قبل الشحن.',409);
    const amount=integer(b.amount,'كمية الشحن',1,MAX-w.balance),ref=stringValue(b.reference,'مرجع الشحن').toUpperCase();
    if(this.referenceUsed(ref))return reject('مرجع مالي مستخدم مسبقاً.',409);
    this.db.prepare('INSERT INTO wallet_funding VALUES(?,?,?,?)').run(ref,w.id,amount,at);
    const updated=this.updateWallet(w,{balance:w.balance+amount});
    this.entry(updated,actor,'fund',amount,at,null,ref);
    this.event('wallet',w.id,action,actor,at,{amount,reference:ref});return {id:w.id};
   }
  }
  return reject('إجراء غير معروف.');
 }
 referenceUsed(reference:string){return !!(this.db.prepare('SELECT 1 FROM payments WHERE reference=?').get(reference)||this.db.prepare('SELECT 1 FROM wallet_funding WHERE reference=?').get(reference))}
 resolveOrder(b:Record<string,unknown>,fuel:Fuel){
  const c=this.get<Customer>('customers',b.customerId,'العميل'),rep=this.get<Representative>('representatives',c.repId,'المندوب');
  const w=b.walletId?this.wallet(b.walletId):null;
  if(w&&(w.customerId!==c.id||w.kind==='quota'&&w.fuel!==fuel))return reject('المحفظة ليست لهذا العميل أو الصنف.',409);
  return {client:c.name,city:c.city,customerId:c.id,repId:rep.id,repName:rep.name,walletId:w?.id??null};
 }
 private orderWallet(o:Order){const w=this.wallet(o.walletId);if(w.customerId!==o.customerId||w.kind==='quota'&&w.fuel!==o.fuel)return reject('تعارض صاحب المحفظة أو صنفها.',409);return w}
 reserve(o:Order,actor:Role,at:string){
  if(!o.walletId)return null;
  const w=this.orderWallet(o),amount=w.kind==='quota'?o.liters:o.liters*(o.unitPrice??0);
  if(!Number.isSafeInteger(amount)||amount<=0||walletAvailable(w)<amount)return reject('رصيد المحفظة/حد الائتمان المتاح لا يكفي للحجز.',409);
  this.db.prepare('INSERT INTO wallet_holds VALUES(?,?,?,\'active\',NULL,?,?)').run(o.id,w.id,amount,at,at);
  const next=this.updateWallet(w,{reserved:w.reserved+amount});this.entry(next,actor,'hold',amount,at,o.id);return {walletId:w.id,held:amount};
 }
 private activeHold(o:Order,w:Wallet){const h=this.db.prepare("SELECT * FROM wallet_holds WHERE orderId=? AND walletId=? AND status='active'").get(o.id,w.id) as WalletHold|undefined;if(!h||h.amount>w.reserved)return reject('حجز المحفظة غير متطابق.',409);return h}
 release(o:Order,actor:Role,at:string){
  if(!o.walletId)return null;
  const w=this.orderWallet(o),h=this.activeHold(o,w);
  this.db.prepare("UPDATE wallet_holds SET status='released',actual=0,updatedAt=? WHERE orderId=? AND status='active'").run(at,o.id);
  const updated=this.updateWallet(w,{reserved:w.reserved-h.amount});this.entry(updated,actor,'release',h.amount,at,o.id);return {walletId:w.id,released:h.amount}
 }
 settle(o:Order,actor:Role,at:string){
  if(!o.walletId)return null;
  const w=this.orderWallet(o),h=this.activeHold(o,w),actual=w.kind==='quota'?o.actualLiters:actualTotal(o);
  if(!Number.isSafeInteger(actual)||actual<=0||actual>h.amount)return reject('القيمة الفعلية تتجاوز حجز المحفظة.',409);
  const updated=this.updateWallet(w,{reserved:w.reserved-h.amount,...(w.kind==='credit'?{debt:w.debt+actual}:{balance:w.balance-actual})});
  this.db.prepare("UPDATE wallet_holds SET status='settled',actual=?,updatedAt=? WHERE orderId=? AND status='active'").run(actual,at,o.id);
  this.entry(updated,actor,'settle',actual,at,o.id);
  if(w.kind!=='credit')o.walletCovered=actualTotal(o);
  return {walletId:w.id,actual,released:h.amount-actual,covered:o.walletCovered??0}
 }
 creditPayment(o:Order,amount:number,actor:Role,at:string,paymentId:string){
  if(!o.walletId)return;
  const w=this.orderWallet(o);
  if(w.kind!=='credit')return reject('هذا الطلب مُسوّى بالمحفظة ولا يقبل تحصيلاً مباشراً.',409);
  if(w.debt<amount)return reject('رصيد الائتمان لا يطابق المستحق.',409);
  const updated=this.updateWallet(w,{debt:w.debt-amount});this.entry(updated,actor,'credit-payment',amount,at,o.id,paymentId);
 }
 dispatch(o:Order,b:Record<string,unknown>,at:string){
  const v=this.get<Vehicle>('vehicles',b.vehicleId,'المركبة'),d=this.get<Driver>('drivers',b.driverId,'السائق');
  if(v.capacity<o.liters)return reject('سعة المركبة لا تكفي للطلب.',409);
  if(this.db.prepare("SELECT 1 FROM fleet_jobs WHERE state='active' AND (vehicleId=? OR driverId=?)").get(v.id,d.id))return reject('المركبة أو السائق مرتبط بمهمة نشطة.',409);
  if(this.db.prepare('SELECT 1 FROM fleet_jobs WHERE reference=?').get(o.dispatchRef!))return reject('مرجع المهمة موجود مسبقاً.',409);
  this.db.prepare("INSERT INTO fleet_jobs VALUES(?,?,?,?, 'active',?,NULL)").run(o.id,v.id,d.id,o.dispatchRef!,at);
  return {vehicleId:v.id,driverId:d.id}
 }
 finish(o:Order,at:string){
  const changed=this.db.prepare("UPDATE fleet_jobs SET state='delivered',deliveredAt=? WHERE orderId=? AND state='active'").run(at,o.id);
  if(changed.changes!==1)return reject('مهمة التوزيع النشطة غير موجودة.',409);
 }
 snapshot():EnterpriseSnapshot{
  return {customers:this.list<Customer>('customers','createdAt DESC,id'),representatives:this.list<Representative>('representatives','createdAt DESC,id'),vehicles:this.list<Vehicle>('vehicles','createdAt DESC,id'),drivers:this.list<Driver>('drivers','createdAt DESC,id'),wallets:this.list<Wallet>('wallets','createdAt DESC,id'),holds:this.list<WalletHold>('wallet_holds','createdAt DESC,orderId'),ledger:this.list<WalletEntry>('wallet_entries','id DESC'),jobs:this.list<FleetJob>('fleet_jobs','createdAt DESC,orderId'),events:this.list<MasterEvent>('master_events','id DESC')}
 }
}
