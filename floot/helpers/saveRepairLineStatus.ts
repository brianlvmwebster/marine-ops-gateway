import type { RepairLine } from './repairOrders';

export async function saveRepairLineStatus(company: string, id: string, version: number,
  lineId: string, status: RepairLine['status']): Promise<{version: number; status: RepairLine['status']}> {
  const response = await fetch('/_api/repair-orders/line-status?companyId=' + encodeURIComponent(company), {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({id,version,lineId,status}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not save job status.');
  return result;
}
