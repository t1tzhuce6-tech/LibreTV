import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {importDirectory,runImport,projectSubmission,refreshDirectory} from '../scripts/sync-source-directory.mjs';
import {makeSubmission} from '../scripts/submit-source-directory.mjs';
import {normalizeStatus,transitionStatus,STATUS_RAW,STATUS_PATH,STATUS_BRANCH,STATUS_REPOSITORY} from '../scripts/directory-status.mjs';
import {publishStatus} from '../scripts/publish-directory-status.mjs';
import {readPublishedStatus,onRequestGet} from '../functions/source-directory-status.js';

const at='2026-12-26T12:00:00.000Z',now=Date.parse(at),last='2026-12-25T11:00:00.000Z';
const rows=Array.from({length:60},(_,i)=>({name:'模拟源 '+i,api:'https://fixture-'+i+'.example.org/api.php/provide/vod',apiType:'json',status:'ok'}));
const id=r=>'auto_'+createHash('sha256').update(r.api).digest('hex').slice(0,14);
const previous={schema:1,upstream:'https://www.ziyuanzu.com/api/v1/sources?limit=100',generatedAt:last,sourceCount:60,readyCount:60,reviewCount:0,excluded:{unsafe:0,invalid:0,duplicates:0},entries:rows.map(r=>({...r,id:id(r),mode:'ready'}))};
const prefix='/* Generated source directory, not executable third-party rules. */\nwindow.LibreAutoSourcesData=';
const seed=JSON.parse(await fs.readFile(new URL('../data/source-directory-status.json',import.meta.url),'utf8'));
async function fixture(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'libretv-input-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const a=path.join(dir,'data','auto-source-directory.json'),b=path.join(dir,'js','auto-source-feed.js'),c=path.join(dir,'manual.json');
 await fs.mkdir(path.dirname(a));await fs.mkdir(path.dirname(b));
 await fs.writeFile(a,JSON.stringify(previous,null,2)+'\n');await fs.writeFile(b,prefix+JSON.stringify(previous)+';\n');await fs.writeFile(c,'{"keep":"manual"}');
 const initial=await Promise.all([a,b,c].map(x=>fs.readFile(x)));
 return {dir,a,b,c,initial,unchanged:async()=>{for(const [i,x] of [a,b,c].entries())assert.deepEqual(await fs.readFile(x),initial[i]);}};
}
test('manual live official file creates review candidate from actual observed time, preserving manual data',async t=>{
 const f=await fixture(t),file=path.join(f.dir,'public.json');
 await fs.writeFile(file,JSON.stringify({data:rows.map((r,i)=>i===0?{...r,status:'down'}:r)}));
 const result=await importDirectory({inputPath:file,source:'browser-live',snapshotAt:at,now:now+60000,outputRoot:f.dir});
 assert.deepEqual(result.diff,{added:0,removed:0,promoted:0,demoted:1});
 assert.equal(result.updated,at);assert.equal(result.ready,59);
 const payload=JSON.parse(await fs.readFile(f.a,'utf8'));assert.equal(payload.acquisition.method,'browser-live');
 assert.equal(payload.acquisition.observedAt,at);assert.equal(payload.acquisition.importedAt,new Date(now+60000).toISOString());
 assert.deepEqual(payload,JSON.parse((await fs.readFile(f.b,'utf8')).trim().slice(prefix.length,-1)));
 assert.deepEqual(await fs.readFile(f.c),f.initial[2]);
});
test('dated official export can be validated without substituting the download clock',async t=>{
 const f=await fixture(t);
 const r=await importDirectory({raw:JSON.stringify({generatedAt:at,data:rows}),source:'official-export',now:now+60000,outputRoot:f.dir});
 assert.equal(r.updated,at);
});
test('old, undated, malformed, no-status or abruptly replaced files preserve directory and manual bytes',async t=>{
 const f=await fixture(t),base={source:'browser-live',snapshotAt:at,now,outputRoot:f.dir};
 for(const [over,code] of [
  [{raw:'{bad'},'INVALID_DIRECTORY'],
  [{raw:JSON.stringify({data:rows}),snapshotAt:last},'STALE_DIRECTORY'],
  [{raw:JSON.stringify({data:rows}),snapshotAt:'2026-12-26T15:00:00Z'},'INPUT_UNVERIFIABLE'],
  [{raw:JSON.stringify({data:rows}),snapshotAt:'2026-12-25 12:00:00'},'INPUT_UNVERIFIABLE'],
  [{raw:JSON.stringify({data:rows}),source:'official-export'},'INPUT_UNVERIFIABLE'],
  [{raw:JSON.stringify({generatedAt:'2026-12-20T11:00:00Z',data:rows}),source:'official-export',snapshotAt:''},'STALE_DIRECTORY'],
  [{raw:JSON.stringify({generatedAt:at,data:rows}),source:'official-export',snapshotAt:last},'INPUT_UNVERIFIABLE'],
  [{raw:JSON.stringify({data:rows.map(({status,...r})=>r)})},'INPUT_UNVERIFIABLE'],
  [{raw:JSON.stringify({data:rows.slice(0,12)})},'INVALID_DIRECTORY'],
  [{raw:JSON.stringify({data:rows.map((r,i)=>({...r,api:'https://new-'+i+'.example.org/api.php/provide/vod'}))})},'EXCESSIVE_CHANGE']
 ]){
  await assert.rejects(importDirectory({...base,...over}),e=>e.code===code);
  await f.unchanged();
 }
});
test('no default machine request; workflow failure is explicitly not_updated, status handled separately',async t=>{
 const f=await fixture(t),output=path.join(f.dir,'out'),summary=path.join(f.dir,'summary'),lines=[];
 await assert.rejects(refreshDirectory({outputRoot:f.dir,now}),e=>e.code==='ACCESS_BLOCKED');
 const logger={log:(...x)=>lines.push(x.join(' ')),error:(...x)=>lines.push(x.join(' '))};
 const result=await runImport({reportedFailure:'HTTP_ERROR',outputRoot:f.dir,now,logger,outputFile:output,summaryFile:summary});
 assert.deepEqual(result,{result:'not_updated',code:'HTTP_ERROR'});
 assert.match(await fs.readFile(output,'utf8'),/catalog_result=not_updated\nincident_code=HTTP_ERROR/);
 assert.match(await fs.readFile(summary,'utf8'),/Catalog NOT updated/);
 assert.doesNotMatch(lines.join('\n'),/CATALOG_CANDIDATE/);
 await f.unchanged();
});
test('dispatch projection is bounded official metadata, no arbitrary credential or raw free-form fields',async t=>{
 const f=await fixture(t),raw=JSON.stringify({generatedAt:at,privateNote:'DO_NOT_COPY',data:[...rows,{name:'mock unsafe',api:'https://secret:private@fixture.example.org/vod',status:'ok',token:'DO_NOT_COPY'}]});
 const s=projectSubmission(raw);assert.doesNotMatch(s,/DO_NOT_COPY|secret:private/);assert.equal(JSON.parse(s).data.length,61);
 const p=path.join(f.dir,'input.json');await fs.writeFile(p,raw);
 const i=await makeSubmission({inputPath:p,source:'official-export'});assert.equal(i.failure_code,'');assert.equal(i.catalog_json,s);
 await fs.writeFile(p,'not a JSON file');const bad=await makeSubmission({inputPath:p,source:'browser-live',snapshotAt:at});assert.equal(bad.failure_code,'INVALID_DIRECTORY');assert.equal(bad.catalog_json,'');
});
test('identical incident dedup, independent failures, resolution, and recurring same type get stable distinct IDs',()=>{
 const one=transitionStatus(seed,'input','NETWORK_ERROR',now);
 assert.equal(one.changed,true);assert.equal(one.state.events.length,2);
 const repeat=transitionStatus(one.state,'input','NETWORK_ERROR',now+1000);
 assert.equal(repeat.changed,false);assert.deepEqual(repeat.state,one.state);
 const pub=transitionStatus(one.state,'publication','CANDIDATE_REVIEW_FAILED',now+2000);
 assert.equal(pub.state.events.filter(e=>e.closedAt===null).length,3);
 const end=transitionStatus(pub.state,'input',null,now+3000);
 assert.equal(end.state.events.find(e=>e.id===one.incidentId).closedAt,new Date(now+3000).toISOString());
 assert.equal(end.state.events.find(e=>e.scope==='automatic').closedAt,null);
 const again=transitionStatus(end.state,'input','NETWORK_ERROR',now+4000);
 assert.notEqual(again.incidentId,one.incidentId);
 assert.deepEqual(normalizeStatus({...again.state,sensitive:'NO'}),again.state);
 assert.throws(()=>transitionStatus(seed,'input','https://not-an-error',now));
});
test('status writer only touches fixed branch/path once per transition; identical failure makes no write',async()=>{
 let state=seed,gets=0,puts=0;
 const fetchImpl=async(url,o)=>{
  assert.equal(o.redirect,'error');assert.equal(o.headers.Authorization,'Bearer fixture-token');
  if(!o.method){gets++;assert.equal(url,'https://api.github.com/repos/'+STATUS_REPOSITORY+'/contents/'+STATUS_PATH+'?ref='+STATUS_BRANCH);
   return Response.json({sha:'a'.repeat(40),encoding:'base64',content:Buffer.from(JSON.stringify(state)).toString('base64')});}
  puts++;assert.equal(o.method,'PUT');assert.equal(url,'https://api.github.com/repos/'+STATUS_REPOSITORY+'/contents/'+STATUS_PATH);
  const body=JSON.parse(o.body);assert.equal(body.branch,STATUS_BRANCH);assert.equal(body.sha,'a'.repeat(40));
  state=JSON.parse(Buffer.from(body.content,'base64').toString('utf8'));assert.doesNotMatch(JSON.stringify(state),/https?:|fixture-token/);
  return Response.json({ok:true});
 };
 await publishStatus({scope:'input',code:'HTTP_ERROR',token:'fixture-token',fetchImpl,now});
 await publishStatus({scope:'input',code:'HTTP_ERROR',token:'fixture-token',fetchImpl,now:now+1000});
 assert.equal(puts,1);assert.equal(gets,3,'first update is read back; identical repeat only reads');
 await publishStatus({scope:'input',code:null,token:'fixture-token',fetchImpl,now:now+2000});
 assert.equal(puts,2);
 await assert.rejects(publishStatus({scope:'automatic',code:null,token:'fixture-token',fetchImpl,now}),/Invalid status publisher/);
});
test('Pages status endpoint requires existing auth, has no proxy args, only fixed read, no credential forwarding',async()=>{
 const old=globalThis.fetch;let calls=0;
 globalThis.fetch=async(url,o)=>{calls++;assert.equal(url,STATUS_RAW);assert.equal(o.redirect,'error');assert.equal(o.headers.Accept,'application/json');assert.equal(o.headers.Authorization,undefined);assert.equal(o.cf.cacheTtl,60);return Response.json({...seed,secret:'discard'});};
 try{
  const endpoint='https://site.example.org/source-directory-status',env={PASSWORD:'fixture-secret'};
  let r=await onRequestGet({request:new Request(endpoint),env});assert.equal(r.status,401);assert.equal(calls,0);
  r=await onRequestGet({request:new Request(endpoint+'?url=https://random.example.org'),env});assert.equal(r.status,400);assert.equal(calls,0);
  const hash=createHash('sha256').update(env.PASSWORD).digest('hex');
  r=await onRequestGet({request:new Request(endpoint,{headers:{'X-LibreTV-Auth':hash}}),env});
  assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control'),/no-store/);assert.deepEqual(await r.json(),{fresh:true,state:seed});
  assert.equal(calls,1);
  globalThis.fetch=async()=>new Response('unavailable',{status:503});
  r=await onRequestGet({request:new Request(endpoint,{headers:{'X-LibreTV-Auth':hash}}),env});
  assert.equal(r.status,503);assert.deepEqual(await r.json(),{fresh:false,code:'STATUS_UNAVAILABLE'});
 }finally{globalThis.fetch=old;}
 await assert.rejects(readPublishedStatus(async()=>new Response('x'.repeat(32769))),/oversized/);
});
test('PWA never caches live status or static fallback, while precaching new display assets',async()=>{
 const src=await fs.readFile(new URL('../service-worker.js',import.meta.url),'utf8');
 const context={self:{addEventListener(){},location:{origin:'https://site.example.org'}},URL};
 vm.runInNewContext(src+'\nself.check=isNetworkOnlyRequest;',context);
 for(const url of ['/source-directory-status','/data/source-directory-status.json'])
  assert.equal(context.self.check({url:'https://site.example.org'+url,destination:''}),true);
 assert.match(src,/source-directory-status\.js\?v=20261226incident1/);
 const html=await fs.readFile(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/id="ltDirectoryState"[^>]* hidden/);
 assert.match(html,/source-directory-status\.css\?v=20261226incident1/);
});
