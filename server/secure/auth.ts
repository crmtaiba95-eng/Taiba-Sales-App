import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
import {isAccountRole,isBranch,branchName} from '../../src/pilot/secure-contract.ts';
import type {AccountRole,BranchId,Identity,LoginResult} from '../../src/pilot/secure-contract.ts';
import {reject,record} from '../pilot/validation.ts';
const APP_ID=1413564753, SALT_BYTES=16, KEY_BYTES=32;
const IDLE_MS=15*60_000, ABSOLUTE_MS=8*60*60_000, WINDOW_MS=60_000, MAX_ATTEMPTS=12, MAX_SESSIONS=1000;
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const pwHash=(password:string,salt:string)=>scryptSync(password,Buffer.from(salt,'hex'),KEY_BYTES,{N:16384,r:8,p:1,maxmem:64*1024*1024});
const usernameOk=(x:unknown):x is string=>typeof x==='string'&&/^[a-z][a-z0-9._-]{2,39}$/.test(x);
const generatePassword=()=>randomBytes(24).toString('base64url');
type UserRow={id:string;username:string;role:AccountRole;salt:string;hash:string;enabled:number;epoch:number};
type Session={identity:Identity;epoch:number;created:number;last:number};
export class AuthStore{
 private db:DatabaseSync;
 private sessions=new Map<string,Session>();
 private attempts:number[]=[];
 private readonly clock:()=>number;
 private readonly dummySalt=randomBytes(SALT_BYTES).toString('hex');
 private readonly dummyHash=randomBytes(KEY_BYTES);
 constructor(path:string,clock=()=>Date.now()){
  this.clock=clock;this.db=new DatabaseSync(path);
  try{this.db.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;PRAGMA synchronous=FULL;BEGIN IMMEDIATE;');
   const app=Number(this.db.prepare('PRAGMA application_id').get()!.application_id),v=Number(this.db.prepare('PRAGMA user_version').get()!.user_version);
   if(v===0&&app===0&&!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get()){
    this.db.exec(`CREATE TABLE users(
     id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,role TEXT NOT NULL CHECK(role IN('sales','dispatch','finance','audit')),
     salt TEXT NOT NULL,hash TEXT NOT NULL,enabled INTEGER NOT NULL CHECK(enabled IN(0,1)),epoch INTEGER NOT NULL CHECK(epoch>0));
     CREATE TABLE grants(userId TEXT NOT NULL REFERENCES users(id),branchId TEXT NOT NULL CHECK(branchId IN('DEMO-DAM','DEMO-ALEP')),PRIMARY KEY(userId,branchId));
     CREATE TABLE account_events(id INTEGER PRIMARY KEY AUTOINCREMENT,userId TEXT NOT NULL REFERENCES users(id),action TEXT NOT NULL,at TEXT NOT NULL);
     CREATE TRIGGER audit_no_update BEFORE UPDATE ON account_events BEGIN SELECT RAISE(ABORT,'immutable account event'); END;
     CREATE TRIGGER audit_no_delete BEFORE DELETE ON account_events BEGIN SELECT RAISE(ABORT,'immutable account event'); END;
     PRAGMA application_id=${APP_ID};PRAGMA user_version=1;`);
   }else if(app!==APP_ID||v!==1)throw new Error('Not a TAIBA dev.4 identity database');
   this.db.exec('COMMIT;PRAGMA journal_mode=WAL;');
  }catch(e){try{this.db.exec('ROLLBACK')}catch{}this.db.close();throw e}
 }
 close(){this.sessions.clear();this.db.close()}
 private tx<T>(fn:()=>T):T{this.db.exec('BEGIN IMMEDIATE');try{const v=fn();this.db.exec('COMMIT');return v}catch(e){this.db.exec('ROLLBACK');throw e}}
 private byUsername(username:string){return this.db.prepare('SELECT * FROM users WHERE username=?').get(username) as UserRow|undefined}
 private event(userId:string,action:string){this.db.prepare('INSERT INTO account_events(userId,action,at) VALUES(?,?,?)').run(userId,action,new Date(this.clock()).toISOString())}
 private grant(userId:string,branchId:BranchId){return !!this.db.prepare('SELECT 1 FROM grants WHERE userId=? AND branchId=?').get(userId,branchId)}
 private secrets(password:string){const salt=randomBytes(SALT_BYTES).toString('hex');return {salt,hash:pwHash(password,salt).toString('hex')}}
 provision(username:string,role:AccountRole,branches:BranchId[]){
  if(!usernameOk(username)||!isAccountRole(role)||!branches.length||branches.some(b=>!isBranch(b))||new Set(branches).size!==branches.length)throw new Error('Invalid account or branch grant');
  const password=generatePassword(),{salt,hash}=this.secrets(password),id=randomUUID();
  this.tx(()=>{if(this.byUsername(username))throw new Error('Account already exists; reset instead.');this.db.prepare('INSERT INTO users VALUES(?,?,?,?,?,1,1)').run(id,username,role,salt,hash);for(const b of branches)this.db.prepare('INSERT INTO grants VALUES(?,?)').run(id,b);this.event(id,'provision')});
  return {username,password};
 }
 reset(username:string){
  const password=generatePassword(),{salt,hash}=this.secrets(password);
  this.tx(()=>{const u=this.byUsername(username);if(!u||!u.enabled)throw new Error('Unknown or disabled account');this.db.prepare('UPDATE users SET salt=?,hash=?,epoch=epoch+1 WHERE id=?').run(salt,hash,u.id);this.event(u.id,'reset')});return {username,password};
 }
 disable(username:string){this.tx(()=>{const u=this.byUsername(username);if(!u)throw new Error('Unknown account');this.db.prepare('UPDATE users SET enabled=0,epoch=epoch+1 WHERE id=?').run(u.id);this.event(u.id,'disable')})}
 setGrants(username:string,role:AccountRole,branches:BranchId[]){
  if(!isAccountRole(role)||!branches.length||branches.some(b=>!isBranch(b))||new Set(branches).size!==branches.length)throw new Error('Invalid grants');
  this.tx(()=>{const u=this.byUsername(username);if(!u||!u.enabled)throw new Error('Unknown or disabled account');this.db.prepare('UPDATE users SET role=?,epoch=epoch+1 WHERE id=?').run(role,u.id);this.db.prepare('DELETE FROM grants WHERE userId=?').run(u.id);for(const b of branches)this.db.prepare('INSERT INTO grants VALUES(?,?)').run(u.id,b);this.event(u.id,'grants')});
 }
 list(){return this.db.prepare('SELECT username,role,enabled FROM users ORDER BY username').all().map(u=>({...u,branches:this.db.prepare('SELECT g.branchId FROM grants g JOIN users u ON u.id=g.userId WHERE u.username=? ORDER BY g.branchId').all(u.username as string).map(x=>x.branchId)}))}
 private prune(now:number){for(const [k,s] of this.sessions)if(now-s.last>=IDLE_MS||now-s.created>=ABSOLUTE_MS)this.sessions.delete(k)}
 login(input:unknown):LoginResult{
  const now=this.clock();this.attempts=this.attempts.filter(n=>now-n<WINDOW_MS);
  if(this.attempts.length>=MAX_ATTEMPTS)return reject('محاولات كثيرة. أعد المحاولة بعد دقيقة.',429);
  this.attempts.push(now);
  const b=record(input),username=b.username,password=b.password,branchId=b.branchId;
  if(!usernameOk(username)||typeof password!=='string'||password.length<1||password.length>128||!isBranch(branchId))return reject('بيانات الدخول أو الفرع غير صالحة.',401);
  const u=this.byUsername(username);
  const proposed=pwHash(password,u?.salt??this.dummySalt);
  const expected=u?Buffer.from(u.hash,'hex'):this.dummyHash;
  if(expected.length!==KEY_BYTES||!timingSafeEqual(proposed,expected)||!u||!u.enabled||!this.grant(u.id,branchId))return reject('بيانات الدخول أو الفرع غير صالحة.',401);
  this.prune(now);if(this.sessions.size>=MAX_SESSIONS)return reject('سعة الجلسات مكتملة.',503);
  const identity:Identity={userId:u.id,username:u.username,role:u.role,branchId,branchName:branchName(branchId)},token=randomBytes(32).toString('hex');
  this.event(u.id,'login:'+branchId);this.sessions.set(digest(token),{identity,epoch:u.epoch,created:now,last:now});return {identity:{...identity},token};
 }
 authenticate(token:unknown):Identity{
  if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))return reject('انتهت الجلسة أو لم يتم تسجيل الدخول.',401);
  const now=this.clock();this.prune(now);const key=digest(token),s=this.sessions.get(key);
  if(!s)return reject('انتهت الجلسة أو لم يتم تسجيل الدخول.',401);
  const u=this.byUsername(s.identity.username);
  if(!u||!u.enabled||u.id!==s.identity.userId||u.role!==s.identity.role||u.epoch!==s.epoch||!this.grant(u.id,s.identity.branchId)){this.sessions.delete(key);return reject('تغيرت صلاحيات الحساب؛ سجل الدخول مجدداً.',401)}
  s.last=now;return {...s.identity};
 }
 logout(token:string){const key=digest(token),s=this.sessions.get(key);this.sessions.delete(key);if(s)this.event(s.identity.userId,'logout:'+s.identity.branchId)}
}
