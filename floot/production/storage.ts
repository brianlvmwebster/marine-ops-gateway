import {createHash} from 'node:crypto';
export type PrivateObjects={get:(key:string)=>Promise<Buffer>;put:(key:string,bytes:Buffer,contentType:string)=>Promise<void>};
export async function boundedBytes(response:Response|Request,limit:number){
 const reader=response.body?.getReader();if(!reader)throw Error('Missing image body');let size=0;const chunks:Uint8Array[]=[];
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>limit){await reader.cancel();throw Error('Image exceeds size limit');}chunks.push(r.value);}}finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}
// Server identity only: private object contents never require a public bucket.
export function productionObjects(fetcher:typeof fetch=fetch):PrivateObjects{
 const bucket='marine-ops-production-uploads';let cached:{value:string;expires:number}|undefined;
 async function token(){if(cached&&cached.expires>Date.now()+60000)return cached.value;
  const r=await fetcher('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',{headers:{'Metadata-Flavor':'Google'},signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!r.ok)throw Error('Storage identity unavailable');const body=await r.json();if(typeof body.access_token!=='string'||!Number.isFinite(body.expires_in))throw Error('Invalid storage identity');cached={value:body.access_token,expires:Date.now()+body.expires_in*1000};return cached.value;
 }
 function valid(key:string){if(!key||key.length>1024||key.startsWith('/')||key.split('/').some(s=>s==='..'||s==='.')||/[\x00-\x1f\\]/.test(key))throw Error('Invalid private object key');}
 async function get(key:string){valid(key);const r=await fetcher('https://storage.googleapis.com/storage/v1/b/'+bucket+'/o/'+encodeURIComponent(key)+'?alt=media',{headers:{Authorization:'Bearer '+await token()},signal:AbortSignal.timeout(30000),redirect:'error'});if(!r.ok)throw Error('Private image unavailable');return boundedBytes(r,10485760);}
 return {get,async put(key,bytes,contentType){valid(key);if(!bytes.length||bytes.length>10485760||!['image/png','image/jpeg','image/webp'].includes(contentType))throw Error('Invalid image');
  const u=new URL('https://storage.googleapis.com/upload/storage/v1/b/'+bucket+'/o');u.search=new URLSearchParams({uploadType:'media',name:key,ifGenerationMatch:'0'}).toString();
  const r=await fetcher(u,{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':contentType},body:new Uint8Array(bytes),signal:AbortSignal.timeout(30000),redirect:'error'});
  if(r.status===412){const stored=await get(key);if(createHash('sha256').update(stored).digest('hex')===createHash('sha256').update(bytes).digest('hex'))return;throw Error('Image already exists with different content');}
  if(!r.ok)throw Error('Private image upload failed');
 }};
}
