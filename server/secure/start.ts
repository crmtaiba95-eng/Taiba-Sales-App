import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {AuthStore} from './auth.ts';
import {PilotStore} from '../pilot/store.ts';
import {demoBranches} from '../../src/pilot/secure-contract.ts';
import type {BranchId} from '../../src/pilot/secure-contract.ts';
import {secureApp} from './http.ts';
import {secureRoot,restrictFile} from './paths.ts';
const staticPath=resolve('pilot-dist'),port=Number(process.env.TAIBA_DEV4_PORT??4176);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid TAIBA_DEV4_PORT');
if(!existsSync(resolve(staticPath,'pilot.html')))throw new Error('Run npm run build:pilot first.');
const root=secureRoot(),authPath=resolve(root,'identity-v1.sqlite'),auth=new AuthStore(authPath);restrictFile(authPath);
const stores=new Map<BranchId,PilotStore>();
try{for(const branch of demoBranches){const path=resolve(root,branch.id+'-sales-v3.sqlite');stores.set(branch.id,new PilotStore(path,undefined,'secure',branch.id));restrictFile(path)}}catch(e){for(const s of stores.values())s.close();auth.close();throw e}
const server=secureApp(auth,stores,staticPath).listen(port,'127.0.0.1',()=>{
 console.log('TAIBA Sales ERP dev.4 — isolated LOCAL pilot');
 console.log('http://127.0.0.1:'+port+'/secure.html');
 console.log('Accounts are provisioned using npm run erp:account; no default credentials.');
});
let closing=false;function closeStores(){for(const s of stores.values())s.close();auth.close()}
server.on('error',()=>{if(!closing){closing=true;closeStores()}process.exitCode=1;console.error('Could not start local dev.4 server.')});
function stop(){if(closing)return;closing=true;server.close(closeStores)}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
