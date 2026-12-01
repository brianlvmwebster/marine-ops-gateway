import React from 'react';
import { repairLineIsChecked, type RepairChecklistItem } from '../helpers/repairOrders';
import styles from './RepairOrderTiles.module.css';
import { RepairStatusControl } from './RepairOrderStatusControl';
import { saveRepairLineStatus } from '../helpers/saveRepairLineStatus';

export function RepairOrderChecklist({ items, editing }: { items: RepairChecklistItem[];
  editing?: {company: string; orderId: string; version: number; locked: boolean; onSaved: () => void};
}) {
  if (!items.length) return <p className={styles.emptyChecklist}>No jobs on this order.</p>;
  return <ul className={styles.checklist} aria-label="Repair order job checklist">
    {items.map(item => <li key={item.id}>
      <label title={item.status}>
        <input type="checkbox" disabled checked={repairLineIsChecked(item.status)} />
        <span>{item.title}</span>
      </label>
      {editing && <RepairStatusControl key={item.id + ':' + editing.version} status={item.status}
        label={'Job status: ' + item.title} locked={editing.locked} onRefresh={editing.onSaved}
        onSave={async status => {
          await saveRepairLineStatus(editing.company, editing.orderId, editing.version, item.id, status);
          editing.onSaved();
        }}/>}
    </li>)}
  </ul>;
}
