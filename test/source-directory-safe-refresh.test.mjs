import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import { refreshDirectory, runSyncCli } from '../scripts/sync-source-directory.mjs';

const upstream='https://www.ziyuanzu.com/api/v1/sources?limit=100';
const now=Date.parse('2026-12-26T10:34:00Z');
const savedDate='2026-10-17T02:36:56.687Z';
const feedPrefix='/* Generated source directory, not executable third-party rules. */\nwindow.LibreAutoSourcesData=';
const mockRows=n=>Array.from({length:n},(_,i)=>({
 name:'模拟源 '+i,api:'https://fixture-'+i+'.example.org/api.php/provide/vod',
 apiType:'json',status:'online',uptime:100,responseTime:50
}));
const previous={schema:1,upstream,generatedAt:savedDate,sourceCount:60,readyCount:39,reviewCount:21,
 excluded:{unsafe:0,invalid:0,duplicates:0},entries:Array.from({length:60},(_,i)=>({
 id:'auto_'+createHash('sha256').update(mockRows(60)[i].api).digest('hex').slice(0,14),name:'旧模拟源 '+i,
 api:mockRows(60)[i].api,mode:i<39?'ready':'review'
 }))};
async function fixture(t){
 const parent=path.resolve(os.tmpdir()),dir=await fs.mkdtemp(path.join(parent,'libretv-directory-test-'));
 t.after(async()=>{assert.equal(path.dirname(path.resolve(dir)),parent);assert(path.basename(dir).startsWith('libretv-directory-test-'));await fs.rm(dir,{recursive:true,force:true});});
 const json=path.join(dir,'data','auto-source-directory.json'),feed=path.join(dir,'js','auto-source-feed.js');
 await fs.mkdir(path.dirname(json));await fs.mkdir(path.dirname(feed));
 await fs.writeFile(json,JSON.stringify(previous,null,2)+'\n');
 await fs.writeFile(feed,feedPrefix+JSON.stringify(previous)+';\n');
 const manual=path.join(dir,'manual-state.json');
 await fs.writeFile(manual,'{"manual":"keep"}');
 const files=[json,feed,manual],original=await Promise.all(files.map(f=>fs.readFile(f)));
 const unchanged=async()=>{for(let i=0;i<files.length;i++)assert.deepEqual(await fs.readFile(files[i]),original[i]);};
 return {dir,json,feed,manual,files,original,unchanged};
}

