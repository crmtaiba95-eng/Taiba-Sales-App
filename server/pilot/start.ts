import {existsSync,mkdirSync,chmodSync} from 'node:fs';
import {homedir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {PilotStore} from './store.ts';
import {makeTokens,pilotApp} from './http.ts';
import {roles,roleNames} from '../../src/pilot/contract.ts';

const staticPath=resolve('pilot-dist');
if(!existsSync(resolve(staticPath,'pilot.html')))throw new Error('Run npm run build:pilot first.');
// Always a dedicated local file, never read Firebase or the legacy database.
const mode=process.argv.includes('--enterprise')?'enterprise':'pilot';
const dataPath=resolve(mode==='enterprise'?(process.env.TAIBA_ERP_DB??resolve(homedir(),'.taiba-erp-pilot','erp-dev3-v2.sqlite')):(process.env.TAIBA_PILOT_DB??resolve(homedir(),'.taiba-erp-pilot','pilot-v1.sqlite')));
const port=Number(mode==='enterprise'?(process.env.TAIBA_ERP_PORT??4175):(process.env.TAIBA_PILOT_PORT??4174));
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid TAIBA_PILOT_PORT');
if(process.platform!=='win32')process.umask(0o077);
mkdirSync(dirname(dataPath),{recursive:true,mode:0o700});
const store=new PilotStore(dataPath,undefined,mode);
if(process.platform!=='win32')chmodSync(dataPath,0o600);
const tokens=makeTokens();
const server=pilotApp(store,tokens,staticPath).listen(port,'127.0.0.1',()=>{
 console.log('TAIBA Sales ERP — isolated local '+(mode==='enterprise'?'dev.3 enterprise pilot':'dev.2 pilot'));
 console.log('http://127.0.0.1:'+port+'/pilot.html');
 console.log('Database: '+dataPath);
 console.log('Temporary local access codes (do not share or commit; renewed on restart):');
 for(const role of roles)console.log(roleNames[role]+': '+tokens[role]);
});
server.on('error',()=>{store.close();process.exitCode=1;console.error('Could not start local pilot server.')});
let closing=false;
function stop(){if(closing)return;closing=true;server.close(()=>{store.close()})}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
