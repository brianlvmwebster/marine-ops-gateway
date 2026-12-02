export type ClientCompany={id:string;name:string;logo_version:number;has_logo:boolean};
let current:Promise<ClientCompany>|undefined;
export function clientCompany():Promise<ClientCompany>{
 return current??=fetch('/_api/platform/current-company',{cache:'no-store'}).then(async response=>{const body=await response.json();if(!response.ok||!body.company?.id)throw Error('Company access unavailable.');return body.company;}).catch(error=>{current=undefined;throw error;});
}
export function clientCompanyId():Promise<string>{
 if(import.meta.env.VITE_APP_ENV!=='production')return Promise.resolve(new URLSearchParams(window.location.search).get('companyId')||sessionStorage.getItem('marineops.company')||'00000000-0000-4000-8000-000000000001');
 return clientCompany().then(company=>company.id);
}
export function companyLogoUrl(company:ClientCompany){return company.has_logo?'/_api/company-admin/logo?companyId='+company.id+'&v='+company.logo_version:'';}
