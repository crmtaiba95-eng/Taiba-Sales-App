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
export type Order={id:string,client:string,city:string,fuel:Fuel,liters:number,state:State,version:number,quoteRevision:number,unitPrice:number|null,quoteExpires:string|null,acceptanceRef:string|null,dispatchRef:string|null,deliveryRef:string|null,actualLiters:number,paid:number,createdAt:string,updatedAt:string};
export type Stock={fuel:Fuel,onHand:number,reserved:number};
export type Price={fuel:Fuel,unitPrice:number,version:string};
export type Quote={orderId:string,revision:number,unitPrice:number,priceVersion:string,liters:number,expiresAt:string,issuedAt:string};
export type Payment={id:string,orderId:string,amount:number,method:'cash'|'transfer',reference:string,createdAt:string};
export type AuditEvent={id:number,orderId:string,action:string,actor:Role,fromState:State|null,toState:State,version:number,at:string,detail:string};
export type Snapshot={role:Role,orders:Order[],stock:Stock[],prices:Price[],quotes:Quote[],payments:Payment[],audit:AuditEvent[]};
export type DraftInput={client:string,city:string,fuel:Fuel,liters:number};
export type Command={action:Action,expectedVersion:number,reason?:string,quoteRevision?:number,actualLiters?:number,reference?:string,amount?:number,method?:'cash'|'transfer'};
export const quoteTotal=(o:Order)=>o.unitPrice===null?null:o.unitPrice*o.liters;
export const actualTotal=(o:Order)=>['delivered','closed'].includes(o.state)?(o.unitPrice??0)*o.actualLiters:0;
export const balance=(o:Order)=>actualTotal(o)-o.paid;
