import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCalendar,availableSlots,calendarSettings} from '../production/dock-calendar.ts';
import {geocodeAddress} from '../scheduler/helpers/dockGoogle.tsx';

test('shared mailbox is pinned and ambiguous calendars fail closed',async()=>{
 const paths=[];
 const cal=createCalendar({token:async()=>'fixture',settings:{...calendarSettings,name:'Crew'},request:async url=>{paths.push(new URL(url).pathname);return Response.json(url.includes('/me?')?{mail:'brian@lakeviewwebster.com'}:{value:[{id:'a',name:'Crew',canEdit:true},{id:'b',name:'Crew',canEdit:true}]});}});
 await assert.rejects(()=>cal.connection(),/More than one/);
 assert.ok(paths.some(p=>p.includes('/users/dockcrew%40lakeviewwebster.com/calendars')));
 assert.ok(!paths.includes('/v1.0/me/calendars'));
});
test('wrong signed-in account cannot access shared calendar',async()=>{
 let calls=0;const cal=createCalendar({token:async()=>'fixture',request:async()=>{calls++;return Response.json({mail:'other@example.invalid'});}});
 await assert.rejects(()=>cal.connection(),/Connect brian/);assert.equal(calls,1);
});
test('retry ignores only its own reserved slot and honors configured hours',()=>{
 const event={transactionId:'same',start:{dateTime:'2035-06-15T22:00:00Z'},end:{dateTime:'2035-06-15T23:00:00Z'}};
 const window={days:[0,1,2,3,4,5,6],start:'18:00',end:'20:00'};
 assert.equal(availableSlots('2035-06-15',60,[event],0,undefined,window).length,1);
 assert.equal(availableSlots('2035-06-15',60,[event],0,'same',window).length,3);
});
test('existing transaction retry returns its original event without posting',async()=>{
 const methods=[];const entry={requestId:'request',start:'2035-06-15T11:00:00.000Z',duration:60};
 const cal=createCalendar({token:async()=>'fixture',now:()=>0,settings:{...calendarSettings,name:'Crew'},request:async(url,options)=>{
 methods.push(options.method||'GET');return Response.json(url.includes('/me?')?{mail:'brian@lakeviewwebster.com'}:url.includes('/calendarView?')?{value:[{id:'saved',transactionId:'request',start:{dateTime:entry.start},end:{dateTime:'2035-06-15T12:00:00Z'}}]}:{value:[{id:'calendar',name:'Crew',canEdit:true}]});
 }});
 assert.equal((await cal.reserve(entry)).id,'saved');assert.ok(!methods.includes('POST'));
 await assert.rejects(()=>cal.removeEvent({id:'event',calendarId:'calendar',mailbox:'other@example.invalid'}),/belongs to/);
});
test('geocoding validates provider response and stays disabled in staging',async()=>{
 const saved={...process.env};try{
 process.env.APP_ENV='production';process.env.GOOGLE_MAPS_API_KEY='fixture';
 assert.equal((await geocodeAddress('Webster',async()=>Response.json({status:'OK',results:[{geometry:{location:{lat:42,lng:-71}}}]}))).latitude,42);
 await assert.rejects(()=>geocodeAddress('Webster',async()=>Response.json({status:'REQUEST_DENIED'})),/API access/);
 await assert.rejects(()=>geocodeAddress('Webster',async()=>Response.json({status:'OK',results:[{geometry:{location:{lat:999,lng:-71}}}]})),/invalid coordinates/);
 process.env.APP_ENV='staging';await assert.rejects(()=>geocodeAddress('Webster'),/not configured/);
 }finally{process.env=saved;}
});

test('timed-out edit commits only after the same event confirms all requested values',async()=>{
 for(const mismatch of [false,true]){
  let desired;const methods=[];
  const cal=createCalendar({token:async()=>'fixture',request:async(url,options)=>{
   methods.push(options.method||'GET');
   if(url.includes('/me?'))return Response.json({mail:'brian@lakeviewwebster.com'});
   if(options.method==='PATCH'){desired=JSON.parse(options.body);throw new DOMException('Response lost','TimeoutError');}
   if(url.includes('isCancelled'))return Response.json({id:'event',...desired,...(mismatch?{start:{dateTime:'2035-06-16T15:00:00Z'}}:{}),isCancelled:false});
   return Response.json({id:'event','@odata.etag':'original'});
  }});
  const job={outlook:{id:'event',calendarId:'spring',mailbox:calendarSettings.mailbox},appointmentDate:'2035-06-15',appointmentTimeMinutes:630,workDescription:'test',address:'test'};
  if(mismatch)await assert.rejects(()=>cal.updateJob(job,30),/could not be confirmed/);else await cal.updateJob(job,30);
  assert.deepEqual(methods,['GET','GET','PATCH','GET']);
  assert.equal(desired.end.dateTime,'2035-06-15T15:00:00.000Z');
 }
});

import {isDockWorkOrder} from '../scheduler/helpers/dockRepairOrder.ts';
test('crew RO lookup requires the explicit Dock Work category',()=>{
 assert.equal(isDockWorkOrder({data:{roCategory:'Dock Work'}}),true);
 assert.equal(isDockWorkOrder({data:{'RO Category':' Dock Work '}}),true);
 for(const roCategory of ['', 'Service', 'Dock Work Other', 'dock work'])assert.equal(isDockWorkOrder({data:{roCategory}}),false);
 assert.equal(isDockWorkOrder({}),false);
});
