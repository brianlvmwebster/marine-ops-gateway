// Mounted by the Marine Ops gateway, which authenticates Microsoft membership
// and Layout Utility permission before any request reaches the private service.
export function layoutPlannerProxy({authorize, upstream, fetcher=fetch, identityToken}) {
  const target=new URL(upstream);
  if(target.protocol!=='https:'||!target.hostname.endsWith('.run.app')||target.pathname!=='/'||target.search||target.username||target.password)throw Error('Invalid planner service URL');
  return async request=>{
    const url=new URL(request.url);
    if(url.pathname!=='/layout-planner'&&!url.pathname.startsWith('/layout-planner/'))return new Response('Not found',{status:404});
    if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
    let actor;
    try {actor=await authorize(request);} catch(error) {
      if(error.status===401)return new Response(null,{status:303,headers:{Location:'/_api/auth/microsoft_login_authorize?next=%2Flayout-planner%2F','Cache-Control':'no-store'}});
      return new Response('Layout Planner access is unavailable. Contact your company administrator.',{status:error.status===403?403:503,headers:{'Cache-Control':'no-store'}});
    }
    if(!Number.isSafeInteger(actor)||actor<1)return new Response('Access denied',{status:403});
    try {
      const token=await identityToken(target.origin);
      const response=await fetcher(new URL(url.pathname+url.search,target),{method:request.method,headers:{Authorization:'Bearer '+token,'X-Planner-User':String(actor)},redirect:'manual',signal:AbortSignal.timeout(30000)});
      const headers=new Headers({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
      for(const name of ['content-type','content-security-policy','x-frame-options','referrer-policy'])if(response.headers.has(name))headers.set(name,response.headers.get(name));
      if(response.headers.has('location')){
        const location=response.headers.get('location');
        if(!location.startsWith('/layout-planner/'))throw Error('Unexpected upstream redirect');
        headers.set('Location',location);
      }
      return new Response(response.body,{status:response.status,headers});
    }catch{return new Response('Layout Planner is temporarily unavailable. Try again shortly.',{status:502,headers:{'Cache-Control':'no-store'}});}
  };
}

let cached;
export async function plannerIdentityToken(audience){
  if(cached?.audience===audience&&cached.until>Date.now())return cached.token;
  const url=new URL('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity');
  url.searchParams.set('audience',audience);
  const response=await fetch(url,{headers:{'Metadata-Flavor':'Google'},signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!response.ok)throw Error('Unable to authenticate planner service');
  const token=await response.text();
  cached={audience,token,until:Date.now()+240000};return token;
}
