// One command to feed a locally acquired, official public directory into the review workflow.
// No outbound requests to catalog providers; never submit a raw browser download or credentials.
import fs from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {parseImportArgs,projectSubmission} from './sync-source-directory.mjs';
export async function makeSubmission(args){
 const {inputPath,source,snapshotAt,failure}=args;
 if(failure){
  if(inputPath||!['ACCESS_BLOCKED','RATE_LIMITED','REDIRECT_REVIEW','HTTP_ERROR','NETWORK_ERROR','NON_JSON','INVALID_DIRECTORY','INPUT_UNVERIFIABLE','STALE_DIRECTORY'].includes(failure))throw Error('Report only a known actual acquisition failure, without file.');
  return {source:'browser-live',snapshot_at:'',catalog_json:'',failure_code:failure};
 }
 if(!inputPath||!['browser-live','official-export'].includes(source)||source==='browser-live'&&!snapshotAt)throw Error('Use --file FILE --source browser-live --snapshot-at actual ISO time, or --source official-export for a provider-dated file.');
 const stat=await fs.stat(inputPath);
 if(!stat.isFile()||stat.size>2*1024*1024)throw Error('Use a bounded local JSON file.');
 let catalog_json;
 try{catalog_json=projectSubmission(await fs.readFile(inputPath,'utf8'));}
 catch(error){return {source,snapshot_at:snapshotAt||'',catalog_json:'',failure_code:error.code==='INPUT_UNVERIFIABLE'?'INPUT_UNVERIFIABLE':'INVALID_DIRECTORY'};}
 const fields={source,snapshot_at:snapshotAt||'',catalog_json,failure_code:''};
 if(Buffer.byteLength(JSON.stringify(fields))>60000)throw Error('Catalog exceeds GitHub dispatch input limit. Use the local import command and normal reviewed PR instead.');
 return fields;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const inputs=await makeSubmission(parseImportArgs(process.argv.slice(2)));
  const res=spawnSync('gh',['workflow','run','auto-source-directory.yml','--repo','t1tzhuce6-tech/LibreTV','--ref','main','--json'],{input:JSON.stringify(inputs),encoding:'utf8',stdio:['pipe','inherit','inherit'],shell:false});
  if(res.error||res.status!==0)throw Error('GitHub workflow submission failed; check gh login and workflow permissions.');
  console.log('Directory processing submitted. A valid result saves a review branch; ask the owner/Dot to review and publish it. Check the workflow summary; this is not a completed update.');
 }catch(e){console.error(e?.message&&/^(?:Use |Report |Catalog exceeds|GitHub workflow submission|Invalid import)/.test(e.message)?e.message:'Directory file or submission could not be read. No directory was published.');process.exitCode=1;}
}
