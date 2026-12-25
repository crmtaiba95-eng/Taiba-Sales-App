import {resolve} from 'node:path';
import {AuthStore} from './auth.ts';
import {secureRoot,restrictFile} from './paths.ts';
import {isAccountRole,isBranch} from '../../src/pilot/secure-contract.ts';
const [command,username,role,...branches]=process.argv.slice(2);
const usage='Usage: erp:account -- create <username> <sales|dispatch|finance|audit> <DEMO-DAM|DEMO-ALEP> [...]\n       erp:account -- grants <username> <role> <branch> [...]\n       erp:account -- reset <username> | disable <username> | list';
if(!['create','grants','reset','disable','list'].includes(command??'')||(command==='list'&&username)||(['reset','disable'].includes(command??'')&&(!username||role))||(['create','grants'].includes(command??'')&&(!username||!isAccountRole(role)||!branches.length||!branches.every(isBranch)))){console.error(usage);process.exitCode=1}
else {
 const path=resolve(secureRoot(),'identity-v1.sqlite'),auth=new AuthStore(path);restrictFile(path);
 try{
  if(command==='create'&&isAccountRole(role)&&branches.every(isBranch)){const result=auth.provision(username!,role,branches);console.log('Account created: '+result.username+'\nGenerated password (shown once; keep private): '+result.password)}
  else if(command==='grants'&&isAccountRole(role)&&branches.every(isBranch)){auth.setGrants(username!,role,branches);console.log('Grants changed; previous sessions invalidated.')}
  else if(command==='reset'){const result=auth.reset(username!);console.log('Generated replacement password (shown once; keep private): '+result.password)}
  else if(command==='disable'){auth.disable(username!);console.log('Account disabled; previous sessions invalidated.')}
  else if(command==='list')console.table(auth.list());
 }catch(e){console.error((e as Error).message);process.exitCode=1}finally{auth.close()}
}
