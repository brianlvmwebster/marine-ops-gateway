import React,{useEffect,useState} from 'react';
import {clientCompany,companyLogoUrl,type ClientCompany} from '../../helpers/clientCompany';
export function useSchedulerCompany(){const [company,setCompany]=useState<ClientCompany|null>(null);useEffect(()=>{let cancelled=false;void clientCompany().then(value=>{if(!cancelled)setCompany(value);}).catch(()=>{});return()=>{cancelled=true;};},[]);return company;}
export function SchedulerCompanyLogo(){const company=useSchedulerCompany();return company?.has_logo?<img className="header-logo" src={companyLogoUrl(company)} alt={company.name} style={{maxWidth:140,maxHeight:78,objectFit:'contain'}}/>:null;}
export function SchedulerCompanyName(){const company=useSchedulerCompany();return <>{company?.name||'Marine Ops'}</>;}
