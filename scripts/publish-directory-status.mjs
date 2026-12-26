// Runs only within the authorized existing repository's workflow. Metadata branch only.
import {pathToFileURL} from 'node:url';
import {normalizeStatus,transitionStatus,STATUS_BRANCH,STATUS_REPOSITORY,STATUS_PATH,validCode} from './directory-status.mjs';
const api='https://api.github.com/repos/'+STATUS_REPOSITORY+'/contents/'+STATUS_PATH;
export async function publishStatus({scope,code,token,fetchImpl=fetch,now=Date.now()}){
 if(!['input','publication'].includes(scope)||(code!==null&&!validCode(scope,code))||!token)throw Error('Invalid status publisher arguments');
 const headers={Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
 const get=await fetchImpl(api+'?ref='+STATUS_BRANCH,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!get.ok)throw Error('STATUS_READ_FAILED HTTP '+get.status);
 const meta=await get.json();
 if(!/^[a-f0-9]{40}$/.test(meta.sha||'')||meta.encoding!=='base64'||typeof meta.content!=='string'||meta.content.length>48000)throw Error('STATUS_READ_INVALID');
 const prior=normalizeStatus(JSON.parse(Buffer.from(meta.content,'base64').toString('utf8')));
 const result=transitionStatus(prior,scope,code,now);
 if(!result.changed)return result;
 const body={message:'Record directory incident transition',branch:STATUS_BRANCH,sha:meta.sha,
  content:Buffer.from(JSON.stringify(result.state,null,2)+'\n').toString('base64')};
 const put=await fetchImpl(api,{method:'PUT',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!put.ok)throw Error('STATUS_PUBLISH_FAILED HTTP '+put.status);
 const confirm=await fetchImpl(api+'?ref='+STATUS_BRANCH,{headers,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!confirm.ok)throw Error('STATUS_READBACK_FAILED HTTP '+confirm.status);
 const verified=await confirm.json();
 if(verified.encoding!=='base64'||typeof verified.content!=='string'||verified.content.length>48000||
    JSON.stringify(normalizeStatus(JSON.parse(Buffer.from(verified.content,'base64').toString('utf8'))))!==JSON.stringify(result.state))throw Error('STATUS_READBACK_INVALID');
 return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!==STATUS_REPOSITORY)throw Error('This command is limited to the existing GitHub workflow');
  const [scope,raw]=process.argv.slice(2);
  const result=await publishStatus({scope,code:raw==='RESOLVED'?null:raw,token:process.env.GH_TOKEN});
  console.log(result.changed?'INCIDENT_TRANSITION_PUBLISHED':'INCIDENT_UNCHANGED',scope,raw,'revision='+result.state.revision);
 }catch(error){console.error('Directory incident publication failed:',/^(?:STATUS_[A-Z_]+(?: HTTP \d+)?|This command is limited to the existing GitHub workflow|Invalid status publisher arguments)$/.test(error.message)?error.message:'invalid status or transport failure');process.exitCode=1;}
}
