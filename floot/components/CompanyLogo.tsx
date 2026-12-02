import React from 'react';
export function CompanyLogo({company}:{company:{id:string;name:string;logo_version?:number;has_logo?:boolean}}){return company.has_logo?<img src={'/_api/company-admin/logo?companyId='+company.id+'&v='+(company.logo_version||0)} alt={company.name} style={{maxWidth:200,maxHeight:56,objectFit:'contain'}}/>:null;}
