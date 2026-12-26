import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
const origin='https://libretv.example';
const rows=(name,id='mock')=>[{vod_id:id,vod_name:name,type_name:'纪录片'}];

function harness({custom=[],selected=['normal'],extraSites={}}={}){
  const storage=new Map([['selectedAPIs',JSON.stringify(selected)],['customAPIs',JSON.stringify(custom)]]);
  const sites={normal:{name:'普通源',api:'https://normal.example/vod'},
    other:{name:'另一个正常源',api:'https://other.example/vod',globalSearch:true},
    blocked:{name:'停用源',api:'https://disabled.example/vod',searchable:false},...extraSites};
  const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v))};
  const window={location:{origin},API_SITES:sites,DEFAULT_SELECTED_APIS:['normal'],localStorage,
    getCustomApiInfo:i=>custom[Number(i)],extendAPISites:x=>Object.assign(sites,x),
    ProxyAuth:{addAuthToProxyUrl:async url=>url},ensurePasswordProtection(){},document:{}};
  const calls=[],context={window,localStorage,API_SITES:sites,DEFAULT_SELECTED_APIS:['normal'],
    getCustomApiInfo:window.getCustomApiInfo,URL,AbortController,console,setTimeout,clearTimeout,
    normalizeImageUrl:value=>value||'',PROXY_URL:'/proxy/',
    API_CONFIG:{search:{headers:{},path:'?ac=videolist&wd=',pagePath:'?ac=videolist&wd={query}&pg={page}',maxPages:50}}};
  for(const file of ['js/cctv-source.js','js/content-policy.js','js/search.js'])vm.runInNewContext(source(file),context);
  context.fetch=async(input,options)=>{
    const raw=String(input),url=new URL(raw.startsWith('/proxy/')?decodeURIComponent(raw.slice(7)):raw);
    calls.push({url,signal:options.signal});
    const query=url.searchParams.get('wd');
    return Response.json({list:query?rows(query):[],pagecount:1});
  };
  return {context,window,sites,calls,storage,localStorage};
}
test('global opt-out preserves shared catalog pool and blocks duplicate endpoint aliases',()=>{
  const h=harness({selected:['cctv_official','normal'],custom:[
    {name:'央视别名',url:origin+'/cctv-vod/?unused=1'},
    {name:'自定义正常源',url:'https://custom.example/vod'}
  ],extraSites:{excluded:{name:'独立搜索源',api:'https://separate.example/vod',globalSearch:false},
    duplicate:{name:'重复普通源',api:'https://normal.example/vod'}}});
  const pol=h.window.LibreContentPolicy;
  assert.equal(h.sites.cctv_official.searchable,true);
  assert.equal(h.sites.cctv_official.globalSearch,false);
  assert.deepEqual(Array.from(pol.globalSearchSourceIds(true)),['custom_1','normal','other']);
  assert.deepEqual(Array.from(pol.safeSourceIds(true)),['custom_0','custom_1','cctv_official','normal','other','excluded']);
  assert.deepEqual(JSON.parse(h.storage.get('selectedAPIs')),['cctv_official','normal']);
});
test('actual homepage dispatcher sends ordinary requests only and reports the correct progress total',async()=>{
  const {context,window,calls}=harness({selected:['cctv_official','normal']});
  const el={searchInput:{value:'模拟关键词'}},cls={add(){},remove(){}};
  context.document={getElementById:id=>el[id]||(el[id]={classList:cls}),title:''};
  window.history={pushState(){}};
  const progress=[],history=[];
  Object.assign(context,{getSearchableApiIds:ids=>ids,showToast(){throw Error('unexpected toast');},showLoading(){},hideLoading(){},
    saveSearchHistory:q=>history.push(q),filterYellowContentResults:items=>items,
    LibreExperience:{groupResults:items=>items.map(i=>[i])},
    renderSearchResults:(q,results,completed,total)=>progress.push({q,completed,total,results})});
  const app=source('js/app.js'),begin=app.indexOf('async function search()'),end=app.indexOf('function cancelActiveSearch()',begin);
  assert.ok(begin>=0&&end>begin);
  vm.runInNewContext('let activeSearchRequest=0,activeSearchController=null,currentSearchResults=[],currentSearchGroups=[];\n'+app.slice(begin,end),context);
  await context.search();
  assert.deepEqual(calls.map(r=>r.url.hostname).sort(),['normal.example','other.example']);
  assert(calls.every(r=>r.url.searchParams.get('wd')==='模拟关键词'));
  assert.equal(progress.at(-1).completed,2);
  assert.equal(progress.at(-1).total,2);
  assert.equal(progress.at(-1).results.length,2);
  assert.deepEqual(history,['模拟关键词']);
});
function element(tag='div'){
  return {tagName:tag.toUpperCase(),children:[],value:'',textContent:'',hidden:false,disabled:false,events:{},
    classList:{remove(){},add(){},contains(){return true;}},
    appendChild(child){this.children.push(child);return child;},append(...children){this.children.push(...children);},
    replaceChildren(...children){this.children=[...children];},addEventListener(type,fn){this.events[type]=fn;}};
}
function browseHarness(){
  const h=harness(),elements=new Map();
  const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)};
  const document={getElementById:get,createElement:element,addEventListener(){}},details=[];
  Object.assign(h.context,{document,createImagePlaceholder:()=>'',filterYellowContentResults:items=>items,
    showDetails:(id,name,sourceId)=>details.push({id,name,sourceId})});
  h.window.document=document;
  vm.runInNewContext(source('js/catalog-adapter.js'),h.context);
  const anchor="  document.addEventListener('DOMContentLoaded',start);",script=source('js/browse-live.js');
  assert.ok(script.includes(anchor));
  vm.runInNewContext(script.replace(anchor,'window.__browse={state,searchCctv,restoreCctvDirectory,loadCategories,cancelCctvSearch,syncCctvSearchControls};'),h.context);
  const ctl=h.window.__browse;
  ctl.state.source='cctv_official';ctl.state.typeId='work:documentary';ctl.state.category='纪录片';ctl.state.page=2;
  ctl.syncCctvSearchControls();
  return {...h,get,ctl,details};
}
test('CCTV search uses same origin, filters titles/adult rows, and restores category and page',async()=>{
  const {context,calls,get,ctl,details}=browseHarness();
  context.fetch=async(input,options)=>{
    const url=new URL(input);calls.push({url,signal:options.signal});
    if(url.searchParams.get('wd'))return Response.json({list:[
      ...rows('模拟自然节目 A','1'),...rows('不相关','2'),...rows('模拟自然节目 B','1'),
      {vod_id:'3',vod_name:'模拟自然节目',type_name:'伦理片'}],pagecount:1});
    if(url.searchParams.get('ac')==='list')return Response.json({class:[{type_id:'work:documentary',type_pid:0,type_name:'纪录片'}]});
    return Response.json({list:rows('目录模拟节目'),pagecount:3});
  };
  get('ltCctvSearchInput').value='模拟自然节目';
  await ctl.searchCctv();
  assert.equal(calls.length,1);assert.equal(calls[0].url.origin,origin);
  assert.equal(calls[0].url.pathname,'/cctv-vod');assert.equal(calls[0].url.searchParams.get('wd'),'模拟自然节目');
  assert.equal(get('ltBrowseCats').hidden,true);assert.equal(get('ltBrowsePaging').hidden,true);
  assert.equal(get('ltBrowseCards').children.length,1);assert.match(get('ltBrowseStatus').textContent,/1 条匹配结果/);
  get('ltBrowseCards').children[0].events.click();
  assert.deepEqual(details,[{id:'1',name:'模拟自然节目 A',sourceId:'cctv_official'}]);
  await ctl.restoreCctvDirectory();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ctl.state.typeId,'work:documentary');assert.equal(ctl.state.page,2);
  assert.equal(get('ltBrowsePaging').hidden,false);assert.equal(get('ltCctvSearchInput').value,'');
  assert.equal(calls.at(-1).url.searchParams.get('t'),'work:documentary');
  assert.equal(calls.at(-1).url.searchParams.get('pg'),'2');
});
test('new keyword, clear and source change isolate stale search results',async()=>{
  const {context,calls,get,ctl}=browseHarness(),pending=new Map();
  context.fetch=(input,options)=>{
    const url=new URL(input);calls.push({url,signal:options.signal});
    const query=url.searchParams.get('wd');
    if(query)return new Promise(resolve=>pending.set(query,resolve));
    if(url.searchParams.get('ac')==='list')return Promise.resolve(Response.json({class:[]}));
    return Promise.resolve(Response.json({list:rows('目录模拟节目'),pagecount:1}));
  };
  get('ltCctvSearchInput').value='旧模拟';const old=ctl.searchCctv();
  get('ltCctvSearchInput').value='新模拟';const fresh=ctl.searchCctv();
  assert.equal(calls[0].signal.aborted,true);
  pending.get('新模拟')(Response.json({list:rows('新模拟'),pagecount:1}));await fresh;
  pending.get('旧模拟')(Response.json({list:rows('旧模拟'),pagecount:1}));await old;
  assert.match(get('ltBrowseCards').children[0].children[1].textContent,/新模拟/);
  get('ltCctvSearchInput').value='待清除';const clearing=ctl.searchCctv();
  await ctl.restoreCctvDirectory();
  assert.equal(calls.find(r=>r.url.searchParams.get('wd')==='待清除').signal.aborted,true);
  pending.get('待清除')(Response.json({list:rows('待清除'),pagecount:1}));await clearing;
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(get('ltBrowseCards').children[0].children[1].textContent,/目录模拟节目/);
  get('ltCctvSearchInput').value='待切换';const switching=ctl.searchCctv();
  ctl.cancelCctvSearch();ctl.state.source='normal';ctl.syncCctvSearchControls();
  assert.equal(calls.at(-1).signal.aborted,true);
  pending.get('待切换')(Response.json({list:rows('待切换'),pagecount:1}));await switching;
  assert.equal(get('ltCctvSearchForm').hidden,true);
  const count=calls.length;
  get('ltCctvSearchInput').value='禁止跨源';await ctl.searchCctv();
  assert.equal(calls.length,count);
});
test('CCTV empty and failed searches differ, and password protection prevents requests',async()=>{
  const {context,window,calls,get,ctl}=browseHarness();
  context.fetch=async(input,options)=>{
    calls.push({url:new URL(input),signal:options.signal});
    return calls.length===1?Response.json({list:[]}):new Response('',{status:503});
  };
  get('ltCctvSearchInput').value='无匹配';await ctl.searchCctv();
  assert.match(get('ltBrowseStatus').textContent,/0 条匹配结果/);
  get('ltCctvSearchInput').value='模拟失败';await ctl.searchCctv();
  assert.match(get('ltBrowseStatus').textContent,/请求未成功/);
  window.ensurePasswordProtection=()=>{throw Error('verification required');};
  get('ltCctvSearchInput').value='未授权';await ctl.searchCctv();
  assert.equal(calls.length,2);
});
test('versioned assets agree across home, player and service worker',()=>{
  const home=source('index.html'),player=source('player.html'),worker=source('service-worker.js');
  for(const path of ['css/browse-live.css','js/cctv-source.js','js/content-policy.js','js/app.js','js/browse-live.js']){
    const url=path+'?v='+(path==='js/browse-live.js'?'20261226directorysafe1':'20261226cctvsearch1');
    assert.ok(home.includes(url),url);assert.ok(worker.includes('/'+url),url);
  }
  for(const path of ['js/cctv-source.js','js/content-policy.js'])assert.ok(player.includes(path+'?v=20261226cctvsearch1'));
  assert.match(worker,/pathname\.startsWith\('\/cctv-vod'\)/);
});
