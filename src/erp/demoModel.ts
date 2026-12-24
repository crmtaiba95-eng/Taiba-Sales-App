export const statuses = ['draft','review','quoted','accepted','dispatch','delivered','cancelled'] as const;
export type Status = typeof statuses[number];
export type Fuel = 'مازوت' | 'بنزين 90' | 'بنزين 95';
export type Order = {
  id: string; client: string; city: string; fuel: Fuel; liters: number; unit: number;
  status: Status; date: string; rep: string; deliveredLiters: number; paid: number;
};
export const statusMeta: Record<Status,{label:string,tone:string}> = {
  draft:{label:'مسودة',tone:'gray'}, review:{label:'قيد المراجعة',tone:'amber'},quoted:{label:'بانتظار الموافقة',tone:'blue'},
  accepted:{label:'معتمد',tone:'green'},dispatch:{label:'قيد التوصيل',tone:'blue'},
  delivered:{label:'تم التسليم',tone:'green'},cancelled:{label:'ملغى',tone:'red'},
};
export const fuelPrices: Record<Fuel,number> = {'مازوت':120,'بنزين 90':135,'بنزين 95':150};
export const demoOrders: Order[] = [
 {id:'SO-2608',client:'عميل صناعي 01',city:'دمشق',fuel:'مازوت',liters:12000,unit:120,status:'review',date:'2026-12-24',rep:'مندوب 01',deliveredLiters:0,paid:0},
 {id:'SO-2607',client:'أسطول تجريبي 02',city:'حمص',fuel:'بنزين 90',liters:4000,unit:135,status:'dispatch',date:'2026-12-24',rep:'مندوب 02',deliveredLiters:0,paid:0},
 {id:'SO-2606',client:'عميل تجاري 03',city:'حلب',fuel:'مازوت',liters:8000,unit:120,status:'quoted',date:'2026-12-23',rep:'مندوب 01',deliveredLiters:0,paid:0},
 {id:'SO-2605',client:'منشأة تجريبية 04',city:'حماة',fuel:'مازوت',liters:6000,unit:120,status:'delivered',date:'2026-12-23',rep:'مندوب 03',deliveredLiters:5900,paid:500000},
 {id:'SO-2604',client:'عميل تجاري 05',city:'اللاذقية',fuel:'بنزين 95',liters:3000,unit:150,status:'accepted',date:'2026-12-22',rep:'مندوب 02',deliveredLiters:0,paid:0},
 {id:'SO-2603',client:'عميل صناعي 06',city:'دمشق',fuel:'مازوت',liters:10000,unit:120,status:'delivered',date:'2026-12-22',rep:'مندوب 01',deliveredLiters:10000,paid:900000},
 {id:'SO-2602',client:'عميل تجريبي 07',city:'حلب',fuel:'بنزين 90',liters:5000,unit:135,status:'delivered',date:'2026-12-21',rep:'مندوب 03',deliveredLiters:5000,paid:675000},
 {id:'SO-2601',client:'عميل تجريبي 08',city:'درعا',fuel:'مازوت',liters:2000,unit:120,status:'cancelled',date:'2026-12-20',rep:'مندوب 02',deliveredLiters:0,paid:0}
];
export const allowedTransitions: Record<Status,Status[]> = {
  draft:['review','cancelled'],review:['quoted','cancelled'],quoted:['accepted','review','cancelled'],accepted:['dispatch','cancelled'],dispatch:['delivered'],delivered:[],cancelled:[]
};
export function lineTotal(o:Order) {return o.liters*o.unit}
export function realized(o:Order){return o.status==='delivered'?o.deliveredLiters*o.unit:0}
export function summary(orders:Order[]){
  const delivered=orders.filter(o=>o.status==='delivered');
  const revenue=delivered.reduce((s,o)=>s+realized(o),0), payments=delivered.reduce((s,o)=>s+o.paid,0);
  return {revenue, payments, receivable:revenue-payments, deliveredLiters:delivered.reduce((s,o)=>s+o.deliveredLiters,0),
    active:orders.filter(o=>!['delivered','cancelled'].includes(o.status)).length, pending:orders.filter(o=>o.status==='review'||o.status==='quoted').length};
}
export function moveOrder(order:Order,next:Status,deliveredLiters?:number):Order{
  if(!allowedTransitions[order.status].includes(next))throw new Error('انتقال غير مسموح في نموذج الطلب');
  if(next==='delivered'){
    if(!Number.isSafeInteger(deliveredLiters)||deliveredLiters!<=0||deliveredLiters!>order.liters)throw new Error('الكمية المسلّمة يجب أن تكون بين 1 والكمية المطلوبة.');
    return {...order,status:next,deliveredLiters:deliveredLiters!}
  }
  return {...order,status:next}
}
export function createDraft(input:{client:string,city:string,fuel:Fuel,liters:number},orderId:string):Order{
  if(!input.client.trim()||!input.city.trim()||!Object.hasOwn(fuelPrices,input.fuel)||!Number.isSafeInteger(input.liters)||input.liters<500||input.liters>250000)throw new Error('يرجى إدخال اسم عميل ومدينة وكمية جملة بين 500 و250,000 لتر.');
  return {id:orderId,client:input.client.trim(),city:input.city.trim(),fuel:input.fuel,liters:input.liters,unit:fuelPrices[input.fuel],status:'draft',date:'2026-12-24',rep:'غير مسند',deliveredLiters:0,paid:0}
}
export function csvCell(value:string|number):string{
  const raw=String(value);const protectedValue=/^[\s]*[=+\-@\t\r]/.test(raw)?"'"+raw:raw;
  return '"'+protectedValue.replaceAll('"','""')+'"';
}
