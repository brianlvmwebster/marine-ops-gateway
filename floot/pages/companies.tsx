import React,{useEffect,useState} from 'react';
import {Navigate} from 'react-router-dom';
import {useAuth} from '../helpers/useAuth';
import {GatewayBrand} from '../components/GatewayBrand';
import AccountMenu from '../components/GatewayAccountMenu';
type Company={id:string;name:string;subdomain:string;status:string;membership_status:string};
export default function Companies(){
 const {authState}=useAuth(),[data,setData]=useState<{companies:Company[];operator:boolean}|null>(null),[error,setError]=useState('');
 useEffect(()=>{if(authState.type!=='authenticated')return;const controller=new AbortController();fetch('/_api/platform',{signal:controller.signal}).then(async r=>{const v=await r.json();if(!r.ok)throw Error(v.error||'Unable to load companies.');v.companies=v.companies.filter((c:Company)=>c.status==='active'&&c.membership_status==='active');setData(v);if(v.companies.length===1&&!v.operator)window.location.replace('https://'+v.companies[0].subdomain+'.marineopstech.net/_api/auth/company-entry');}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[authState.type]);
 if(authState.type==='unauthenticated')return <Navigate to="/login" replace/>;
 return <main className="auth-page"><div className="login-card"><GatewayBrand/><AccountMenu email={authState.type==='authenticated'?authState.user.email:undefined}/><h1>Choose your company</h1>{error&&<p role="alert">{error}</p>}{!data&&!error&&<p role="status">Loading your companies…</p>}{data?.companies.map(c=><a className="workspace-button" key={c.id} href={'https://'+c.subdomain+'.marineopstech.net/_api/auth/company-entry'}>{c.name}<small> {c.subdomain}.marineopstech.net</small></a>)}{data?.operator&&<a className="workspace-button" href="https://admin.marineopstech.com/_api/auth/company-entry">Marine Ops administration</a>}{data&&!data.companies.length&&!data.operator&&<p>No active company access. Contact your administrator.</p>}<p><a href="/privacy">Privacy notice</a></p></div></main>;
}

