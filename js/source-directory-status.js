// This independent status panel never changes source pools, selection, playback or login.
(()=>{
 const keys={dismissed:'libretv.directory.dismissed.v1',cached:'libretv.directory.status.v1'};
 const messages={AUTO_ACCESS_PAUSED:'自动片源目录更新已暂停，尚无可靠且获准的自动下载入口；继续使用已保存目录。',
 ACCESS_BLOCKED:'目录获取被拒绝，已保留旧目录。',RATE_LIMITED:'目录获取受到限流，已保留旧目录。',
 REDIRECT_REVIEW:'目录获取地址变化，需核实；已保留旧目录。',HTTP_ERROR:'目录服务返回错误，已保留旧目录。',
 NETWORK_ERROR:'目录获取超时或网络异常，已保留旧目录。',NON_JSON:'目录响应格式异常，已保留旧目录。',
 INVALID_DIRECTORY:'导入目录无效或异常缩水，已保留旧目录。',INPUT_UNVERIFIABLE:'目录来源或真实时间无法确认，已保留旧目录。',
 STALE_DIRECTORY:'导入目录过期或不比现有目录新，已保留旧目录。',EXCESSIVE_CHANGE:'片源名单变化过大，等待人工核对；已保留旧目录。',
 SNAPSHOT_INVALID:'保存的目录校验不一致，停止更新。',WRITE_FAILED:'生成目录时写入失败，停止发布。',
 UNEXPECTED_ERROR:'目录处理异常，停止更新。',CANDIDATE_REVIEW_FAILED:'候选目录提交送审环节失败，正式目录未被此操作替换。'};
 const ids=/^(automatic|input|publication)-[1-9]\d{0,9}$/;
 const valid=s=>s?.schema===1&&Number.isSafeInteger(s.revision)&&s.revision>0&&Number.isFinite(Date.parse(s.updatedAt))&&
  Array.isArray(s.events)&&s.events.length<=30&&s.events.every(e=>e&&ids.test(e.id)&&Object.hasOwn(messages,e.code)&&e.id.startsWith(e.scope+'-')&&Number.isFinite(Date.parse(e.openedAt))&&(e.closedAt===null||Number.isFinite(Date.parse(e.closedAt))));
 const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
 const put=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value))}catch{}};
 const dismissed=new Set((()=>{const v=get(keys.dismissed,[]);return Array.isArray(v)?v.filter(x=>typeof x==='string'&&ids.test(x)):[]})());
 let current=null,unavailable=false,loaded=false,loading=false;
 const byId=id=>document.getElementById(id);
 const showDate=value=>{try{return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))}catch{return '时间不可读'}};
 function render(){
  const panel=byId('ltDirectoryState'),alerts=byId('ltDirectoryAlerts'),title=byId('ltDirectoryStatusSummary'),list=byId('ltDirectoryStatusHistory');
  if(!panel||!alerts||!title||!list)return;
  alerts.replaceChildren();list.replaceChildren();
  const events=current?.events||[],snapshot=window.LibreAutoSourcesData?.generatedAt;
  const active=events.filter(e=>e.closedAt===null);
  for(const e of active.filter(e=>!dismissed.has(e.id)).slice(-1)){
   const div=document.createElement('div');div.className='lt-directory-alert';div.setAttribute('role','status');div.dataset.incidentId=e.id;
   const p=document.createElement('p');p.textContent=messages[e.code];
   const button=document.createElement('button');button.type='button';button.className='lt-directory-close';button.textContent='×';button.setAttribute('aria-label','关闭此条目录提醒');
   button.addEventListener('click',()=>{dismissed.add(e.id);put(keys.dismissed,[...dismissed]);render()});
   div.append(p,button);alerts.append(div);
  }
  const snapshotLabel=Number.isFinite(Date.parse(snapshot))?' · 已保存目录 '+showDate(snapshot):' · 目录日期不可读';
  title.textContent=(unavailable?'更新状态暂不可读取（显示最后已知记录）':active.length?'片源更新状态 · '+active.length+' 项待处理':'片源更新状态')+snapshotLabel;
  for(const e of [...events].reverse()){
   const li=document.createElement('li');li.textContent=(e.closedAt?'已结束 '+showDate(e.closedAt):'待处理 '+showDate(e.openedAt))+'：'+messages[e.code];list.append(li);
  }
  if(!events.length){const li=document.createElement('li');li.textContent=unavailable?'暂无可核实的状态记录。':'当前无未处理的目录事件。';list.append(li)}
  panel.hidden=false;
 }
 async function refresh(){
  if(loading||!window.isPasswordProtected?.()||!window.isPasswordVerified?.())return;
  loading=true;let authorized=true;
  const old=get(keys.cached,null);if(!current&&valid(old))current=old;
  try{
   // Only after the existing password verification, and only to our same-origin protected endpoint.
   const r=await fetch('/source-directory-status',{cache:'no-store',headers:{'X-LibreTV-Auth':window.__ENV__.PASSWORD},signal:AbortSignal.timeout(6500)});
   if(r.status===401||r.status===403){authorized=false;byId('ltDirectoryState').hidden=true;return;}
   if(!r.ok)throw Error('status unavailable');
   const result=await r.json();
   if(result.fresh!==true||!valid(result.state)||current&&result.state.revision<current.revision)throw Error('invalid or stale status');
   current=result.state;put(keys.cached,current);unavailable=false;
  }catch{
   unavailable=true;
   if(!current)try{
    const r=await fetch('/data/source-directory-status.json',{cache:'no-store',signal:AbortSignal.timeout(3500)});
    const v=await r.json();if(r.ok&&valid(v))current=v;
   }catch{}
  }finally{loading=false;loaded=authorized;if(authorized)render()}
 }
 document.addEventListener('DOMContentLoaded',refresh);
 document.addEventListener('passwordVerified',refresh);
 // Check again on returning after some time, not by frequent polling or external source requests.
 let lastVisibleCheck=0;
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&loaded&&Date.now()-lastVisibleCheck>60000){lastVisibleCheck=Date.now();refresh()}});
 window.addEventListener('storage',e=>{if(e.key===keys.dismissed){const v=get(keys.dismissed,[]);if(Array.isArray(v))for(const id of v)if(ids.test(id))dismissed.add(id);if(current)render()}});
})();
