import React, { useState } from 'react';
import { companyUrl } from './CompanyWorkspace';
import { maxROExportBytes, maxROUploadBytes, type ROExportBundle, type ROExportKind, type ROExportRow } from '../helpers/roExport';

const labels = { ros: 'ROs', jobs: 'RO Jobs', units: 'RO Units' } as const;
const kinds = Object.keys(labels) as ROExportKind[];
type Review = {run:{id:string;status:string;summary:Record<string,number|string>};preview:{number:string;name:string;outcome:string;differences?:{field:string;before:string;after:string}[]}[]};
function parse(file:File,kind:ROExportKind){
  if(!/\.xlsx?$/i.test(file.name)||!file.size||file.size>maxROExportBytes)throw Error(`${labels[kind]} must be an .xls or .xlsx file up to 64 MB.`);
  return new Promise<ROExportRow[]>((resolve,reject)=>{
    const worker=new Worker(new URL('../helpers/roExport.worker.ts',import.meta.url),{type:'module'});
    const finish=()=>{clearTimeout(timer);worker.terminate();};
    const timer=setTimeout(()=>{finish();reject(Error(`Reading ${labels[kind]} took too long.`));},60000);
    worker.onmessage=({data})=>{finish();if(data.error)reject(Error(data.error));else resolve(data.rows);};
    worker.onerror=()=>{finish();reject(Error(`Could not read ${labels[kind]}.`));};
    file.arrayBuffer().then(bytes=>worker.postMessage({bytes,kind},[bytes])).catch(()=>{finish();reject(Error(`Could not open ${labels[kind]}.`));});
  });
}
export function ROSyncUpload({company,onRun}:{company:string;onRun:()=>void}){
  const [files,setFiles]=useState<Partial<Record<ROExportKind,File>>>({});
  const [selection,setSelection]=useState(0);
  const [review,setReview]=useState<{result:Review;bundle:ROExportBundle}|null>(null);
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [page,setPage]=useState(0),[filter,setFilter]=useState('all');
  async function request<T>(action:string,body:object):Promise<T>{
    const encoded=JSON.stringify(body);
    if(new Blob([encoded]).size>maxROUploadBytes)throw Error('The combined exports exceed the 28 MB upload limit. Export a smaller matching date range for all three files.');
    const response=await fetch(companyUrl('/_api/import-updates/ros/'+action,company),{method:'POST',headers:{'Content-Type':'application/json'},body:encoded});
    const result=await response.json();if(!response.ok)throw Error(result.error||'RO sync could not complete.');return result;
  }
  async function check(event:React.FormEvent){
    event.preventDefault();if(busy||!kinds.every(kind=>files[kind]))return;
    setBusy('Reading exports…');setError('');setMessage('');setReview(null);setPage(0);setFilter('all');
    try{
      const bundle={} as ROExportBundle;
      // Read sequentially to bound browser memory for large Lightspeed exports.
      for(const kind of kinds){setBusy(`Reading ${labels[kind]}…`);bundle[kind]=await parse(files[kind]!,kind);}
      setBusy('Checking all three exports…');
      const result=await request<Review>('check',{rows:[bundle]});setReview({result,bundle});
    }catch(failure){setError((failure as Error).message);}finally{setBusy('');onRun();}
  }
  async function apply(){
    if(!review||busy)return;setBusy('Applying RO sync…');setError('');
    try{const result=await request<{applied:number}>('apply',{id:review.result.run.id,rows:[review.bundle]});setMessage(`${result.applied.toLocaleString()} repair orders synced. Held conflicts and records outside these exports were left in place. Uploaded files have been cleared.`);setReview(null);setFiles({});setSelection(value=>value+1);}
    catch(failure){setError((failure as Error).message);}finally{setBusy('');onRun();}
  }
  const rows=review?.result.preview.filter(row=>filter==='all'||row.outcome===filter)||[];
  const summary=review?.result.run.summary;
  return <div className="import-customer">
    <p>Select all three Lightspeed exports for the same scope. Check them together, review the findings, then apply one RO sync.</p>
    <form key={selection} className="import-upload ro-sync-upload" onSubmit={check}>
      {kinds.map(kind=><label key={kind} htmlFor={'ro-sync-'+kind}>{labels[kind]} (.xls or .xlsx)
        <input id={'ro-sync-'+kind} type="file" accept=".xls,.xlsx" disabled={!!busy} onChange={event=>{setFiles({...files,[kind]:event.target.files?.[0]});setReview(null);setError('');setMessage('');}}/>
      </label>)}
      <button disabled={!!busy||!kinds.every(kind=>files[kind])} type="submit">Check all three files</button>
    </form>
    {busy&&<p role="status">{busy}</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {review&&summary&&<section className="import-review" aria-label="RO sync check results">
      <h3>Combined RO sync results</h3>
      <p role="status">{summary.compared} orders checked · {summary.added} new · {summary.updated} updates · {summary.baselines} baselines · {summary.conflicts} held conflicts · {summary.alreadyCurrent} already current</p>
      <p>{summary.roRows} RO rows · {summary.jobRows} job rows · {summary.unitRows} unit rows</p>
      <p>RO Units matches existing customers and units by customer number and VIN. It does not create or change customer/unit master records. Ambiguous matches hold the affected RO and its jobs.</p>
      <p>On the first sync, reviewed source values establish the baseline and may replace existing RO fields. Later syncs preserve local-only edits and hold conflicting changes. Missing orders and job lines are never deleted.</p>
      <label className="import-preview-filter">Show <select value={filter} onChange={event=>{setFilter(event.target.value);setPage(0);}}><option value="all">All findings</option><option value="add">New orders</option><option value="update">Updates and baselines</option><option value="conflict">Held conflicts</option></select></label>
      <ul className="import-preview">{rows.slice(page*25,(page+1)*25).map((row,index)=><li key={row.number+index}>
        <strong>RO {row.number}</strong> · {row.name}
        {row.differences?.length? <details><summary>Changed fields ({row.differences.length})</summary><ul>{row.differences.map((change,index)=><li key={index}>{change.field}: {change.before||'Blank'} → {change.after||'Blank'}</li>)}</ul></details>:null}
      </li>)}</ul>
      {rows.length>25&&<div className="import-preview-pagination"><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>{page*25+1}–{Math.min((page+1)*25,rows.length)} of {rows.length}</span><button disabled={(page+1)*25>=rows.length} onClick={()=>setPage(page+1)}>Next</button></div>}
      {review.result.run.status==='pending'?<button type="button" className="workspace-primary" disabled={!!busy} onClick={apply}>Apply combined RO sync</button>:<p>No changes are available to apply.</p>}
    </section>}
  </div>;
}
