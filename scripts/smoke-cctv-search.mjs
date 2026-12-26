// Real-browser acceptance against an isolated local copy of the site; all data are mock.
// Usage: LIBRETV_PLAYWRIGHT_MODULE=path/to/playwright node scripts/smoke-cctv-search.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';

const require=createRequire(import.meta.url);
const { chromium }=require(process.env.LIBRETV_PLAYWRIGHT_MODULE||'playwright');
const root=fileURLToPath(new URL('../',import.meta.url));
const fixturePassword=randomBytes(16).toString('hex');
const fixtureHash=createHash('sha256').update(fixturePassword).digest('hex');
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.png':'image/png','.txt':'text/plain'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    const name=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1));
    if(!/^(?:index\.html|manifest\.json|VERSION\.txt|service-worker\.js|(?:css|js|libs|image)\/[^/].*)$/.test(name))throw Error('not a public test asset');
    const file=path.resolve(root,name);
    if(!file.startsWith(path.resolve(root)+path.sep))throw Error('outside test root');
    let body=await readFile(file);
    // Only the isolated loopback server gets a throwaway password. Exercise the
    // real login UI; never read or change a deployment's credentials.
    if(name==='index.html')body=body.toString('utf8').replaceAll('{{PASSWORD}}',fixtureHash);
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
    res.end(body);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local='http://127.0.0.1:'+server.address().port;
