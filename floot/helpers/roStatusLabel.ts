import {normalizeStatus} from './workflowModel';
export function roStatusLabel(value:string):string {
 if (['Cashiered','Ready to Cashier','Tech Complete'].includes(value)) return 'Done';
 if (['Cancelled','Canceled','Customer Declined'].includes(value)) return 'Canceled';
 if (['Labor Closed - Parts Requested','Not Ready - Need to Special Order Parts','Not Ready - Waiting for Parts to PO'].includes(value)) return 'Awaiting Parts';
 if (['Ready to Work','Special Order Received','Clocked-out Labor'].includes(value)) return 'In Progress';
 if (['No Activity','Estimate','Not Ready - Warranty Not Approved','Not Ready - Waiting for Customer'].includes(value)) return 'New';
 return normalizeStatus(value);
}
