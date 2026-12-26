import {sha256} from '../js/sha256.js';
import {normalizeStatus,STATUS_RAW} from '../scripts/directory-status.mjs';
const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
async function allowed(request,env){
 const supplied=request.headers.get('x-libretv-auth')||'';
 if(!/^[a-f0-9]{64}$/.test(supplied))return false;
 const config=String(env.PASSWORD_HASH||'').trim().toLowerCase();
 const expected=/^[a-f0-9]{64}$/.test(config)?config:(env.PASSWORD?await sha256(env.PASSWORD):'');
 if(!expected)return false;
 let diff=0;for(let i=0;i<64;i++)diff|=supplied.charCodeAt(i)^expected.charCodeAt(i);
 return diff===0;
}
export async function readPublishedStatus(fetchImpl=fetch){
 const r=await fetchImpl(STATUS_RAW,{redirect:'error',signal:AbortSignal.timeout(4500),headers:{Accept:'application/json'},cf:{cacheTtl:60,cacheEverything:true}});
 if(!r.ok||Number(r.headers.get('content-length'))>32768||!r.body)throw Error('Status storage unavailable');
 let total=0;const reader=r.body.getReader(),chunks=[];
 try{
  while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>32768){await reader.cancel();throw Error('Status storage oversized');}chunks.push(value);}
 }finally{reader.releaseLock();}
 const body=new Uint8Array(total);let offset=0;for(const c of chunks){body.set(c,offset);offset+=c.byteLength;}
 return normalizeStatus(JSON.parse(new TextDecoder().decode(body)));
}
export async function onRequestGet({request,env}){
 // No query parameters, user-supplied destination, or forwarded auth headers.
 if(new URL(request.url).search)return reply({code:'INVALID_REQUEST'},400);
 if(!await allowed(request,env))return reply({code:'AUTH_REQUIRED'},401);
 try{return reply({fresh:true,state:await readPublishedStatus()});}
 catch{return reply({code:'STATUS_UNAVAILABLE',fresh:false},503);}
}
