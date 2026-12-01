import {applyJobWorkflow} from './applyJobWorkflow';
import {emptyJob} from './jobModel';
import {workflowInput,nextStep} from './workflowModel';
import {mergeSheetJob} from './sheetMapping';
const id='11111111-1111-4111-8111-111111111111',groupId='22222222-2222-4222-8222-222222222222';
describe('Quick job workflow',()=>{
 const current={...emptyJob,status:'New' as const,notes:'Keep these notes',technician:'Existing technician',sourceSubmissionId:'123'};
 it('changes status without losing checklist, location, assignment or source identity',()=>{const updated=applyJobWorkflow(current,{id,version:1,status:'In Progress'},[]);expect(updated).toEqual({...current,status:'In Progress'});expect(current.status).toBe('New');expect(nextStep('New').status).toBe('In Progress');expect(nextStep('In Progress').status).toBe('Awaiting Parts');});
 it('uses the saved directory name and clears an assignment explicitly',()=>{const assigned=applyJobWorkflow(current,{id,version:1,assignmentId:groupId},[{id:groupId,kind:'group',name:'Service crew',memberIds:[],version:1}]);expect(assigned.technician).toBe('Service crew');expect(assigned.assignmentKind).toBe('group');expect(assigned.status).toBe('New');expect(applyJobWorkflow(assigned,{id,version:2,assignmentId:null},[]).technician).toBe('Unassigned');});
 it('rejects unknown assignments, invalid statuses and attempts to overwrite unrelated fields',()=>{expect(()=>applyJobWorkflow(current,{id,version:1,assignmentId:groupId},[])).toThrow();expect(workflowInput.safeParse({id,version:0,status:'In Progress'}).success).toBeFalse();expect(workflowInput.safeParse({id,version:1,status:'Invented'}).success).toBeFalse();expect(workflowInput.safeParse({id,version:1,status:'In Progress',data:{notes:'Overwrite'}}).success).toBeFalse();});
 it('does not silently reopen a cancelled appointment or let an unchanged sheet overwrite onsite progress',()=>{expect(()=>applyJobWorkflow({...current,appointment:'Cancelled',cancelledBy:'AB'},{id,version:1,status:'In Progress'},[])).toThrow();const onsite={...current,status:'In Progress' as const};expect(mergeSheetJob(onsite,current,current).data.status).toBe('In Progress');});
});