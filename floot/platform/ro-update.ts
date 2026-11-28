import { createHash } from 'node:crypto';
import { z } from 'zod';
import { maxROExportRows, roColumns, optionalROColumns, type ROExportRow } from '../helpers/roExport';
import { emptyJob, jobModel } from '../helpers/jobModel';
import { serviceTime } from '../helpers/serviceTime';
import { PlatformError } from './policy';

const rowSchema = z.record(z.string().max(100), z.string().trim().max(10000));
export const roInputRows = z.tuple([z.object({
  ros: z.array(rowSchema).min(1).max(maxROExportRows),
  jobs: z.array(rowSchema).min(1).max(maxROExportRows),
}).strict()]);
function canonical(value: any): any {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
  return value;
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
function sourceId(key: string) {
  const hash = digest(key);
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-5${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
export function roDate(value: string) {
  if (!value) return null;
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?$/i.exec(value);
  if (!match) throw Error('Unrecognized date; use the original Lightspeed date format.');
  const year = match[3].length === 2 ? Number(match[3]) + (Number(match[3]) < 70 ? 2000 : 1900) : Number(match[3]);
  let hour = Number(match[4] || 0);
  if (match[6]) { if (hour < 1 || hour > 12) throw Error('Invalid hour.'); hour = hour % 12 + (match[6].toUpperCase() === 'PM' ? 12 : 0); }
  if (hour > 23 || Number(match[5] || 0) > 59) throw Error('Invalid time.');
  return serviceTime.toUtc(`${year}-${match[1].padStart(2,'0')}-${match[2].padStart(2,'0')}`, `${String(hour).padStart(2,'0')}:${match[5] || '00'}`).toISOString();
}
export function roStatus(value: string, line = false): string {
  const status = value.trim();
  if (status === 'Cashiered') return line ? 'Cashiered' : 'Done';
  if (status === 'Ready to Cashier') return line ? status : 'Ready';
  if (['Cancelled', 'Canceled', 'Customer Declined'].includes(status)) return 'Cancelled';
  if (status === 'Tech Complete') return 'Done';
  if (['Labor Closed - Parts Requested', 'Not Ready - Need to Special Order Parts', 'Not Ready - Waiting for Parts to PO'].includes(status)) return line ? 'Pending' : 'Awaiting parts';
  if (['Ready to Work', 'Special Order Received', 'Clocked-out Labor'].includes(status)) return 'In progress';
  if (['No Activity', 'Estimate', 'Not Ready - Warranty Not Approved', 'Not Ready - Waiting for Customer'].includes(status)) return line ? 'Pending' : 'New';
  throw Error('Unrecognized Lightspeed status.');
}
function group(rows: ROExportRow[], key: (row: ROExportRow) => string) {
  const groups = new Map<string, ROExportRow[]>();
  for (const row of rows) {
    const id = key(row), previous = groups.get(id) || [];
    if (!previous.some(value => same(value, row))) previous.push(row);
    groups.set(id, previous);
  }
  return groups;
}
type Values = Record<string, string | null>;
type Difference = { field: string; before: string; after: string };
export function mergeROValues(current: Values, incoming: Values, baseline?: Values) {
  const values = { ...current }, differences: Difference[] = [];
  let conflict = false;
  for (const [field, next] of Object.entries(incoming)) {
    const now = current[field] ?? null;
    if (same(now, next)) continue;
    if (baseline && Object.hasOwn(baseline, field)) {
      if (same(baseline[field], next)) continue; // Local-only edit.
      if (!same(now, baseline[field])) conflict = true;
    }
    differences.push({ field, before: String(now ?? ''), after: String(next ?? '') });
    values[field] = next;
  }
  return { values, differences, conflict };
}

export async function roUpdatePlan(sql: any, company: string, input: z.infer<typeof roInputRows>) {
  const bundle = input[0];
  for (const kind of ['ros','jobs'] as const) for (const row of bundle[kind]) {
    if (roColumns[kind].filter(column => !optionalROColumns.includes(column)).some(column => !Object.hasOwn(row,column))
        || !/^-?\d{1,100}$/.test(row['Repair Order']) || (kind === 'jobs' && !/^\d{1,100}$/.test(row['Job ID'])))
      throw new PlatformError(400, 'An RO export has missing columns or invalid source identifiers.');
  }
  const orders = await sql`select j.id,j.version,j.data,j.created_at,j.repair_order_promised_at,
    c.customer_id,u.unit_id from service_jobs j
    left join customer_service_jobs c on c.job_id=j.id and c.company_id=${company}
    left join customer_unit_service_jobs u on u.job_id=j.id and u.company_id=${company} order by j.id`;
  const lines = await sql`select * from repair_order_lines order by order_id,position`;
  const sources = await sql`select * from repair_order_sync_sources where company_id=${company} order by source_number`;
  const byNumber = new Map<string, any[]>(), byOrder = new Map<string, any[]>();
  for (const order of orders) { const key = String(order.data.ro || '').trim(); byNumber.set(key,[...(byNumber.get(key)||[]),order]); }
  for (const line of lines) byOrder.set(line.order_id,[...(byOrder.get(line.order_id)||[]),line]);
  const baselineByNumber = new Map<string, any>(sources.map((source: any) => [source.source_number,source]));
  const roRows = group(bundle.ros, row => row['Repair Order']);
  const jobRows = group(bundle.jobs, row => row['Repair Order'] + '/' + row['Job ID']);
  const jobsByRO = new Map<string, ROExportRow[][]>();
  for (const rows of jobRows.values()) jobsByRO.set(rows[0]['Repair Order'],[...(jobsByRO.get(rows[0]['Repair Order'])||[]),rows]);
  const changes: any[] = [], preview: {number:string;name:string;outcome:'add'|'update'|'conflict';differences?:Difference[]}[] = [];
  const summary = { compared: roRows.size, added:0, updated:0, conflicts:0, alreadyCurrent:0, missing:0, applied:0,
    roRows:bundle.ros.length, jobRows:bundle.jobs.length, baselines:0,
    note:'ROs and RO Jobs are checked together. Units and existing customer/unit links are unchanged. Orders outside the RO file are unchanged. First sync establishes a reviewed baseline; subsequent syncs preserve local-only edits.' };
  for (const number of [...jobsByRO.keys()].sort()) if (!roRows.has(number)) {
    summary.conflicts++;
    preview.push({number,name:'Child rows have no parent in the ROs file',outcome:'conflict'});
  }
  for (const [number, rows] of [...roRows].sort(([a],[b])=>a.localeCompare(b))) {
    const held = (reason:string) => {summary.conflicts++;preview.push({number,name:reason,outcome:'conflict'});};
    if (!/^\d{1,100}$/.test(number) || /^0+$/.test(number)) {held('Placeholder RO number cannot be synced');continue;}
    const matches = byNumber.get(number) || [], incomingJobs = jobsByRO.get(number) || [];
    if (rows.length !== 1 || matches.length > 1 || incomingJobs.some(rows=>rows.length!==1)) {
      held('Duplicate RO or RO Job identity'); continue;
    }
    const row = rows[0], order = matches[0];
    if (order?.data.adminReview && order.data.status==='Completed') {held('Completed order is locked after Service Admin review');continue;}
    const saved = baselineByNumber.get(number);
    if (saved && saved.order_id!==order?.id) {held('The original synced order identity changed');continue;}
    const existingLines = order ? byOrder.get(order.id)||[] : [];
    const baseline = saved?.baseline;
    try {
      const incoming:Values = {notes:row['Repair Order Notes'],status:roStatus(row['RO Status']),
        created_at:roDate(row['Date Created']),promised_at:roDate(row['Date & Time Promised'])};
      if (!incoming.created_at) throw Error('RO creation date is missing.');
      if (Object.hasOwn(row,'RO Category')) incoming.roCategory=row['RO Category'];
      const current:Values = order ? {notes:order.data.notes||'',status:order.data.status,created_at:new Date(order.created_at).toISOString(),
        promised_at:order.repair_order_promised_at?new Date(order.repair_order_promised_at).toISOString():null,
        customer_id:order.customer_id||null,unit_id:order.unit_id||null,roCategory:order.data.roCategory||''} : incoming;
      const merged = mergeROValues(current,incoming,baseline?.values);
      const nextLines:any[] = [], differences = [...merged.differences];
      let conflict = merged.conflict;
      const nextBaselineLines = {...baseline?.lines};
      for (const [source] of incomingJobs) {
        const jobKey = source['Job ID'];
        const previous = baseline?.lines?.[jobKey];
        const lineMatches = existingLines.filter((line:any)=>previous ? line.id===previous.id : new RegExp('^Lightspeed Job ID: '+jobKey+'(?:\\n|$)').test(line.notes));
        if (lineMatches.length>1 || (previous&&!lineMatches.length)) throw Error('RO Job identity is duplicate or was removed locally.');
        const existing = lineMatches[0];
        const values = {title:source['Job Title']||source['Job Description'],status:roStatus(source['Job Status'],true),
          notes:[`Lightspeed Job ID: ${jobKey}`,source['Job Description'],source['Job Notes'],`Lightspeed job status: ${source['Job Status']}`,
            source['Customer Approval']?`Customer approval: ${source['Customer Approval']}`:''].filter(Boolean).join('\n\n')};
        if (!values.title || values.title.length>250 || values.notes.length>4000) throw Error('RO Job title or notes exceed supported limits.');
        const result = mergeROValues(existing?{title:existing.title,status:existing.status,notes:existing.notes}:values,values,previous?.values);
        conflict ||= result.conflict;
        const id = existing?.id || sourceId(company+'/ro/'+number+'/job/'+jobKey);
        if (!existing || result.differences.length) nextLines.push({id,values:result.values,existing:!!existing});
        if (!existing) differences.push({field:`Job ${jobKey}`,before:'',after:values.title});
        differences.push(...result.differences.map(d=>({...d,field:`Job ${jobKey} ${d.field}`})));
        nextBaselineLines[jobKey]={id,values};
      }
      // Missing lines and existing customer/unit relationships are never changed.
      if (conflict) {held('Local and Lightspeed edits conflict; this entire RO is held');continue;}
      const nextBaseline = {values:{...baseline?.values,...incoming},lines:nextBaselineLines};
      const needsBaseline = !same(baseline,nextBaseline);
      if (order && !differences.length && !needsBaseline) {summary.alreadyCurrent++;continue;}
      if (!order) summary.added++; else if (differences.length) summary.updated++; else summary.baselines++;
      const id=order?.id||sourceId(company+'/ro/'+number);
      const data = order ? {...order.data,notes:merged.values.notes,status:merged.values.status,
        ...(Object.hasOwn(incoming,'roCategory')?{roCategory:merged.values.roCategory}:{})} : jobModel.parse({...emptyJob,
        firstName:row['Customer First Name']||row['Customer Search Name']||'',lastName:row['Customer Last Name']||'',phone:row['Customer Phone 1']||'',
        repairOrderIntake:true,ro:number,notes:incoming.notes,status:incoming.status,roCategory:incoming.roCategory||undefined,scheduleMode:'day',time:'',duration:0});
      changes.push({id,number,existing:!!order,version:order?.version,data,values:merged.values,lines:nextLines,
        baseline:nextBaseline,position:Math.max(0,...existingLines.map((line:any)=>line.position)),
        guard:{order,existingLines,baseline}});
      preview.push({number,name:!order?'New repair order':differences.length?'Repair order changes':'Establish source baseline',outcome:order?'update':'add',differences});
    } catch(error) {held(error instanceof Error?error.message:'Invalid source values');}
  }
  const hash = digest({bundle,changes,summary});
  return {summary,preview,hash,hasChanges:!!changes.length,write:async(tx:any)=>{
    for(const change of changes){
      if(change.existing){
        const updated=await tx`update service_jobs set data=${tx.json(change.data)},created_at=${change.values.created_at},
          repair_order_promised_at=${change.values.promised_at},version=version+1,updated_at=now()
          where id=${change.id} and version=${change.version} returning id`;
        if(!updated.length)throw new PlatformError(409,'An RO changed. Check both files again.');
      }else await tx`insert into service_jobs(id,data,calendar_eligible,created_at,repair_order_promised_at)
        values(${change.id},${tx.json(change.data)},false,${change.values.created_at},${change.values.promised_at})`;
      let position=change.position;
      for(const line of change.lines){
        if(line.existing)await tx`update repair_order_lines set title=${line.values.title},notes=${line.values.notes},status=${line.values.status} where id=${line.id} and order_id=${change.id}`;
        else await tx`insert into repair_order_lines(id,order_id,position,title,notes,status)
          values(${line.id},${change.id},${++position},${line.values.title},${line.values.notes},${line.values.status})`;
      }
      await tx`insert into repair_order_sync_sources(company_id,order_id,source_number,baseline)
        values(${company},${change.id},${change.number},${tx.json(change.baseline)})
        on conflict(company_id,source_number) do update set baseline=excluded.baseline,updated_at=now()`;
    }
    return changes.length;
  }};
}
