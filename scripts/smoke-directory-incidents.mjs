// Real Edge/browser test of the existing login and directory notice. All upstream/media requests blocked.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash,randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {transitionStatus} from './directory-status.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.LIBRETV_PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const fixturePassword=randomBytes(16).toString('hex'),hash=createHash('sha256').update(fixturePassword).digest('hex');
const seed=JSON.parse(await readFile(path.join(root,'data','source-directory-status.json'),'utf8'));
let state=seed,statusAvailable=true,statusRequests=0,unauthorizedRequests=0;
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.txt':'text/plain'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(u.pathname==='/source-directory-status'){
   statusRequests++;
   if(req.headers['x-libretv-auth']!==hash){unauthorizedRequests++;res.writeHead(401);res.end();return;}
   res.writeHead(statusAvailable?200:503,{'content-type':'application/json','cache-control':'no-store'});
   res.end(JSON.stringify(statusAvailable?{fresh:true,state}:{fresh:false,code:'STATUS_UNAVAILABLE'}));return;
  }
  const name=u.pathname==='/'?'index.html':decodeURIComponent(u.pathname.slice(1));
  if(!/^(?:index\.html|manifest\.json|VERSION\.txt|service-worker\.js|data\/source-directory-status\.json|(?:css|js|libs|image)\/[^/].*)$/.test(name))throw Error('not a public test asset');
  const file=path.resolve(root,name);if(!file.startsWith(path.resolve(root)+path.sep))throw Error('outside root');
  let body=await readFile(file);if(name==='index.html')body=body.toString('utf8').replaceAll('{{PASSWORD}}',hash);
  res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.LIBRETV_BROWSER_CHANNEL?{channel:process.env.LIBRETV_BROWSER_CHANNEL}:{})});
 const json=r=>r.fulfill({status:200,contentType:'application/json',body:'{"items":[],"list":[],"data":[]}'});
 async function context(viewport){
  const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
  await ctx.route('**/*',async r=>{
   const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
   if(u.pathname==='/source-directory-status')return r.continue();
   if(/^\/(?:$|(?:css|js|libs|image)\/|data\/source-directory-status\.json$|manifest\.json$|VERSION\.txt$|service-worker\.js$)/.test(u.pathname))return r.continue();
   return json(r); // No provider/movie/media traffic.
  });
  return ctx;
 }
 async function open(ctx){
  const page=await ctx.newPage();
  const before=statusRequests;await page.goto(base+'/?view=sources',{waitUntil:'domcontentloaded'});
  page.setDefaultTimeout(10000);
  await page.evaluate(()=>{try{window.ensurePasswordProtection()}catch{}});
  if(await page.locator('#passwordInput').isVisible()){
   assert.equal(statusRequests,before,'status must not be fetched while login is locked');
   assert.equal(await page.locator('#ltDirectoryState').isVisible(),false);
   await page.locator('#passwordInput').fill(fixturePassword);
   await page.locator('#passwordSubmitBtn').click();
   await page.locator('#passwordModal').waitFor({state:'hidden'});
  }
  if(await page.locator('#acceptDisclaimerBtn').isVisible())await page.locator('#acceptDisclaimerBtn').click();
  await page.locator('#ltDirectoryState').waitFor({state:'visible'});
  return page;
 }
 async function reload(page){
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#ltDirectoryState').waitFor({state:'visible'});
 }
 const notice=p=>p.locator('#ltDirectoryAlerts .lt-directory-alert');
 const close=async p=>{
  await notice(p).getByRole('button',{name:'关闭此条目录提醒'}).click();
 };
 const a=await context({width:393,height:852}),pa=await open(a);
 assert.equal(await notice(pa).count(),1);assert.match(await notice(pa).innerText(),/自动片源目录更新已暂停/);
 await close(pa);assert.equal(await notice(pa).count(),0);
 await reload(pa);assert.equal(await notice(pa).count(),0,'same incident not shown after reload');
 await pa.close();const re=await open(a);assert.equal(await notice(re).count(),0,'same browser new page remains dismissed');
 assert.match(await re.locator('#ltDirectoryStatusSummary').innerText(),/已保存目录/);
 const t=Date.parse(seed.updatedAt)+3600000;
 let newOne=transitionStatus(state,'input','NETWORK_ERROR',t);state=newOne.state;
 await reload(re);assert.equal(await notice(re).getAttribute('data-incident-id'),newOne.incidentId);
 await close(re);assert.equal(await notice(re).count(),0);
 state=transitionStatus(state,'input','NETWORK_ERROR',t+1000).state;await reload(re);assert.equal(await notice(re).count(),0);
 const b=await context({width:1280,height:900}),pb=await open(b);
 assert.equal(await notice(pb).getAttribute('data-incident-id'),newOne.incidentId,'device B has independent dismissals');
 await close(pb);assert.equal(await notice(pb).getAttribute('data-incident-id'),'automatic-1');
 await close(pb);await reload(pb);assert.equal(await notice(pb).count(),0);
 state=transitionStatus(state,'input',null,t+2000).state;await reload(re);assert.equal(await notice(re).count(),0);
 await re.locator('#ltDirectoryStatusSummary').click();assert.match(await re.locator('#ltDirectoryStatusHistory').innerText(),/已结束/);
 const next=transitionStatus(state,'input','NETWORK_ERROR',t+3000);state=next.state;
 await reload(re);assert.notEqual(next.incidentId,newOne.incidentId);assert.equal(await notice(re).getAttribute('data-incident-id'),next.incidentId);await close(re);
 statusAvailable=false;
 await reload(re);assert.equal(await notice(re).count(),0);assert.match(await re.locator('#ltDirectoryStatusSummary').innerText(),/暂不可读取/);
 const c=await context({width:393,height:852}),pc=await open(c);
 assert.match(await pc.locator('#ltDirectoryStatusSummary').innerText(),/暂不可读取/);assert.equal(await notice(pc).getAttribute('data-incident-id'),'automatic-1');
 assert.equal(unauthorizedRequests,0);
 console.log('393px + 1280px real browser: existing login, one in-flow alert, close/reload/reopen, independent devices, repeat dedup, recovery history, new incident, unavailable status/fallback OK; no provider/media requests');
 await c.close();await b.close();await a.close();
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
