import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const api='https://www.ziyuanzu.com/api/v1/sources?limit=100';
const MAX_BYTES=2*1024*1024;
const MAX_AGE=48*60*60*1000;
import {validCode} from './directory-status.mjs';
class DirectorySyncError extends Error{
 constructor(code,message,retryAt=null){super(message);this.name='DirectorySyncError';this.code=code;this.retryAt=retryAt;}
}
function reject(code,message,retryAt=null){throw new DirectorySyncError(code,message,retryAt);}
function retryAfterAt(value,now){
 if(!value)return null;
 const raw=String(value).trim();
 const time=/^\d+$/.test(raw)?now+Number(raw)*1000:Date.parse(raw);
 return Number.isFinite(time)&&time>=now&&time<=8.64e15?new Date(time).toISOString():null;
}
const adultName=/(?:成人|色情|情色|无码|伦理片?|福利|番号|有码|国产自拍|自拍|AV资源站|AV资源|AV采集|porn|xxx|18禁|色仓|黄色仓库|老牌X|老牌x|155资源站|色站|麻豆|奶香香|大X子|精品X|黑料|涩|黄色|情色)/i;
const adultHosts=new Set(['155api.com','apilj.com','shayuapi.com','xxavs.com','api.ddapi.cc','hsckzy.vip','jipinvip.com','yutuzy10.com','siwazyw.tv','ckzy.me','ckzy1.com','www.ckzy1.com','jkunzyapi.com','api.bwzyz.com','www.heiliaozyapi.com','heiliaozyapi.com','api.heiapi.cc','fqzy.me','www.jingpinx.com','jingpinx.com','naixxzy.com','apidanaizi.com','jipinvip1.com']);
export function canonical(value){
 try{
  const u=new URL(String(value||'').trim());
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||u.hash||u.search)return null;
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||!u.hostname||u.hostname==='localhost'||u.hostname.endsWith('.local')||u.hostname.endsWith('.internal')||u.hostname.endsWith('.localhost')||u.hostname.endsWith('.test')||u.hostname.endsWith('.example')||/^\d{1,3}(?:\.\d{1,3}){3}$/.test(u.hostname)||u.hostname.includes(':'))return null;
  if(u.port&&!((u.protocol==='https:'&&u.port==='443')||(u.protocol==='http:'&&u.port==='80')))return null;
  if(!u.pathname||u.pathname==='/')return null;
  return u.origin.toLowerCase()+u.pathname.replace(/\/+$/,'');
 }catch{return null}
}
function safeStatus(raw){
 const code=String(raw||'').trim().toLowerCase();
 return code==='ok'||code==='online'?'online':'pending';
}
async function fetchCatalog(fetchImpl,now){
 let res;
 try{
  res=await fetchImpl(api,{signal:AbortSignal.timeout(15000),headers:{accept:'application/json'},redirect:'manual'});
 }catch{reject('NETWORK_ERROR','Directory request failed or timed out. No automatic retry.');}
 const retryAt=retryAfterAt(res.headers.get('retry-after'),now);
 if(res.headers.get('cf-mitigated')?.toLowerCase()==='challenge'||[401,403,451].includes(res.status)){
  reject('ACCESS_BLOCKED','Directory HTTP '+res.status+'; provider denied or challenged automated access. Obtain an authorized machine-access route from the provider; do not bypass.',retryAt);
 }
 if(res.status===429)reject('RATE_LIMITED','Directory HTTP 429. Do not retry before the provider allows it.',retryAt);
 if(res.status>=300&&res.status<400)reject('REDIRECT_REVIEW','Directory redirected (HTTP '+res.status+'); confirm the official endpoint before changing it.',retryAt);
 if(!res.ok)reject('HTTP_ERROR','Directory HTTP '+res.status+'. Keep the previous snapshot.',retryAt);
 const mime=(res.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 if(mime!=='application/json'&&!/^application\/[a-z0-9.+-]+\+json$/.test(mime)){
  reject('NON_JSON','Directory did not return JSON. It may be a login/challenge/error page; keep the previous snapshot.',retryAt);
 }
 if(Number(res.headers.get('content-length'))>MAX_BYTES)reject('INVALID_DIRECTORY','Directory response exceeds the size limit.');
 if(!res.body)reject('INVALID_DIRECTORY','Directory response has no body.');
 const chunks=[];let total=0;const reader=res.body.getReader();
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   total+=value.byteLength;
   if(total>MAX_BYTES){await reader.cancel();reject('INVALID_DIRECTORY','Directory response exceeds the size limit.');}
   chunks.push(Buffer.from(value));
  }
 }catch(err){
  if(err instanceof DirectorySyncError)throw err;
  reject('NETWORK_ERROR','Directory response was interrupted. Keep the previous snapshot.');
 }finally{reader.releaseLock();}
 let parsed;
 try{parsed=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{reject('INVALID_DIRECTORY','Directory JSON is malformed; keep the previous snapshot.');}
 const rows=parsed?.data;
 if(!Array.isArray(rows)||rows.length<40||rows.length>1000)reject('INVALID_DIRECTORY','Catalog shape changed or too few records.');
 return rows;
}
function buildDirectory(rows,prior,now,acquisition){
 const entries=[],used=new Set(),excluded={unsafe:0,invalid:0,duplicates:0};
 for(let i=0;i<rows.length;i++){
  const row=rows[i],name=typeof row?.name==='string'?row.name.replace(/[\u0000-\u001f]/g,'').trim().slice(0,65):'',url=canonical(row?.api);
  if(!name||!url){excluded.invalid++;continue}
  const host=new URL(url).hostname;
  if(adultName.test(name)||adultHosts.has(host)){excluded.unsafe++;continue}
  if(used.has(url)){excluded.duplicates++;continue}
  used.add(url);
  const status=safeStatus(row?.status),protocol=new URL(url).protocol;
  const isKnownCms=/(?:\/api\.php\/provide\/vod|\/provide\/vod|\/inc\/api\.php|\/api\.php|\/api\/json\.php)$/i.test(new URL(url).pathname);
  const apiType=typeof row.apiType==='string'&&/^[a-zA-Z0-9_-]{1,20}$/.test(row.apiType)?row.apiType:'unknown';
  const number=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
  const isAutoEnabled=status==='online'&&protocol==='https:'&&isKnownCms&&apiType.toLowerCase()==='json';
  const mode=isAutoEnabled?'ready':'review';
  const reason=isAutoEnabled?'catalog_online':protocol!=='https:'?'http_mixed_content':status!=='online'?'catalog_pending':'nonstandard_interface';
  entries.push({id:'auto_'+createHash('sha256').update(url).digest('hex').slice(0,14),name,api:url,apiType,
    mode,reason,status,origin:'ziyuanzu/top',rank:i+1,uptime:number(row.uptime),responseTime:number(row.responseTime),totalResources:number(row.totalResources)});
 }
 const ready=entries.filter(x=>x.mode==='ready').length;
 // A large unexpected drop must be reviewed, not silently replace a known-good directory.
 const minSafe=Math.max(25,Math.ceil(prior.sourceCount*.6));
 const minReady=Math.max(12,Math.ceil(prior.readyCount*.5));
 if(entries.length<minSafe||ready<minReady)reject('INVALID_DIRECTORY',
  'Abnormal catalog result: total '+entries.length+' ready '+ready+'; preserve old snapshot and review the upstream.');
 const old=new Map(prior.entries.map(e=>[e.id,e])),next=new Map(entries.map(e=>[e.id,e]));
 const diff={added:entries.filter(e=>!old.has(e.id)).length,removed:prior.entries.filter(e=>!next.has(e.id)).length,
  promoted:entries.filter(e=>e.mode==='ready'&&old.has(e.id)&&old.get(e.id).mode!=='ready').length,
  demoted:entries.filter(e=>e.mode!=='ready'&&old.get(e.id)?.mode==='ready').length};
 if(diff.removed>Math.max(5,Math.ceil(prior.sourceCount*.25)))reject('EXCESSIVE_CHANGE',
  'Unexpected directory identity change: '+diff.removed+' of '+prior.sourceCount+' old records missing. Review, do not overwrite.');
 return {payload:{schema:1,upstream:api,generatedAt:new Date(now).toISOString(),sourceCount:entries.length,readyCount:ready,reviewCount:entries.length-ready,excluded,entries,...(acquisition?{acquisition}: {})},diff};
}
const feedPrefix='/* Generated source directory, not executable third-party rules. */\nwindow.LibreAutoSourcesData=';
function serialize(payload){
 return [JSON.stringify(payload,null,2)+'\n',feedPrefix+JSON.stringify(payload).replace(/</g,'\\u003c')+';\n'];
}
async function readSnapshot(outputRoot){
 const paths=[path.join(outputRoot,'data','auto-source-directory.json'),path.join(outputRoot,'js','auto-source-feed.js')];
 let original,prior,feed;
 try{
  original=await Promise.all(paths.map(p=>fs.readFile(p)));
  prior=JSON.parse(original[0].toString('utf8'));
  const source=original[1].toString('utf8').replace(/\r\n/g,'\n').trim();
  if(!source.startsWith(feedPrefix)||!source.endsWith(';'))throw Error('invalid feed');
  feed=JSON.parse(source.slice(feedPrefix.length,-1));
  const valid=prior?.schema===1&&prior.upstream===api&&Number.isFinite(Date.parse(prior.generatedAt))
   &&Number.isInteger(prior.sourceCount)&&Number.isInteger(prior.readyCount)&&Number.isInteger(prior.reviewCount)
   &&prior.readyCount>=0&&prior.reviewCount>=0&&Array.isArray(prior.entries)&&prior.sourceCount===prior.entries.length
   &&prior.sourceCount===prior.readyCount+prior.reviewCount&&JSON.stringify(prior)===JSON.stringify(feed);
  if(!valid)throw Error('invalid or inconsistent snapshot');
 }catch{reject('SNAPSHOT_INVALID','Saved directory files are missing, invalid or inconsistent; no request or overwrite was made.');}
 return {paths,original,prior};
}
async function replaceSnapshot(saved,payload){
 const content=serialize(payload);
 const suffix='.'+process.pid+'.'+Date.now()+'.new';
 const staged=saved.paths.map(p=>p+suffix),replaced=[],created=[];
 try{
  for(let i=0;i<staged.length;i++){await fs.writeFile(staged[i],content[i],{encoding:'utf8',flag:'wx'});created.push(staged[i]);}
  for(let i=0;i<staged.length;i++){await fs.rename(staged[i],saved.paths[i]);replaced.push(i);}
 }catch{
  let restored=true;
  for(const i of replaced.reverse()){
   const rollback=staged[i]+'.restore';
   try{await fs.writeFile(rollback,saved.original[i],{flag:'wx'});await fs.rename(rollback,saved.paths[i]);}
   catch{restored=false;}
  }
  reject('WRITE_FAILED',restored?'Directory write failed; previous files retained.':'Directory write failed and rollback needs review; do not publish or commit.');
 }finally{
  for(const f of created)await fs.rm(f,{force:true}).catch(()=>{});
 }
}
// The network adapter is explicit/injectable and has no unattended CLI entry.
// Until an authorized fresh machine endpoint is verified, normal use imports an official file.
export async function refreshDirectory({fetchImpl,outputRoot=root,now=Date.now()}={}){
 if(typeof fetchImpl!=='function')reject('ACCESS_BLOCKED','Automatic directory access is paused; import a verified official file instead.');
 const saved=await readSnapshot(outputRoot);
 try{
  const rows=await fetchCatalog(fetchImpl,now);
  const {payload,diff}=buildDirectory(rows,saved.prior,now);
  await replaceSnapshot(saved,payload);
  return resultOf(rows,payload,diff);
 }catch(err){
  const error=err instanceof DirectorySyncError?err:new DirectorySyncError('UNEXPECTED_ERROR','Directory refresh failed; inspect before publishing.');
  error.snapshot={generatedAt:saved.prior.generatedAt,sourceCount:saved.prior.sourceCount,readyCount:saved.prior.readyCount,reviewCount:saved.prior.reviewCount};
  throw error;
 }
}
export async function runSyncCli({logger=console,summaryFile=process.env.GITHUB_STEP_SUMMARY,...options}={}){
 const summarize=async text=>{if(summaryFile)await fs.appendFile(summaryFile,text+'\n','utf8').catch(()=>logger.warn('Unable to write Actions summary.'));};
 try{
  const result=await refreshDirectory(options);
  logger.log('SYNC_RESULT',JSON.stringify(result));
  await summarize('### Directory candidate created (review required)\nSnapshot: '+result.updated+'; safe: '+result.safe+'; ready: '+result.ready+'; review: '+result.review+'. Only a reviewed PR may publish this candidate.');
  return 0;
 }catch(error){
  const code=error instanceof DirectorySyncError?error.code:'UNEXPECTED_ERROR';
  const message=error instanceof DirectorySyncError?error.message:'Directory refresh failed; inspect before publishing.';
  const status=code==='ACCESS_BLOCKED'?'SYNC_BLOCKED':'SYNC_FAILED';
  logger.error(status,code,message);
  const snapshot=error.snapshot;
  const prior=snapshot?'Last saved snapshot: '+snapshot.generatedAt+'; '+snapshot.sourceCount+' records ('+snapshot.readyCount+' ready, '+snapshot.reviewCount+' review).':'Saved snapshot: inspect the existing directory files.';
  logger.error(prior);
  const retry=error.retryAt?' Provider Retry-After: do not retry before '+error.retryAt+'.':' No automatic retry.';
  logger.error(retry);
  await summarize('### Directory refresh not completed — '+code+'\n'+message+'\n'+prior+'\n'+retry+'\nNo new catalog PR is authorized by this failure. Keep the last known snapshot and obtain provider approval before a new request.');
  return 1;
 }
}

