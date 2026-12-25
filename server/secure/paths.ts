import {resolve} from 'node:path';
import {homedir} from 'node:os';
import {mkdirSync,chmodSync} from 'node:fs';
export function secureRoot(){
 if(process.platform!=='win32')process.umask(0o077);
 const dir=resolve(process.env.TAIBA_DEV4_DIR??resolve(homedir(),'.taiba-erp-pilot','dev4'));
 mkdirSync(dir,{recursive:true,mode:0o700});
 return dir;
}
export function restrictFile(path:string){if(process.platform!=='win32')chmodSync(path,0o600)}
