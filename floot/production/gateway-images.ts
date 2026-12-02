import {currentCompanyId} from '../platform/company-context';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import superjson from 'superjson';
import {z} from 'zod';
import {nativeGatewayAccess,nativeGatewayAdmin} from '../helpers/nativeGatewayAccess';
import {gatewayJson,limitedGatewayBody} from '../helpers/gatewayResponse';
import {GatewayAccessError} from '../helpers/gatewayPolicy';
import {schema as uploadInput} from '../endpoints/gateway/image_upload_POST.schema';
import {boundedBytes,type PrivateObjects} from './storage';
export function gatewayImages(sql:any,objects:PrivateObjects){return async(request:Request)=>{try{
 const u=new URL(request.url),path=u.pathname;
 if(path==='/_api/gateway/image'&&request.method==='GET'){
  await nativeGatewayAccess(request);const id=z.uuid().parse(u.searchParams.get('id'));
  const [row]=await sql`select filename,content_type from native_gateway_assets where id=${id} and ready`;
  if(!row)return new Response('Not found',{status:404});const bytes=await objects.get('private/'+row.filename);
  return new Response(new Uint8Array(bytes),{headers:{'Content-Type':row.content_type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 const access=await nativeGatewayAdmin(request);
 if(path==='/_api/gateway/image_upload'&&request.method==='POST'){
  const p=uploadInput.parse(superjson.parse(await limitedGatewayBody(request,2048)));const id=randomUUID(),filename='companies/'+currentCompanyId()+'/gateway/images/'+id;
  await sql`insert into native_gateway_assets(id,filename,temporary_filename,content_type,expected_size,owner_user_id) values(${id},${filename},${filename},${p.contentType},${p.sizeBytes},${access.userId})`;
  return gatewayJson({id,presignedUrl:'/_api/gateway/image_bytes?id='+id,headers:{'Content-Type':p.contentType}});
 }
 if(path==='/_api/gateway/image_bytes'&&request.method==='PUT'){
  const id=z.uuid().parse(u.searchParams.get('id'));const bytes=await boundedBytes(request,2097152);
  return await sql.begin(async(tx:any)=>{
   const [row]=await tx`select * from native_gateway_assets where id=${id} and owner_user_id=${access.userId} for update`;
   if(!row||row.ready)return gatewayJson({error:'Upload unavailable.'},409);
   if(bytes.length!==row.expected_size||request.headers.get('content-type')!==row.content_type)return gatewayJson({error:'Image size or type does not match.'},400);
   const info=await sharp(bytes,{limitInputPixels:100000000}).metadata();
   if('image/'+info.format!==row.content_type||(info.pages??1)>1)return gatewayJson({error:'Choose a PNG, JPEG, or WebP image.'},400);
   await objects.put('private/'+row.filename,bytes,row.content_type);await tx`update native_gateway_assets set ready=true where id=${id}`;
   return gatewayJson({uploaded:true});
  });
 }
 if(path==='/_api/gateway/image_complete'&&request.method==='POST'){
  const {id}=z.object({id:z.uuid()}).parse(superjson.parse(await limitedGatewayBody(request,2048)));
  const [row]=await sql`select id from native_gateway_assets where id=${id} and owner_user_id=${access.userId} and ready`;
  if(!row)return gatewayJson({error:'Image upload is incomplete.'},400);return gatewayJson({image:'/_api/gateway/image?id='+id});
 }
 return gatewayJson({error:'Not found.'},404);
 }catch(e){if(e instanceof GatewayAccessError)return gatewayJson({error:e.message},e.status);return gatewayJson({error:'Image request could not be completed.'},400);}};}
