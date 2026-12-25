import express from 'express';
import type {Request,Response,NextFunction} from 'express';
import {resolve} from 'node:path';
import type {BranchId,Identity} from '../../src/pilot/secure-contract.ts';
import type {Snapshot} from '../../src/pilot/contract.ts';
import {PilotStore,BusinessError} from '../pilot/store.ts';
import {reject,record} from '../pilot/validation.ts';
import {AuthStore} from './auth.ts';

function branchSnapshot(store:PilotStore,identity:Identity):Snapshot&{identity:Identity}{
 const view=store.snapshot(identity.role);
 // Operational order amounts remain shared within the assigned branch in this pilot;
 // detailed audit and finance registers are narrower than dev.3.
 if(identity.role!=='audit'){view.audit=[];if(view.enterprise)view.enterprise.events=[]}
 if(identity.role!=='finance'&&identity.role!=='audit'){view.payments=[];if(view.enterprise)view.enterprise.ledger=[]}
 return {...view,identity};
}
function body(req:Request){const b=record(req.body);for(const k of ['branchId','companyId','userId','actorId','role','username'])if(Object.hasOwn(b,k))reject('تحدد هوية العملية من الجلسة فقط.',403);return b}
export function secureApp(auth:AuthStore,stores:ReadonlyMap<BranchId,PilotStore>,staticPath?:string){
 const app=express();app.disable('x-powered-by');
 app.use((req,res,next)=>{
  const host=req.get('Host')??'';
  if(!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host))return res.status(403).json({error:'Local pilot only'});
  const origin=req.get('Origin');if(origin&&origin!=='http://'+host)return res.status(403).json({error:'Origin rejected'});
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
  next();
 });
 app.use('/api/v1',express.json({limit:'16kb',strict:true}));
 app.post('/api/v1/auth/login',(req,res)=>{if(!req.is('application/json'))return reject('صيغة الطلب غير صحيحة.',415);res.json(auth.login(req.body))});
 app.use('/api/v1',(req,res,next)=>{
  const token=/^Bearer ([0-9a-f]{64})$/.exec(req.get('Authorization')??'')?.[1];
  const identity=auth.authenticate(token),store=stores.get(identity.branchId);
  if(!store)return reject('الفرع غير متاح.',403);
  if(req.get('X-Branch-Id')&&req.get('X-Branch-Id')!==identity.branchId)return reject('لا صلاحية لهذا الفرع.',403);
  res.locals.identity=identity;res.locals.store=store;res.locals.token=token;next();
 });
 app.post('/api/v1/auth/logout',(_req,res)=>{auth.logout(res.locals.token);res.json({ok:true})});
 app.get('/api/v1/snapshot',(_req,res)=>res.json(branchSnapshot(res.locals.store,res.locals.identity)));
 app.post('/api/v1/orders',(req,res)=>{const i:Identity=res.locals.identity;res.status(201).json((res.locals.store as PilotStore).create(i.role,req.get('Idempotency-Key'),body(req),i.userId))});
 app.post('/api/v1/orders/:id/commands',(req,res)=>{const i:Identity=res.locals.identity;res.json((res.locals.store as PilotStore).command(i.role,req.get('Idempotency-Key'),req.params.id,body(req),i.userId))});
 app.post('/api/v1/masters',(req,res)=>{const i:Identity=res.locals.identity;res.json((res.locals.store as PilotStore).master(i.role,req.get('Idempotency-Key'),body(req),i.userId))});
 app.use('/api',(_req,res)=>res.status(404).json({error:'المسار غير موجود.'}));
 if(staticPath){const dir=resolve(staticPath);app.get('/',(_req,res)=>res.redirect('/secure.html'));app.get('/secure.html',(_req,res)=>res.sendFile(resolve(dir,'pilot.html')));app.use('/assets',express.static(resolve(dir,'assets'),{index:false,redirect:false,fallthrough:false}))}
 app.use((_req,res)=>res.status(404).json({error:'المسار غير موجود.'}));
 app.use((err:unknown,_req:Request,res:Response,_next:NextFunction)=>{
  if(err instanceof BusinessError){res.status(err.status).json({error:err.message});return}
  const code=(err as {status?:number})?.status;if(code===400||code===413||code===415||code===404){res.status(code).json({error:'طلب غير صالح.'});return}
  console.error('Secure pilot operation failed');res.status(500).json({error:'تعذر تأكيد العملية. أعد المحاولة بنفس المعرف.'});
 });
 return app;
}
