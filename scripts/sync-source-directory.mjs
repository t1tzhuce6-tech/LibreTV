import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const api='https://www.ziyuanzu.com/api/v1/sources?limit=100';
const MAX_BYTES=2*1024*1024;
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
function canonical(value){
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
function buildDirectory(rows,prior,now){
 const entries=[],used=new Set(),excluded={unsafe:0,invalid:0,duplicates:0};
 for(let i=0;i<rows.length;i++){
  const row=rows[i],name=String(row?.name||'').trim().slice(0,65),url=canonical(row?.api);
  if(!name||!url){excluded.invalid++;continue}
  const host=new URL(url).hostname;
  if(adultName.test(name)||adultHosts.has(host)){excluded.unsafe++;continue}
  if(used.has(url)){excluded.duplicates++;continue}
  used.add(url);
  const status=safeStatus(row?.status),protocol=new URL(url).protocol;
  const isKnownCms=/(?:\/api\.php\/provide\/vod|\/provide\/vod|\/inc\/api\.php|\/api\.php|\/api\/json\.php)$/i.test(new URL(url).pathname);
  const isAutoEnabled=status==='online'&&protocol==='https:'&&isKnownCms&&String(row.apiType||'json').toLowerCase()==='json';
  const mode=isAutoEnabled?'ready':'review';
  const reason=isAutoEnabled?'catalog_online':protocol!=='https:'?'http_mixed_content':status!=='online'?'catalog_pending':'nonstandard_interface';
  entries.push({id:'auto_'+createHash('sha256').update(url).digest('hex').slice(0,14),name,api:url,apiType:row.apiType||'unknown',
    mode,reason,status,origin:'ziyuanzu/top',rank:i+1,uptime:row.uptime??null,responseTime:row.responseTime??null,totalResources:row.totalResources??null});
 }
 const ready=entries.filter(x=>x.mode==='ready').length;
 // A large unexpected drop must be reviewed, not silently replace a known-good directory.
 const minSafe=Math.max(25,Math.ceil(prior.sourceCount*.6));
 const minReady=Math.max(12,Math.ceil(prior.readyCount*.5));
 if(entries.length<minSafe||ready<minReady)reject('INVALID_DIRECTORY',
  'Abnormal catalog result: total '+entries.length+' ready '+ready+'; preserve old snapshot and review the upstream.');
 return {schema:1,upstream:api,generatedAt:new Date(now).toISOString(),sourceCount:entries.length,readyCount:ready,reviewCount:entries.length-ready,excluded,entries};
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
export async function refreshDirectory({fetchImpl=globalThis.fetch,outputRoot=root,now=Date.now()}={}){
 const saved=await readSnapshot(outputRoot);
 try{
  const rows=await fetchCatalog(fetchImpl,now);
  const payload=buildDirectory(rows,saved.prior,now);
  await replaceSnapshot(saved,payload);
  return {reported:rows.length,safe:payload.sourceCount,ready:payload.readyCount,review:payload.reviewCount,excluded:payload.excluded,updated:payload.generatedAt};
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
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await runSyncCli();