const base=local;
const baseOrigin=new URL(base).origin;
const json=(route,payload)=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});
const row=(name,id)=>({vod_id:id,vod_name:name,type_name:'纪录片',vod_year:'2026'});
const klass=[{type_id:'work:documentary',type_pid:0,type_name:'纪录片'}];
let browser;
try{
  const launch={headless:true};
  if(process.env.LIBRETV_BROWSER_CHANNEL)launch.channel=process.env.LIBRETV_BROWSER_CHANNEL;
  browser=await chromium.launch(launch);
  for(const viewport of [{width:1280,height:900},{width:393,height:852}]){
    const ctx=await browser.newContext({viewport,serviceWorkers:'block'});
    try{
      const page=await ctx.newPage(),calls=[],errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await ctx.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin!==baseOrigin)return route.abort();
        if(u.pathname==='/cctv-vod'){
          const q=u.searchParams.get('wd');
          calls.push({kind:'cctv',q,ac:u.searchParams.get('ac'),page:u.searchParams.get('pg'),type:u.searchParams.get('t')});
          if(q==='旧模拟'){await new Promise(resolve=>setTimeout(resolve,500));}
          try{
            if(q==='模拟失败')return await route.fulfill({status:503,body:''});
            if(q)return await json(route,{list:q==='无匹配'?[]:[row(q,'cctv-1'),row('不匹配标题','cctv-2')],pagecount:1});
            if(u.searchParams.get('ac')==='list')return await json(route,{class:klass});
            return await json(route,{list:[row('目录模拟节目','catalog-1')],pagecount:3});
          }catch{return;} // a test intentionally cancels delayed requests
        }
        if(u.pathname.startsWith('/proxy/')){
          const target=new URL(decodeURIComponent(u.pathname.slice(7)));
          const q=target.searchParams.get('wd');
          calls.push({kind:'ordinary',q,endpoint:target.origin+target.pathname});
          if(target.searchParams.get('ac')==='list')return json(route,{class:klass});
          return json(route,{list:[row(q||'其它来源目录模拟', 'mock-'+target.hostname)],pagecount:1});
        }
        if(u.pathname==='/hot-list')return json(route,{items:[],list:[],data:[]});
        if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/iqiyi-')||u.pathname.startsWith('/nexus-')||
           u.pathname.startsWith('/curated-')||u.pathname==='/poster-image')return json(route,{list:[],items:[],data:[]});
        return route.continue();
      });
      await page.goto(base+'/?view=sources',{waitUntil:'domcontentloaded'});
      page.setDefaultTimeout(10000);
      // A normal access check opens the existing login dialog if required.
      await page.evaluate(()=>{try{window.ensurePasswordProtection()}catch{}});
      const protectedSite=await page.evaluate(()=>window.isPasswordProtected());
      assert.equal(protectedSite,true,'loopback fixture must have an actual password');
      if(!await page.locator('#passwordInput').isVisible()){
        console.log('fixture login visibility:',await page.evaluate(()=>({
          modal:getComputedStyle(document.querySelector('#passwordModal')).display,
          form:getComputedStyle(document.querySelector('#passwordForm')).display,
          hasVerified:window.isPasswordVerified()
        })));
      }
      await page.locator('#passwordInput').fill(fixturePassword);
      await page.locator('#passwordSubmitBtn').click();
      await page.locator('#passwordModal').waitFor({state:'hidden'});
      if(await page.locator('#acceptDisclaimerBtn').isVisible())await page.locator('#acceptDisclaimerBtn').click();
      console.log('fixture login passed',viewport.width);
      await page.locator('#ltBrowseSource').waitFor({state:'visible'});
      const snapshot=await page.evaluate(()=>({date:window.LibreAutoSourcesData.generatedAt,count:window.LibreAutoSourcesData.sourceCount}));
      const notice=await page.locator('#ltAutoDirectoryNotice').innerText();
      assert.match(notice,/自动目录快照/);
      assert.ok(notice.includes(String(snapshot.count)+' 条登记记录'));
      if(Date.now()-Date.parse(snapshot.date)>=7*86400000)assert.match(notice,/快照已超过7天/);
      await page.locator('#ltBrowseSource').selectOption('cctv_official');
      console.log('selected CCTV',viewport.width);
      await page.locator('#ltCctvSearchForm').waitFor({state:'visible'});
      await page.waitForFunction(()=>document.querySelector('#ltBrowseCards').textContent.includes('目录模拟节目'));
      await page.locator('#ltBrowseCategory').selectOption('work:documentary');
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('第 1 / 3 页'));
      await page.locator('#ltNextPage').click();
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('第 2 / 3 页'));
      const input=page.locator('#ltCctvSearchInput');
      await input.fill('模拟央视节目');await input.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('1 条匹配结果'));
      assert.equal(await page.locator('#ltBrowseCards .lt-explore-card').count(),1);
      assert.equal(await page.locator('#ltBrowsePaging').isVisible(),false);
      assert.equal(calls.filter(c=>c.q==='模拟央视节目'&&c.kind==='cctv').length,1);
      assert.equal(calls.filter(c=>c.q==='模拟央视节目'&&c.kind==='ordinary').length,0);
      await input.fill('旧模拟');await input.press('Enter');
      await input.fill('新模拟');await input.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#ltBrowseCards').textContent.includes('新模拟'));
      await page.waitForTimeout(600);
      assert.match(await page.locator('#ltBrowseCards').innerText(),/新模拟/);
      assert.doesNotMatch(await page.locator('#ltBrowseCards').innerText(),/旧模拟/);
      await input.fill('无匹配');await input.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('0 条匹配结果'));
      await input.fill('模拟失败');await input.press('Enter');
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('请求未成功'));
      await page.locator('#ltCctvSearchClear').click();
      await page.waitForFunction(()=>document.querySelector('#ltBrowseStatus').textContent.includes('第 2 / 3 页'));
      assert.equal(await page.locator('#ltBrowseCategory').inputValue(),'work:documentary');
      assert.equal(await input.inputValue(),'');
      const ordinaryId=await page.evaluate(()=>window.LibreContentPolicy.globalSearchSourceIds(true).find(id=>!id.startsWith('custom_')));
      await page.locator('#ltBrowseSource').selectOption(ordinaryId);
      assert.equal(await page.locator('#ltCctvSearchForm').isVisible(),false);
      await page.locator('#ltBrowseSource').selectOption('cctv_official');
      const eligible=await page.evaluate(()=>window.LibreContentPolicy.globalSearchSourceIds(true).length);
      assert(eligible>0);
      assert.equal(await page.evaluate(()=>window.LibreContentPolicy.safeSourceIds(true).includes('cctv_official')),true);
      assert.equal(await page.evaluate(()=>window.LibreRankSources.available().includes('cctv_official')),true);
      await page.locator('#searchInput').fill('模拟全局节目');
      await page.getByRole('button',{name:'搜索按钮',exact:true}).click();
      await page.waitForFunction(n=>document.querySelector('#searchProgress').textContent.includes('已完成 '+n+' 个来源'),eligible);
      const global=calls.filter(c=>c.q==='模拟全局节目');
      assert.equal(global.filter(c=>c.kind==='cctv').length,0);
      assert.equal(global.filter(c=>c.kind==='ordinary').length,eligible);
      assert.equal(await page.locator('#ltExplore').isVisible(),false);
      const related=errors.filter(e=>/Cctv|ctvSearch|globalSearchSourceIds|ltBrowse/i.test(e));
      assert.deepEqual(related,[]);
      console.log(viewport.width+'px browser: CCTV 1 isolated request; global '+eligible+' ordinary requests, CCTV 0; race, clear, empty/error, category/page, ranks OK');
    }finally{await ctx.close();}
  }
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