function resultOf(rows,payload,diff){
 return {reported:rows.length,safe:payload.sourceCount,ready:payload.readyCount,review:payload.reviewCount,excluded:payload.excluded,updated:payload.generatedAt,diff};
}
const sourceKinds=new Set(['browser-live','official-export']);
const exactTime=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
function parseInput(raw){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>MAX_BYTES)reject('INVALID_DIRECTORY','Directory input is empty or exceeds the size limit.');
 try{return JSON.parse(raw.replace(/^\uFEFF/,''));}catch{reject('INVALID_DIRECTORY','Directory file is not valid JSON.');}
}
function importEvidence(raw,source,snapshotAt,prior,now){
 if(!sourceKinds.has(source))reject('INPUT_UNVERIFIABLE','Select the known official browser directory or a dated official directory export.');
 const parsed=parseInput(raw);
 // A browser-live acquisition date is the actual observation of the live directory.
 // A static export MUST carry an explicit provider date; download/mtime is not its date.
 const at=source==='official-export'?parsed?.generatedAt:snapshotAt;
 if(!exactTime(at)||(source==='official-export'&&snapshotAt&&(!exactTime(snapshotAt)||Date.parse(snapshotAt)!==Date.parse(at))))reject('INPUT_UNVERIFIABLE','Missing or conflicting actual official snapshot date; do not substitute the download time.');
 const time=Date.parse(at);
 if(time>now+5*60*1000)reject('INPUT_UNVERIFIABLE','Directory snapshot date is in the future.');
 if(time<=Date.parse(prior.generatedAt)||now-time>MAX_AGE)reject('STALE_DIRECTORY','Directory is not newer than the saved snapshot or is older than 48 hours.');
 const rows=Array.isArray(parsed)?parsed:parsed?.data;
 if(!Array.isArray(rows)||rows.length<40||rows.length>1000)reject('INVALID_DIRECTORY','Directory shape changed or too few records; only structured official JSON with status metadata is supported.');
 if(rows.some(r=>!r||typeof r.name!=='string'||typeof r.api!=='string'||typeof r.status!=='string'||!r.status.trim()))reject('INPUT_UNVERIFIABLE','Directory is missing per-source status metadata; old undated configurations cannot be treated as a live catalog.');
 return {rows,time,acquisition:{method:source,observedAt:new Date(time).toISOString(),importedAt:new Date(now).toISOString(),
  inputSha256:createHash('sha256').update(raw).digest('hex')}};
}
export async function importDirectory({raw,source,snapshotAt,inputPath,outputRoot=root,now=Date.now()}={}){
 const saved=await readSnapshot(outputRoot);
 try{
  if(inputPath){
   let stat;try{stat=await fs.stat(inputPath)}catch{reject('INVALID_DIRECTORY','Directory file cannot be read.')}
   if(!stat.isFile()||stat.size>MAX_BYTES)reject('INVALID_DIRECTORY','Directory input is not a regular bounded file.');
   try{raw=await fs.readFile(inputPath,'utf8')}catch{reject('INVALID_DIRECTORY','Directory file cannot be read.')}
  }
  const {rows,time,acquisition}=importEvidence(raw,source,snapshotAt,saved.prior,now);
  const {payload,diff}=buildDirectory(rows,saved.prior,time,acquisition);
  await replaceSnapshot(saved,payload);
  return resultOf(rows,payload,diff);
 }catch(err){
  const error=err instanceof DirectorySyncError?err:new DirectorySyncError('UNEXPECTED_ERROR','Directory import failed; inspect before publishing.');
  error.snapshot={generatedAt:saved.prior.generatedAt,sourceCount:saved.prior.sourceCount,readyCount:saved.prior.readyCount,reviewCount:saved.prior.reviewCount};
  throw error;
 }
}
// Only public, bounded directory metadata is sent to the repository dispatch.
// Raw input is never echoed; unsupported or unreadable metadata becomes an explicit outcome.
export function projectSubmission(raw){
 const parsed=parseInput(raw),rows=Array.isArray(parsed)?parsed:parsed?.data;
 if(!Array.isArray(rows)||rows.length<40||rows.length>1000)reject('INVALID_DIRECTORY','Unsupported directory JSON.');
 const pickNumber=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
 const data=rows.map(r=>({name:typeof r?.name==='string'?r.name.replace(/[\u0000-\u001f]/g,'').slice(0,65):'',
  api:typeof r?.api==='string'?canonical(r.api)||'':'',apiType:typeof r?.apiType==='string'?r.apiType.slice(0,16):'unknown',
  status:typeof r?.status==='string'&&/^[a-zA-Z_-]{1,24}$/.test(r.status)?r.status:'',
  uptime:pickNumber(r?.uptime),responseTime:pickNumber(r?.responseTime),totalResources:pickNumber(r?.totalResources)}));
 return JSON.stringify({...(exactTime(parsed?.generatedAt)?{generatedAt:parsed.generatedAt}:{}),data});
}
export function parseImportArgs(argv){
 const options={};
 for(let i=0;i<argv.length;i++){
  const flag=argv[i];
  if(!['--file','--source','--snapshot-at','--failure'].includes(flag)||i+1>=argv.length||Object.hasOwn(options,flag))throw Error('Invalid import arguments');
  options[flag]=argv[++i];
 }
 return {inputPath:options['--file'],source:options['--source'],snapshotAt:options['--snapshot-at'],failure:options['--failure']};
}
export async function runImport({logger=console,summaryFile,outputFile,reportedFailure,...options}={}){
 const summarize=async text=>{if(summaryFile)await fs.appendFile(summaryFile,text+'\n','utf8')};
 let outcome;
 try{
  if(reportedFailure){
   if(!validCode('input',reportedFailure)||!['ACCESS_BLOCKED','RATE_LIMITED','REDIRECT_REVIEW','HTTP_ERROR','NETWORK_ERROR','NON_JSON','INVALID_DIRECTORY','INPUT_UNVERIFIABLE','STALE_DIRECTORY'].includes(reportedFailure))reject('INPUT_UNVERIFIABLE','Invalid reported acquisition outcome.');
   reject(reportedFailure,'Operator reported a directory acquisition failure; no network request or catalog write was made.');
  }
  const r=await importDirectory(options);
  logger.log('CATALOG_CANDIDATE',JSON.stringify(r));
  outcome={result:'candidate',code:'RESOLVED'};
  await summarize('### Directory candidate prepared — not yet published\nVerified snapshot: '+r.updated+'; '+r.safe+' records ('+r.ready+' ready, '+r.review+' review). Changes: '+JSON.stringify(r.diff)+'. A reviewed PR and deployment are still required.');
 }catch(error){
  const code=validCode('input',error.code)?error.code:'UNEXPECTED_ERROR';
  logger.error('CATALOG_NOT_UPDATED',code,error instanceof DirectorySyncError?error.message:'Unexpected import processing failure.');
  outcome={result:'not_updated',code};
  await summarize('### Catalog NOT updated — '+code+'\nPrevious published directory remains in use. No acquisition success is claimed. This status will be recorded separately; no catalog PR is created.');
 }
 if(outputFile)await fs.appendFile(outputFile,'catalog_result='+outcome.result+'\nincident_code='+outcome.code+'\n','utf8');
 return outcome;
}
async function main(){
 const argv=process.argv.slice(2);
 if(argv.length===1&&argv[0]==='--workflow-event'){
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='t1tzhuce6-tech/LibreTV'||!process.env.GITHUB_EVENT_PATH||!process.env.GITHUB_OUTPUT)throw Error('Workflow mode is only available in the existing GitHub workflow.');
  const event=JSON.parse(await fs.readFile(process.env.GITHUB_EVENT_PATH,'utf8'));
  const i=event.inputs||{};
  const outcome=await runImport({raw:i.catalog_json,source:i.source,snapshotAt:i.snapshot_at,reportedFailure:i.failure_code||undefined,
   summaryFile:process.env.GITHUB_STEP_SUMMARY,outputFile:process.env.GITHUB_OUTPUT});
  // Domain failure is explicit and independently recorded; only actual processing or status write
  // failures fail the workflow itself. This avoids repeated automatic GitHub failure emails.
  console.log('IMPORT_HANDLED',outcome.result,outcome.code);
  return;
 }
 if(!argv.length||argv.includes('--help')){
  console.log('Automatic directory access remains paused. Use npm run directory:import -- --file FILE --source browser-live --snapshot-at ISO_TIMESTAMP (local candidate), or npm run directory:submit -- ... (review workflow and incident status). Official exports require their own generatedAt metadata.');
  return;
 }
 const args=parseImportArgs(argv);
 if(!args.inputPath||args.failure)throw Error('Local import requires a file, source and actual snapshot evidence.');
 const result=await runImport(args);
 process.exitCode=result.result==='candidate'?0:1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await main();}catch{console.error('Directory command failed; see usage. No automatic upstream request was made.');process.exitCode=1;}
}
