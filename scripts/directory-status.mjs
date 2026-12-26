// Pure, bounded status schema. Safe for Node and the existing Pages Functions.
const codes={
 automatic:new Set(['AUTO_ACCESS_PAUSED']),
 input:new Set(['ACCESS_BLOCKED','RATE_LIMITED','REDIRECT_REVIEW','HTTP_ERROR','NETWORK_ERROR','NON_JSON','INVALID_DIRECTORY','INPUT_UNVERIFIABLE','STALE_DIRECTORY','EXCESSIVE_CHANGE','SNAPSHOT_INVALID','WRITE_FAILED','UNEXPECTED_ERROR']),
 publication:new Set(['CANDIDATE_REVIEW_FAILED'])
};
const iso=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const idPattern=/^(automatic|input|publication)-[1-9]\d{0,9}$/;
export const STATUS_BRANCH='source-directory-status';
export const STATUS_PATH='data/source-directory-status.json';
export const STATUS_REPOSITORY='t1tzhuce6-tech/LibreTV';
export const STATUS_RAW='https://raw.githubusercontent.com/'+STATUS_REPOSITORY+'/'+STATUS_BRANCH+'/'+STATUS_PATH;
export function validCode(scope,code){return Object.hasOwn(codes,scope)&&codes[scope].has(code);}
export function normalizeStatus(value){
 if(value?.schema!==1||!Number.isSafeInteger(value.revision)||value.revision<1||value.revision>9999999999||
    !iso(value.updatedAt)||!Array.isArray(value.events)||value.events.length>30)throw Error('Invalid directory status schema');
 const used=new Set(),open=new Set();
 const events=value.events.map(e=>{
  if(!e||!idPattern.test(e.id)||used.has(e.id)||!validCode(e.scope,e.code)||!e.id.startsWith(e.scope+'-')||
    Number(e.id.split('-')[1])>value.revision||!iso(e.openedAt)||e.openedAt>value.updatedAt||
    !(e.closedAt===null||(iso(e.closedAt)&&e.closedAt>=e.openedAt&&e.closedAt<=value.updatedAt)))throw Error('Invalid directory incident');
  if(e.closedAt===null){if(open.has(e.scope))throw Error('Multiple open events');open.add(e.scope);}
  used.add(e.id);
  // Project only these fields. Never publish source URLs, free text, credentials, raw logs.
  return {id:e.id,scope:e.scope,code:e.code,openedAt:e.openedAt,closedAt:e.closedAt};
 });
 return {schema:1,revision:value.revision,updatedAt:value.updatedAt,events};
}
export function transitionStatus(value,scope,code,now=Date.now()){
 const prior=normalizeStatus(value);
 if(!Object.hasOwn(codes,scope)||(code!==null&&!validCode(scope,code)))throw Error('Unsupported incident outcome');
 const active=prior.events.find(e=>e.scope===scope&&e.closedAt===null);
 if((active?.code??null)===code)return {changed:false,state:prior,incidentId:active?.id??null};
 const at=new Date(now).toISOString();
 if(at<prior.updatedAt)throw Error('Incident time moved backwards');
 const revision=prior.revision+1;
 const events=prior.events.map(e=>e.id===active?.id?{...e,closedAt:at}:e);
 if(code)events.push({id:scope+'-'+revision,scope,code,openedAt:at,closedAt:null});
 // Keep all open incidents plus latest closed incidents; never evict an active dismissed ID.
 const keep=events.filter(e=>e.closedAt!==null).slice(-24);
 const state=normalizeStatus({schema:1,revision,updatedAt:at,events:events.filter(e=>e.closedAt===null||keep.includes(e))});
 return {changed:true,state,incidentId:code?scope+'-'+revision:null};
}