async function assertFailure(t,response,expectedCode){
 const f=await fixture(t);let count=0;
 await assert.rejects(refreshDirectory({outputRoot:f.dir,now,fetchImpl:async(url,opts)=>{
  count++;assert.equal(url,upstream);assert.equal(opts.redirect,'manual');assert.equal(opts.headers.accept,'application/json');
  return typeof response==='function'?response():response;
 }}),error=>error.code===expectedCode&&error.snapshot.generatedAt===savedDate);
 assert.equal(count,1,'blocked requests must not retry');
 await f.unchanged();
}
test('403 Cloudflare challenge and HTTP-200 challenge both fail closed without changing snapshot',async t=>{
 await assertFailure(t,new Response('<html>Just a moment...</html>',{status:403,headers:{'cf-mitigated':'challenge','content-type':'text/html'}}),'ACCESS_BLOCKED');
 await assertFailure(t,new Response('<html>Just a moment...</html>',{headers:{'cf-mitigated':'challenge','content-type':'text/html'}}),'ACCESS_BLOCKED');
});
test('auth and redirect responses require provider review; no redirect following or alternate URL',async t=>{
 await assertFailure(t,new Response('',{status:401}),'ACCESS_BLOCKED');
 await assertFailure(t,new Response('',{status:302,headers:{location:'https://other.example.org/login'}}),'REDIRECT_REVIEW');
});
test('429 Retry-After is reported without retries or false success',async t=>{
 const f=await fixture(t),logged=[],summaryFile=path.join(f.dir,'summary.md');let calls=0;
 const logger={error:(...x)=>logged.push(x.join(' ')),log:(...x)=>logged.push(x.join(' ')),warn:(...x)=>logged.push(x.join(' '))};
 const code=await runSyncCli({logger,summaryFile,outputRoot:f.dir,now,fetchImpl:async()=>{calls++;return new Response('',{status:429,headers:{'retry-after':'7200'}});}});
 assert.equal(code,1);assert.equal(calls,1);
 assert.match(logged.join('\n'),/SYNC_FAILED RATE_LIMITED/);
 assert.ok(logged.join('\n').includes(new Date(now+7200000).toISOString()));
 assert.match(await fs.readFile(summaryFile,'utf8'),/Directory refresh not completed/);
 assert.match(await fs.readFile(summaryFile,'utf8'),/60 records \(39 ready, 21 review\)/);
 await f.unchanged();
});
test('blocked CLI returns nonzero, records actual prior date and does not report success',async t=>{
 const f=await fixture(t),logged=[],summaryFile=path.join(f.dir,'summary.md');
 const logger={error:(...x)=>logged.push(x.join(' ')),log:(...x)=>logged.push(x.join(' ')),warn:()=>{}};
 const code=await runSyncCli({logger,summaryFile,outputRoot:f.dir,now,fetchImpl:async()=>new Response('mock-response-body-do-not-print',{status:403})});
 assert.equal(code,1);
 assert.match(logged.join('\n'),/SYNC_BLOCKED ACCESS_BLOCKED/);
 assert.doesNotMatch(logged.join('\n'),/SYNC_RESULT|mock-response-body-do-not-print/);
 assert.ok((await fs.readFile(summaryFile,'utf8')).includes(savedDate));
 await f.unchanged();
});
test('non-JSON, malformed JSON, timeout, oversized or incomplete catalog never replace last known files',async t=>{
 await assertFailure(t,new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),'NON_JSON');
 await assertFailure(t,new Response('{broken',{headers:{'content-type':'application/json'}}),'INVALID_DIRECTORY');
 await assertFailure(t,()=>{throw Error('mock timeout')},'NETWORK_ERROR');
 await assertFailure(t,new Response('',{status:500}),'HTTP_ERROR');
 await assertFailure(t,new Response('x'.repeat(2*1024*1024+1),{headers:{'content-type':'application/json'}}),'INVALID_DIRECTORY');
 await assertFailure(t,Response.json({data:mockRows(5)}),'INVALID_DIRECTORY');
 const shrink=mockRows(40).map((row,i)=>i<10?row:{...row,status:'offline'});
 await assertFailure(t,Response.json({data:shrink}),'INVALID_DIRECTORY');
});
test('corrupt or inconsistent saved files fail without contacting the directory',async t=>{
 const f=await fixture(t);
 await fs.writeFile(f.feed,feedPrefix+JSON.stringify({...previous,generatedAt:'2026-12-01T00:00:00Z'})+';\n');
 const changed=await fs.readFile(f.feed);let count=0;
 await assert.rejects(refreshDirectory({outputRoot:f.dir,now,fetchImpl:async()=>{count++;return Response.json({data:mockRows(65)});}}),e=>e.code==='SNAPSHOT_INVALID');
 assert.equal(count,0);assert.deepEqual(await fs.readFile(f.json),f.original[0]);assert.deepEqual(await fs.readFile(f.feed),changed);
});
test('authorized normal JSON builds only the reviewable pair, preserves manual files, filters invalid and adult records',async t=>{
 const f=await fixture(t),rows=mockRows(65);
 rows.push({name:'重复',api:rows[0].api,apiType:'json',status:'online'});
 rows.push({name:'成人专用测试',api:'https://unsafe.example.org/api.php/provide/vod',status:'online'});
 rows.push({name:'非法凭据示例',api:'https://mock:mock@identity.example.org/api.php/provide/vod',status:'online'});
 const result=await refreshDirectory({outputRoot:f.dir,now,fetchImpl:async()=>Response.json({data:rows})});
 assert.equal(result.safe,65);assert.equal(result.ready,65);assert.equal(result.excluded.duplicates,1);
 assert.equal(result.excluded.unsafe,1);assert.equal(result.excluded.invalid,1);
 const data=JSON.parse(await fs.readFile(f.json,'utf8'));
 const feed=(await fs.readFile(f.feed,'utf8')).trim();
 assert.deepEqual(data,JSON.parse(feed.slice(feedPrefix.length,-1)));
 assert.equal(data.generatedAt,new Date(now).toISOString());
 assert.deepEqual(await fs.readFile(f.manual),f.original[2]);
 assert.deepEqual(await fs.readdir(path.dirname(f.json)),['auto-source-directory.json']);
 assert.deepEqual(await fs.readdir(path.dirname(f.feed)),['auto-source-feed.js']);
});
test('source library notice distinguishes stale, fresh and absent snapshots without changing source pools',async()=>{
 const raw=await fs.readFile(new URL('../js/browse-live.js',import.meta.url),'utf8');
 const anchor="  document.addEventListener('DOMContentLoaded',start);";
 assert.ok(raw.includes(anchor));
 const window={};
 vm.runInNewContext(raw.replace(anchor,'window.notice=autoDirectoryNotice;'),{window,document:{addEventListener(){}}});
 assert.match(window.notice(previous,now),/60 条登记记录.*快照已超过7天.*不能代表当前可用性/);
 assert.match(window.notice({...previous,generatedAt:new Date(now).toISOString()},now),/并非实时播放验收/);
 assert.match(window.notice(null,now),/快照时间不可读/);
});
test('schedule stays paused with an explicit manual workflow and a failure guard',async()=>{
 const yml=await fs.readFile(new URL('../.github/workflows/auto-source-directory.yml',import.meta.url),'utf8');
 assert.doesNotMatch(yml,/^\s*schedule:/m);
 assert.match(yml,/^\s*workflow_dispatch:/m);
 assert.match(yml,/Verify retained snapshot on failed refresh/);
 assert.match(yml,/git diff --exit-code -- data\/auto-source-directory\.json js\/auto-source-feed\.js/);
 assert.match(yml,/continue-on-error:\s*true # outcome remains failure/);
 assert.match(yml,/CATALOG_NOT_UPDATED|catalog_result == 'not_updated'/);
 assert.match(yml,/--workflow-event/);
 assert.doesNotMatch(yml,/run:\s*node scripts\/sync-source-directory\.mjs\s*$/m);
});

test('saved directory and feed describe the same reviewed manual snapshot', async()=>{
 const root=new URL('../',import.meta.url);
 const catalog=JSON.parse(await fs.readFile(new URL('data/auto-source-directory.json',root),'utf8'));
 const code=await fs.readFile(new URL('js/auto-source-feed.js',root),'utf8');
 const sandbox={window:{}};vm.runInNewContext(code,sandbox);
 assert.deepEqual(JSON.parse(JSON.stringify(sandbox.window.LibreAutoSourcesData)),catalog);
 assert.ok(Number.isFinite(Date.parse(catalog.generatedAt)));
 assert.equal(catalog.entries.length,catalog.sourceCount);
 assert.equal(new Set(catalog.entries.map(e=>e.id)).size,catalog.sourceCount);
 assert.equal(catalog.entries.filter(e=>e.mode==='ready').length,catalog.readyCount);
 assert.equal(catalog.entries.filter(e=>e.mode==='review').length,catalog.reviewCount);
 assert.equal(catalog.readyCount+catalog.reviewCount,catalog.sourceCount);
 assert.ok(catalog.entries.every(e=>e.mode!=='ready'||e.status==='online'));
 if(catalog.generatedAt==='2026-12-26T10:54:16.157Z'){
   assert.deepEqual([catalog.sourceCount,catalog.readyCount,catalog.reviewCount],[60,38,22]);
   assert.equal(catalog.excluded.unsafe,17);
   const demoted=catalog.entries.find(e=>e.id==='auto_006b21cf164dee');
   assert.ok(demoted);assert.equal(demoted.mode,'review');assert.equal(demoted.reason,'catalog_pending');
 }
 const workflow=await fs.readFile(new URL('.github/workflows/auto-source-directory.yml',root),'utf8');
 assert.match(workflow,/^\s+workflow_dispatch:/m);assert.doesNotMatch(workflow,/^\s+schedule:/m);
 for(const name of ['index.html','player.html']){
   assert.match(await fs.readFile(new URL(name,root),'utf8'),/js\/auto-source-feed\.js\?v=20261226manualdirectory1/);
 }
});
