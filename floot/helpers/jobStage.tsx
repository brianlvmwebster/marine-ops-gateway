import type {JobData} from './jobModel';
import {storedStatusSchema} from './workflowModel';
// Preserve review metadata while adapting historical status names.
export function normalizeJobStage(data:JobData):JobData{return {...data,status:storedStatusSchema.parse(data.status)};}
