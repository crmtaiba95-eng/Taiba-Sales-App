import express from 'express';
import type {Request,Response,NextFunction} from 'express';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {resolve} from 'node:path';
import {roles} from '../../src/pilot/contract.ts';
import type {Role} from '../../src/pilot/contract.ts';
import {BusinessError,PilotStore} from './store.ts';

export type Tokens=Record<Role,string>;
export function makeTokens():Tokens{
 return Object.fromEntries(roles.map(role=>[role,randomBytes(32).toString('hex')])) as Tokens;
}
function sameSecret(a:string,b:string){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
export function pilotApp(store:PilotStore,tokens:Tokens,staticPath?:string){
 const app=express();app.disable('x-powered-by');
 app.use((req,res,next)=>{
  const host=req.get('Host')??'';
  if(!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host))return res.status(403).json({error:'Local pilot only'});
  const origin=req.get('Origin');
  if(origin&&origin!=='http://'+host)return res.status(403).json({error:'Origin rejected'});
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});
  next();
 });
 app.use('/api/v1',(req,res,next)=>{
  const auth=req.get('Authorization')??'';
  const match=/^Bearer ([0-9a-f]{64})$/.exec(auth);
  const role=match&&roles.find(r=>sameSecret(match[1],tokens[r]));
  if(!role)return res.status(401).json({error:'رمز دخول بيئة الاختبار غير صالح.'});
  res.locals.role=role;next();
 });
 app.use('/api/v1',express.json({limit:'16kb',strict:true}));
 app.get('/api/v1/snapshot',(_req,res)=>res.json(store.snapshot(res.locals.role)));
 app.post('/api/v1/orders',(req,res)=>res.status(201).json(store.create(res.locals.role,req.get('Idempotency-Key'),req.body)));
 app.post('/api/v1/orders/:id/commands',(req,res)=>res.json(store.command(res.locals.role,req.get('Idempotency-Key'),req.params.id,req.body)));
 app.post('/api/v1/masters',(req,res)=>res.json(store.master(res.locals.role,req.get('Idempotency-Key'),req.body)));
 app.use('/api',(_req,res)=>res.status(404).json({error:'المسار غير موجود.'}));
 if(staticPath){
  const dir=resolve(staticPath);
  app.get('/',(_req,res)=>res.redirect('/pilot.html'));
  app.get('/pilot.html',(_req,res)=>res.sendFile(resolve(dir,'pilot.html')));
  app.use('/assets',express.static(resolve(dir,'assets'),{index:false,redirect:false,fallthrough:false}));
 }
 app.use((_req,res)=>res.status(404).json({error:'المسار غير موجود.'}));
 app.use((err:unknown,_req:Request,res:Response,_next:NextFunction)=>{
  if(err instanceof BusinessError){res.status(err.status).json({error:err.message});return}
  const code=(err as {status?:number})?.status;
  if(code===400||code===413||code===415||code===404){res.status(code).json({error:'طلب غير صالح.'});return}
  // Do not log raw bodies, credentials or arbitrary SQL errors.
  console.error('Pilot operation failed');res.status(500).json({error:'تعذر إتمام العملية. لم يتم تأكيد الحفظ؛ أعد المحاولة بنفس المعرف.'});
 });
 return app;
}
