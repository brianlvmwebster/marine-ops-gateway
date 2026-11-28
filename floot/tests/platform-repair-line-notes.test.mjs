import {test} from 'node:test';
import assert from 'node:assert/strict';
import {repairLineNotes} from '../helpers/repairLineNotes.ts';

test('imported metadata displays separately and survives note edits without losing sync identity',()=>{
 const original='Lightspeed Job ID: 001\n\nInspect engine\n\nCustomer reports vibration\n\nLightspeed job status: Ready to Work\n\nCustomer approval: Approved';
 const result=repairLineNotes(original);
 assert.deepEqual(result.fields.map(f=>f.value),['001','Ready to Work','Approved']);
 assert.equal(result.notes,'Inspect engine\n\nCustomer reports vibration');
 assert.equal(result.withNotes(result.notes),original);
 const changed=result.withNotes('Updated work notes');
 assert.match(changed,/^Lightspeed Job ID: 001\n/);
 assert.equal(repairLineNotes(changed).notes,'Updated work notes');
 assert.deepEqual(repairLineNotes(changed).fields,result.fields);
 assert.ok(result.withNotes('x'.repeat(result.notesLimit)).length<=4000);
 const empty=repairLineNotes(result.withNotes(''));
 assert.equal(empty.notes,'');
 assert.ok(empty.withNotes('x'.repeat(empty.notesLimit)).length<=4000);
});
test('ordinary, multiline and ambiguous note text remains editable and unchanged on save',()=>{
 for(const original of ['', 'Plain notes\r\nSecond line', 'Customer approval: Discussed\nCall customer again', 'Customer approval: Yes\n\nCustomer approval: Pending']){
  const result=repairLineNotes(original);assert.deepEqual(result.fields,[]);assert.equal(result.notes,original);assert.equal(result.withNotes(result.notes),original);
 }
 const original='Lightspeed Job ID: 002\r\n\r\nDescription\r\n\r\nLightspeed job status: Cashiered';
 const result=repairLineNotes(original);assert.equal(result.notes,'Description');assert.equal(result.withNotes(result.notes),original);
});

test('order-level Lightspeed status is separate and retains the larger order notes allowance',()=>{
 const original='Lightspeed status: Cashiered Repair Order / Cashiered';
 const result=repairLineNotes(original,10000);
 assert.equal(result.notes,'');
 assert.equal(result.fields[0].label,'Lightspeed status');
 assert.equal(result.withNotes(''),original);
 assert.equal(result.withNotes('x'.repeat(result.notesLimit)).length,10000);
});
