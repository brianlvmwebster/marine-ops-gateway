import {isDockWorkOrder} from '../helpers/dockRepairOrder';
import React, {useEffect, useState} from 'react';
import {Button, NativeSelect, Stack, Text} from '@mantine/core';
import {clientCompanyId} from '../../helpers/clientCompany';

export function DockRepairOrderPicker({customerId,disabled,onSelect}:{customerId?:string|null;disabled:boolean;onSelect:(number:string)=>void}){
 const [state,setState]=useState<{customerId:string;rows:any[];error:string;loading:boolean}|null>(null);
 const [revision,setRevision]=useState(0);
 const [selected,setSelected]=useState('');
 useEffect(()=>{
  setSelected('');
  if(!customerId){setState(null);return;}
  const controller=new AbortController();
  setState({customerId,rows:[],error:'',loading:true});
  void (async()=>{
   try{
    const response=await fetch('/_api/customers/detail?'+new URLSearchParams({companyId:await clientCompanyId(),id:customerId}),{signal:controller.signal,cache:'no-store'});
    if(!response.ok)throw new Error('Customer ROs could not be loaded. Check your Customers and Service Desk access.');
    const result=await response.json();
    if(!controller.signal.aborted)setState({customerId,rows:result.jobs||[],error:'',loading:false});
   }catch(error){if(!controller.signal.aborted)setState({customerId,rows:[],error:(error as Error).message,loading:false});}
  })();
  return ()=>controller.abort();
 },[customerId,revision]);
 const current=state?.customerId===customerId?state:null;
 const rows=(current?.rows??[]).filter(isDockWorkOrder);
 const number=(job:any)=>String(job.data?.ro||'').trim();
 return <Stack gap="xs">
  <NativeSelect label="Customer RO lookup" description="Shows customer ROs with RO Category = Dock Work. Selection fills the RO number above."
   disabled={disabled||!customerId||!current||current.loading||!!current.error} value={selected}
   data={[{value:'',label:customerId?(current?.loading?'Loading customer ROs…':'Choose a customer RO'):'Select a shared customer first'},...rows.filter(number).map(job=>({value:job.id,label:[number(job),[job.data?.year,job.data?.make,job.data?.model].filter(Boolean).join(' '),job.data?.workDescription||job.data?.description||job.data?.status].filter(Boolean).join(' · ')}))]}
   onChange={event=>{const id=event.currentTarget.value;setSelected(id);const job=rows.find(row=>row.id===id);if(job)onSelect(number(job));}} />
  {current?.error&&<Text size="sm" c="red" role="alert">{current.error}</Text>}
  {customerId&&current&&!current.loading&&!current.error&&!rows.some(number)&&<Text size="sm">No Dock Work ROs are available for this customer. The RO must be linked to this customer and have RO Category set to Dock Work. You can still enter its number manually.</Text>}
  {customerId&&<Button type="button" variant="subtle" size="compact-sm" disabled={disabled||current?.loading} onClick={()=>setRevision(n=>n+1)}>Refresh customer ROs</Button>}
 </Stack>;
}
