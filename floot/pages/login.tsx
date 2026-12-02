import React,{useEffect,useState} from 'react';
import {Navigate,useSearchParams} from 'react-router-dom';
import {Helmet} from 'react-helmet';
import {GatewayBrand} from '../components/GatewayBrand';
import {MicrosoftLoginButton} from '../components/MicrosoftLoginButton';
import {postLogout} from '../endpoints/auth/logout_POST.schema';
import {useAuth} from '../helpers/useAuth';
import {gatewayReturnPath} from '../helpers/gatewayPolicy';
import s from '../components/Gateway.module.css';
export default function Login(){
 const {authState}=useAuth(),[params]=useSearchParams();
 const [providers,setProviders]=useState<{microsoft:boolean;google:boolean}|null>(null);
 const [error,setError]=useState('');
 const admin=window.location.hostname==='admin.marineopstech.com';
 const central=window.location.hostname==='www.marineopstech.net';
 const signingOut=central&&params.get('signedOut')==='1';
 useEffect(()=>{if(!signingOut)return;let active=true;postLogout().then(result=>{if('error' in result)throw Error(result.message||result.error);if(active)window.location.replace('/login');}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[signingOut]);
 const next=central?'/companies':admin?'/platform':gatewayReturnPath(params.get('next'));
 useEffect(()=>{if(import.meta.env.VITE_APP_ENV==='production'&&!central)window.location.replace('https://www.marineopstech.net/login');},[central]);
 useEffect(()=>{const controller=new AbortController();fetch('/_api/auth/company-providers',{signal:controller.signal}).then(async r=>{if(!r.ok)throw Error('Sign-in options could not be loaded.');setProviders(await r.json());}).catch(e=>{if(!controller.signal.aborted)setError(e.message);});return()=>controller.abort();},[]);
 if(import.meta.env.VITE_APP_ENV==='production'&&!central)return <p role="status">Opening Marine Ops sign-inâ€¦</p>;
 if(signingOut)return <main className="auth-page"><div className="login-card"><h1>Signing out…</h1>{error?<p role="alert">{error} <button onClick={()=>window.location.reload()}>Retry sign out</button></p>:<p role="status">Ending your Marine Ops session…</p>}</div></main>;
 if(authState.type==='authenticated')return <Navigate to={next} replace/>;
 const href=(provider:string)=>'/_api/auth/company_'+provider+'_authorize?next='+encodeURIComponent(next);
 return <div className={s.gateway}><Helmet><title>Company sign-in | Marine Ops</title></Helmet><main className="auth-page"><div className="login-card"><GatewayBrand/><span className="login-environment">{admin?'MARINE OPS ADMINISTRATION':'MARINE OPS'}</span><h1>{admin?'Administrator sign-in':'Company sign-in'}</h1><p>Use the login email and sign-in provider approved for your company.</p>{providers?.microsoft?<a className="workspace-button" href={href('microsoft')}>Continue with Microsoft</a>:<MicrosoftLoginButton returnTo={next}/>} {providers?.google&&<a className="workspace-button" href={href('google')}>Continue with Google</a>}<p className="hint">{providers?.microsoft?'Approved Microsoft work accounts from any organization are supported.':'Microsoft sign-in currently uses Lakeviewâ€™s organization.'} Access requires administrator approval.</p>{error&&<p role="alert">{error}</p>}<p><a href="/privacy">Privacy notice</a></p></div></main></div>;
}
