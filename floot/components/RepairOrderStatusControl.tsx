import React, { useRef, useState } from 'react';
import { api } from '../helpers/api';
import type { RepairOrderTile, RepairLine } from '../helpers/repairOrders';
import styles from './RepairOrderTiles.module.css';

const choices = [
  { status: 'New', label: 'New', color: 'gold' },
  { status: 'In Progress', label: 'IP', color: 'blue' },
  { status: 'Awaiting Parts', label: 'Parts', color: 'orange' },
  { status: 'Done', label: 'Done', color: 'green' },
] as const;

export function RepairOrderStatusControl({ order, onSaved }: {
  order: RepairOrderTile; onSaved: () => void;
}) {
  return <RepairStatusControl status={order.status} label={'Status for ' + order.number} locked={order.locked}
    onRefresh={onSaved} onSave={async status => {
      await api('jobs/workflow', {id:order.id,version:order.version,status});
      onSaved();
    }}/>;
}

export function RepairStatusControl({status, label, locked, disabled = false, onSave, onRefresh, allowCancel = false}: {
  status: RepairLine['status']; label: string; locked: boolean; disabled?: boolean;
  onSave: (status: RepairLine['status']) => Promise<void>; onRefresh?: () => void; allowCancel?: boolean;
}) {
  const saving = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function update(nextStatus: RepairLine['status']) {
    if (saving.current || locked || disabled || nextStatus === status) return;
    saving.current = true;
    setPending(nextStatus);
    setError('');
    try {
      await onSave(nextStatus);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save status.');
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  return <div className={styles.statusControl}>
    <div className={styles.statusSwitch} role="group" aria-label={label}
      aria-busy={pending !== null}>
      {choices.map(choice => <button key={choice.status} type="button"
        data-color={choice.color} aria-label={choice.status} title={choice.status}
        aria-pressed={status === choice.status} disabled={pending !== null || locked || disabled}
        onClick={() => void update(choice.status)}>{choice.label}</button>)}
    </div>
    {status === 'Canceled' && <small>Canceled</small>}
    {locked && <small>Locked after admin review</small>}
    {allowCancel && !locked && status !== 'Canceled' && <button className={styles.cancelLine} type="button"
      disabled={disabled || pending !== null} onClick={() => void update('Canceled')}>Cancel job</button>}
    {pending && <small role="status">Saving {pending}…</small>}
    {error && <div className={styles.statusError} role="alert">{error}
      {onRefresh && <button type="button" onClick={onRefresh}>Refresh orders</button>}
    </div>}
  </div>;
}
