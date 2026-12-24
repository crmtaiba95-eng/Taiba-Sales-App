import {createHash} from 'node:crypto';
export class BusinessError extends Error {
 readonly status:number;
 constructor(status:number,message:string){super(message);this.status=status;this.name='BusinessError'}
}
export const reject=(message:string,status=400):never=>{throw new BusinessError(status,message)};
export const record=(input:unknown):Record<string,unknown>=>{
 if(!input||typeof input!=='object'||Array.isArray(input))return reject('بيانات الطلب غير صحيحة.');
 return input as Record<string,unknown>;
};
export const stringValue=(v:unknown,label:string,max=120):string=>{
 if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\u0000-\u001f\u007f]/u.test(v))return reject('حقل غير صالح: '+label);
 return v.trim().normalize('NFC');
};
export const integer=(v:unknown,label:string,min:number,max:number):number=>{
 if(typeof v!=='number'||!Number.isSafeInteger(v)||v<min||v>max)return reject('قيمة غير صالحة: '+label);
 return v;
};
export const keyValue=(v:unknown):string=>{
 if(typeof v!=='string'||!/^[a-zA-Z0-9_-]{16,100}$/.test(v))return reject('معرف العملية غير صحيح.');
 return v;
};
const canonical=(v:unknown):string=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{' + Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical((v as Record<string,unknown>)[k])).join(',')+'}':JSON.stringify(v)??'null';
export const fingerprint=(v:unknown)=>createHash('sha256').update(canonical(v)).digest('hex');
