export function isDockWorkOrder(job: {data?: {roCategory?: unknown; 'RO Category'?: unknown}}) {
 return String(job.data?.roCategory ?? job.data?.['RO Category'] ?? '').trim() === 'Dock Work';
}
