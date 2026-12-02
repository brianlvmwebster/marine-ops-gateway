import test from 'node:test';
import assert from 'node:assert/strict';
import {layoutPlannerProxy} from '../production/layout-planner-proxy.mjs';
test('gateway requires membership and tool permission, strips browser credentials, and fails closed',async()=>{
 let calls=0,mode=401;
 const proxy=layoutPlannerProxy({upstream:'https://planner-test.run.app',authorize:async()=>{if(mode)throw {status:mode};return 123;},identityToken:async()=> 'service-token',fetcher:async(url,options)=>{calls++;assert.equal(options.headers['X-Planner-User'],'123');assert.equal(options.headers.Authorization,'Bearer service-token');assert.equal(options.headers.cookie,undefined);return new Response('planner',{headers:{'Set-Cookie':'unsafe=1'}});}});
 const request=new Request('https://portal.example/layout-planner/',{headers:{cookie:'__session=private','x-planner-user':'999',authorization:'spoof'}});
 assert.equal((await proxy(request)).status,303);assert.equal(calls,0);
 mode=403;assert.equal((await proxy(request)).status,403);assert.equal(calls,0);
 mode=0;const result=await proxy(request);assert.equal(await result.text(),'planner');assert.equal(calls,1);assert.equal(result.headers.get('set-cookie'),null);
 assert.equal((await proxy(new Request('https://portal.example/unrelated'))).status,404);
 assert.equal((await proxy(new Request(request,{method:'POST'}))).status,405);
 assert.throws(()=>layoutPlannerProxy({upstream:'https://evil.invalid'}));
});
