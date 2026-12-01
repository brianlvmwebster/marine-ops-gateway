import React,{useState} from 'react';
import {Helmet} from 'react-helmet';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {NativeGatewayGuard} from '../components/NativeGatewayGuard';
import {LayoutWorkspace} from '../components/LayoutWorkspace';
import {useCompanyWorkspace} from '../components/CompanyWorkspace';
import {useAuth} from '../helpers/useAuth';

function Workspace(){
 const [client]=useState(()=>new QueryClient());
 return <QueryClientProvider client={client}><LayoutWorkspace/></QueryClientProvider>;
}
export default function Page(){
 const workspace=useCompanyWorkspace();
 const {authState}=useAuth();
 const identity=authState.type==='authenticated'?authState.user.id:'anonymous';
 return <NativeGatewayGuard><Helmet><title>Layout Utility | Lakeview Marine</title></Helmet>
  <Workspace key={(workspace?.company.id||'lakeview')+':'+identity}/>
 </NativeGatewayGuard>;
}
