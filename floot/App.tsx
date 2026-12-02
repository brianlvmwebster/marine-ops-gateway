import Companies from './pages/companies';
import Privacy from './pages/privacy';
import React,{useEffect} from 'react';
import CompanyHome,{CompanyTools} from './pages/company-home';
import {CompanyWorkspace} from './components/CompanyWorkspace';
import {WorkspaceAppearance} from './components/WorkspaceAppearance';
import {BrowserRouter,Routes,Route,Navigate,useLocation,useNavigationType} from 'react-router-dom';
import {GlobalContextProviders} from './components/_globalContextProviders';
import {serviceBase} from './helpers/serviceRuntime';
import Layouts from './pages/layouts';
import Maps from './pages/maps';
import DockScheduler from './pages/dockscheduler';
import DockBuilder from './pages/dock-builder';
import GatewayHome from './pages/_index';
import CompanyLogin from './pages/login';
import GatewayAdmin from './pages/admin';
import GatewayUsers from './pages/admin.users';
import GatewayDestination from './pages/apps.$slug';
import NativeDashboard from './pages/dashboard';
import NativePrint from './pages/dashboard.jobs.$jobId.print';
import ServiceDashboard from './components/ServiceDashboard';
import JobPrint from './pages/jobs.$jobId.print';
import './base.css';
import Platform from './pages/platform';
import Administration from './pages/administration';
import Customers from './pages/customers';
import RepairOrders from './pages/repair-orders';
import {repairOrdersPath} from './helpers/repairOrders';
import {NativeGatewayGuard} from './components/NativeGatewayGuard';
import PartsInventory from './pages/inventory-parts';
import StagingLogin from './pages/staging-login';
import './pages/workspace-design.css';
const workspaceEnabled = ['staging','production'].includes(import.meta.env.VITE_APP_ENV) && !serviceBase;
function StandaloneWorkspace({children}:{children:React.ReactNode}){return workspaceEnabled?<CompanyWorkspace>{children}</CompanyWorkspace>:<>{children}</>;}
function ScrollManager(){const {pathname,search,hash}=useLocation(),type=useNavigationType();useEffect(()=>{if(type!=='POP'&&!hash)window.scrollTo({top:0,left:0,behavior:'instant'});},[pathname,search,hash,type]);return null;}
/** Cloud Run shares the workspace in staging and production; retain the legacy embedded mount. */
export function App(){return <BrowserRouter basename={serviceBase||undefined} future={{v7_startTransition:false,v7_relativeSplatPath:false}}><ScrollManager/>{workspaceEnabled&&<WorkspaceAppearance/>}{import.meta.env.VITE_APP_ENV==='staging'&&<div className="staging-banner" role="status" style={{padding:12,background:"#f5d778",color:"#162c3c",textAlign:"center"}}>STAGING — Lakeview customer data · Test service jobs · Scheduled imports and Outlook sync paused</div>}<GlobalContextProviders><StandaloneWorkspace>{serviceBase?<Routes><Route path="/" element={<ServiceDashboard/>}/><Route path="/jobs/:jobId/print" element={<JobPrint/>}/></Routes>:<Routes><Route path="/" element={workspaceEnabled?(window.location.hostname==='www.marineopstech.net'?<Navigate to="/login" replace/>:window.location.hostname==='admin.marineopstech.com'?<Navigate to="/platform" replace/>:<CompanyHome/>):<GatewayHome/>}/><Route path="/companies" element={<Companies/>}/><Route path="/privacy" element={<Privacy/>}/><Route path="/tools" element={workspaceEnabled?<CompanyTools/>:<GatewayHome/>}/><Route path="/company/admin" element={workspaceEnabled?<Administration/>:<Platform key="company-admin" administration/>}/><Route path="/gateway" element={<GatewayHome/>}/><Route path="/platform" element={<Platform key="platform"/>}/><Route path="/customers" element={<Customers/>}/>{workspaceEnabled&&<><Route path={repairOrdersPath} element={<NativeGatewayGuard><RepairOrders/></NativeGatewayGuard>}/><Route path={repairOrdersPath+'/new'} element={<NativeGatewayGuard><RepairOrders create/></NativeGatewayGuard>}/><Route path={repairOrdersPath+'/:orderId'} element={<NativeGatewayGuard><RepairOrders/></NativeGatewayGuard>}/></>}{workspaceEnabled&&<Route path="/inventory/parts" element={<PartsInventory/>}/>}<Route path="/login" element={import.meta.env.VITE_APP_ENV==='staging'?<StagingLogin/>:<CompanyLogin/>}/><Route path="/sign-in" element={<Navigate to="/login" replace/>}/><Route path="/admin" element={<GatewayAdmin/>}/><Route path="/admin/users" element={<GatewayUsers/>}/><Route path="/apps/:slug" element={<GatewayDestination/>}/><Route path="/mapping" element={<Maps/>}/><Route path="/maps" element={<Navigate to="/mapping" replace/>}/><Route path="/layouts" element={<Layouts/>}/><Route path="/dockscheduler" element={<DockScheduler/>}/><Route path="/dockscheduler/add-job" element={<DockScheduler/>}/><Route path="/dock-builder" element={<DockBuilder/>}/><Route path="/dashboard" element={<NativeDashboard/>}/><Route path="/dashboard/jobs/:jobId/print" element={<NativePrint/>}/><Route path="/jobs/:jobId/print" element={<NativePrint/>}/><Route path="*" element={<main><h1>Page not found</h1><a href="/">Back to gateway</a></main>}/></Routes>}</StandaloneWorkspace></GlobalContextProviders></BrowserRouter>;}
