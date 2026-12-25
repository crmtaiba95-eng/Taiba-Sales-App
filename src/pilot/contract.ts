export const fuels = ['مازوت','بنزين 90','بنزين 95'] as const;
export type Fuel = typeof fuels[number];
export const states=['draft','review','quoted','accepted','reserved','dispatch','delivered','closed','cancelled'] as const;
export type State=typeof states[number];
export const stateNames:Record<State,string>={draft:'مسودة',review:'قيد المراجعة',quoted:'عرض صادر',accepted:'عرض مقبول',reserved:'مخزون محجوز',dispatch:'قيد التوزيع',delivered:'تم التسليم',closed:'مغلق',cancelled:'ملغى'};
export const roles=['operator','sales','dispatch','finance','audit'] as const;
export type Role=typeof roles[number];
export const roleNames:Record<Role,string>={operator:'مشغّل الاختبار',sales:'المبيعات',dispatch:'التوزيع والمخزون',finance:'المالية',audit:'المراقب'};
export type Action='submit'|'quote'|'accept'|'requote'|'reserve'|'dispatch'|'deliver'|'payment'|'close'|'cancel';
export const actionNames:Record<Action,string>={submit:'إرسال للمراجعة',quote:'إصدار عرض',accept:'توثيق قبول العرض',requote:'إعادة للمراجعة',reserve:'حجز المخزون',dispatch:'إطلاق التوزيع',deliver:'تأكيد التسليم الفعلي',payment:'تسجيل تحصيل',close:'إقفال الطلب',cancel:'إلغاء الطلب'};
const allowed:Record<Action,{roles:Role[],from:State[]}> = {
 submit:{roles:['sales'],from:['draft']},quote:{roles:['sales'],from:['review']},
 accept:{roles:['sales'],from:['quoted']},requote:{roles:['sales'],from:['quoted']},
 reserve:{roles:['dispatch'],from:['accepted']},dispatch:{roles:['dispatch'],from:['reserved']},
 deliver:{roles:['dispatch'],from:['dispatch']},payment:{roles:['finance'],from:['delivered']},
 close:{roles:['finance'],from:['delivered']},cancel:{roles:['sales'],from:['draft','review','quoted','accepted','reserved']},
};
export function canCreate(role:Role){return role==='operator'||role==='sales'}
export function canAct(role:Role,state:State,action:Action){const rule=allowed[action];return !!rule && rule.from.includes(state) && (role==='operator'||rule.roles.includes(role))}
export function availableActions(role:Role,state:State,remaining:number){return (Object.keys(allowed) as Action[]).filter(a=>canAct(role,state,a)&&(a!=='payment'||remaining>0)&&(a!=='close'||remaining===0))}
export type Order={id:string,client:string,city:string,fuel:Fuel,liters:number,state:State,version:number,quoteRevision:number,unitPrice:number|null,quoteExpires:string|null,acceptanceRef:string|null,dispatchRef:string|null,deliveryRef:string|null,actualLiters:number,paid:number,createdAt:string,updatedAt:string,customerId?:string|null,repId?:string|null,repName?:string|null,walletId?:string|null,walletCovered?:number};
export type Stock={fuel:Fuel,onHand:number,reserved:number};
export type Price={fuel:Fuel,unitPrice:number,version:string};
export type Quote={orderId:string,revision:number,unitPrice:number,priceVersion:string,liters:number,expiresAt:string,issuedAt:string};
export type Payment={id:string,orderId:string,amount:number,method:'cash'|'transfer',reference:string,createdAt:string};
export type AuditEvent={id:number,orderId:string,action:string,actor:Role,actorId?:string,fromState:State|null,toState:State,version:number,at:string,detail:string};
export type Snapshot={role:Role,orders:Order[],stock:Stock[],prices:Price[],quotes:Quote[],payments:Payment[],audit:AuditEvent[],enterprise?:EnterpriseSnapshot};
export type DraftInput={client:string,city:string,fuel:Fuel,liters:number,customerId?:string,walletId?:string};
export type Command={action:Action,expectedVersion:number,reason?:string,quoteRevision?:number,actualLiters?:number,reference?:string,amount?:number,method?:'cash'|'transfer',vehicleId?:string,driverId?:string};
export const quoteTotal=(o:Order)=>o.unitPrice===null?null:o.unitPrice*o.liters;
export const actualTotal=(o:Order)=>['delivered','closed'].includes(o.state)?(o.unitPrice??0)*o.actualLiters:0;
export const balance=(o:Order)=>actualTotal(o)-o.paid-(o.walletCovered??0);

// dev.3: optional, separate data plane. dev.2 snapshots omit these fields.
export type Representative={id:string,name:string,createdAt:string};
export type Customer={id:string,name:string,city:string,repId:string,version:number,createdAt:string};
export type Vehicle={id:string,code:string,capacity:number,createdAt:string};
export type Driver={id:string,name:string,createdAt:string};
export type WalletKind='prepaid'|'quota'|'credit';
export const walletKindNames:Record<WalletKind,string>={prepaid:'مسبق الدفع',quota:'حصة لترات',credit:'ائتمان'};
export type Wallet={id:string,customerId:string,kind:WalletKind,fuel:Fuel|null,balance:number,reserved:number,creditLimit:number,debt:number,version:number,createdAt:string};
export type WalletHold={orderId:string,walletId:string,amount:number,status:'active'|'released'|'settled',actual:number|null,createdAt:string,updatedAt:string};
export type WalletEntry={id:number,walletId:string,orderId:string|null,action:'open'|'fund'|'hold'|'release'|'settle'|'credit-payment',amount:number,balanceAfter:number,reservedAfter:number,debtAfter:number,actor:Role,actorId?:string,reference:string|null,at:string};
export type FleetJob={orderId:string,vehicleId:string,driverId:string,reference:string,state:'active'|'delivered',createdAt:string,deliveredAt:string|null};
export type MasterEvent={id:number,entityType:string,entityId:string,action:string,actor:Role,actorId?:string,at:string,detail:string};
export type EnterpriseSnapshot={customers:Customer[],representatives:Representative[],vehicles:Vehicle[],drivers:Driver[],wallets:Wallet[],holds:WalletHold[],ledger:WalletEntry[],jobs:FleetJob[],events:MasterEvent[]};
export type MasterCommand=
 |{action:'createRep';name:string}
 |{action:'createCustomer';name:string;city:string;repId:string}
 |{action:'assignRep';customerId:string;repId:string;expectedVersion:number}
 |{action:'createVehicle';code:string;capacity:number}
 |{action:'createDriver';name:string}
 |{action:'openWallet';customerId:string;kind:WalletKind;fuel?:Fuel;creditLimit?:number}
 |{action:'fundWallet';walletId:string;amount:number;reference:string;expectedVersion:number};
export const masterActionNames:Record<MasterCommand['action'],string>={createRep:'تعريف مندوب',createCustomer:'تعريف عميل',assignRep:'إسناد مندوب',createVehicle:'تعريف مركبة',createDriver:'تعريف سائق',openWallet:'فتح محفظة',fundWallet:'شحن محفظة'};
export function canMaster(role:Role,action:string){return Object.hasOwn(masterActionNames,action)&&(role==='operator'||(role==='sales'&&['createRep','createCustomer','assignRep'].includes(action))||(role==='dispatch'&&['createVehicle','createDriver'].includes(action))||(role==='finance'&&['openWallet','fundWallet'].includes(action)))}
export function walletAvailable(w:Wallet){return w.kind==='credit'?w.creditLimit-w.debt-w.reserved:w.balance-w.reserved}
export const walletCoverage=(o:Order)=>o.walletCovered??0;
