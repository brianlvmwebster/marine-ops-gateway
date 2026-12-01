import {z} from 'zod';

export const jobStatuses=['New','In Progress','Awaiting Parts','Done','Canceled'] as const;
export function normalizeStatus(status:string):string {
 return ({Scheduled:'New',Pending:'New',Onsite:'In Progress','In progress':'In Progress','Awaiting parts':'Awaiting Parts',Ready:'Done',Completed:'Done','Ready to Cashier':'Done',Cashiered:'Done',Cancelled:'Canceled'} as Record<string,string>)[status]??status;
}
export const storedStatusSchema=z.string().transform(normalizeStatus).pipe(z.enum(jobStatuses));
export const statusLabel=normalizeStatus;
export const nextStep=(status:string)=>({New:{status:'In Progress',label:'Start work'},'In Progress':{status:'Awaiting Parts',label:'Await parts'},'Awaiting Parts':{status:'Done',label:'Mark done'}} as Record<string,{status:typeof jobStatuses[number];label:string}>)[normalizeStatus(status)];
export const assignmentOptionSchema=z.object({id:z.uuid(),kind:z.enum(['person','group']),name:z.string(),memberIds:z.array(z.uuid()),version:z.number()});
export type AssignmentOption=z.infer<typeof assignmentOptionSchema>;
export const workflowInput=z.object({id:z.uuid(),version:z.number().int().positive(),status:z.enum(jobStatuses).optional(),assignmentId:z.uuid().nullable().optional()}).strict().refine(p=>p.status!==undefined||p.assignmentId!==undefined,{message:'Choose a status or assignment'});
export const directoryInput=z.object({id:z.uuid().optional(),version:z.number().int().positive().optional(),kind:z.enum(['person','group']),name:z.string().trim().min(1).max(100),memberIds:z.array(z.uuid()).max(100).default([])}).strict().refine(p=>p.kind==='group'||p.memberIds.length===0,{message:'Only groups can have members'}).refine(p=>!p.id||!!p.version,{message:'Record version is required when editing'});