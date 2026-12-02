import {z} from 'zod';
export const subdomainSchema=z.string().trim().toLowerCase().min(1).max(60).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).refine(v=>!['www','admin','api','mail','smtp','ftp','autodiscover','login','auth','support','status','staging','test'].includes(v),'Choose a company subdomain.');
export const companyOrigin=(subdomain:string)=>'https://'+subdomainSchema.parse(subdomain)+'.marineopstech.net';
export const LOGIN_ORIGIN='https://www.marineopstech.net';
export const ADMIN_ORIGIN='https://admin.marineopstech.com';
