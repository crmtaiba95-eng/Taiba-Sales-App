import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AuthStore} from './auth.ts';
import {PilotStore} from '../pilot/store.ts';
import {BusinessError} from '../pilot/validation.ts';
const status=(n:number)=>(e:unknown)=>e instanceof BusinessError&&e.status===n;
test('persistent accounts store salted hashes, never generated passwords, no default or operator role',t=>{
 const dir=mkdtempSync(join(tmpdir(),'taiba-auth-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'identity.sqlite');let auth=new AuthStore(path);
 assert.deepEqual(auth.list(),[]);assert.throws(()=>auth.provision('test.admin','operator' as any,['DEMO-DAM']));
 const a=auth.provision('sales.one','sales',['DEMO-DAM']),b=auth.provision('sales.two','sales',['DEMO-ALEP']);assert.notEqual(a.password,b.password);
 assert.throws(()=>auth.provision('sales.one','sales',['DEMO-ALEP']));auth.close();
 const raw=new DatabaseSync(path);const rows=raw.prepare('SELECT * FROM users').all();assert.equal(rows.length,2);assert.notEqual(rows[0].salt,rows[1].salt);for(const row of rows){assert.equal(String(row.hash).length,64);assert.ok(!JSON.stringify(row).includes(a.password));assert.ok(!JSON.stringify(row).includes(b.password))}raw.close();
 auth=new AuthStore(path);t.after(()=>auth.close());
 const result=auth.login({...a,branchId:'DEMO-DAM'});assert.equal(result.identity.username,a.username);assert.equal(result.identity.role,'sales');assert.equal(result.identity.branchId,'DEMO-DAM');
 assert.throws(()=>auth.login({...a,branchId:'DEMO-ALEP'}),status(401));assert.throws(()=>auth.login({...a,password:'wrong',branchId:'DEMO-DAM'}),status(401));
 auth.logout(result.token);assert.throws(()=>auth.authenticate(result.token),status(401));
});
test('idle expiry, absolute expiry and global local login throttling',t=>{
 let now=1700000000000;const auth=new AuthStore(':memory:',()=>now);t.after(()=>auth.close());
 const a=auth.provision('finance.test','finance',['DEMO-DAM']),login=()=>auth.login({...a,branchId:'DEMO-DAM'});
 let r=login();now+=15*60_000;assert.throws(()=>auth.authenticate(r.token),status(401));
 r=login();for(let i=0;i<47;i++){now+=10*60_000;assert.equal(auth.authenticate(r.token).userId,r.identity.userId)}
 now+=10*60_000;assert.throws(()=>auth.authenticate(r.token),status(401));
 for(let i=0;i<12;i++)assert.throws(()=>auth.login({username:a.username,password:'wrong',branchId:'DEMO-DAM'}),status(401));
 assert.throws(()=>login(),status(429));now+=60_001;assert.equal(login().identity.role,'finance');
});
test('cross-process grant change, password reset and account disable invalidate active sessions',t=>{
 const dir=mkdtempSync(join(tmpdir(),'taiba-auth-revoke-')),path=join(dir,'identity.sqlite');
 const auth=new AuthStore(path),admin=new AuthStore(path);t.after(()=>{auth.close();admin.close();rmSync(dir,{recursive:true,force:true})});
 const a=admin.provision('sales.revoke','sales',['DEMO-DAM','DEMO-ALEP']);
 let r=auth.login({...a,branchId:'DEMO-DAM'});admin.setGrants(a.username,'audit',['DEMO-ALEP']);
 assert.throws(()=>auth.authenticate(r.token),status(401));assert.throws(()=>auth.login({...a,branchId:'DEMO-DAM'}),status(401));
 r=auth.login({...a,branchId:'DEMO-ALEP'});assert.equal(r.identity.role,'audit');const updated=admin.reset(a.username);assert.throws(()=>auth.authenticate(r.token),status(401));assert.throws(()=>auth.login({...a,branchId:'DEMO-ALEP'}),status(401));
 r=auth.login({...updated,branchId:'DEMO-ALEP'});admin.disable(a.username);assert.throws(()=>auth.authenticate(r.token),status(401));assert.throws(()=>auth.login({...updated,branchId:'DEMO-ALEP'}),status(401));
});
test('dev.4 branch file checks identity and cannot open dev.2, dev.3 or auth databases',t=>{
 const dir=mkdtempSync(join(tmpdir(),'taiba-identity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const v2=join(dir,'v2.sqlite'),v3=join(dir,'v3.sqlite'),v4=join(dir,'v4.sqlite'),auth=join(dir,'auth.sqlite');
 new PilotStore(v2).close();new PilotStore(v3,undefined,'enterprise').close();new AuthStore(auth).close();new PilotStore(v4,undefined,'secure','DEMO-DAM').close();
 assert.throws(()=>new PilotStore(v2,undefined,'secure','DEMO-DAM'));assert.throws(()=>new PilotStore(v3,undefined,'secure','DEMO-DAM'));assert.throws(()=>new PilotStore(auth,undefined,'secure','DEMO-DAM'));assert.throws(()=>new AuthStore(v4));assert.throws(()=>new PilotStore(v4,undefined,'secure','DEMO-ALEP'));
 new PilotStore(v4,undefined,'secure','DEMO-DAM').close();new PilotStore(v2).close();new PilotStore(v3,undefined,'enterprise').close();
});
