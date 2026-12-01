import React, { useRef, useState } from 'react';
import { api } from '../helpers/api';
import type { RepairOrderTile } from '../helpers/repairOrders';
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
  const saving = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function update(status: typeof choices[number]['status']) {
    if (saving.current || order.locked || status === order.status) return;
    saving.current = true;
    setPending(status);
    setError('');
    try {
      await api('jobs/workflow', { id: order.id, version: order.version, status });
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save status.');
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  return <div className={styles.statusControl}>
    <div className={styles.statusSwitch} role="group" aria-label={'Status for ' + order.number}
      aria-busy={pending !== null}>
      {choices.map(choice => <button key={choice.status} type="button"
        data-color={choice.color} aria-label={choice.status} title={choice.status}
        aria-pressed={order.status === choice.status} disabled={pending !== null || order.locked}
        onClick={() => void update(choice.status)}>{choice.label}</button>)}
    </div>
    {order.status === 'Canceled' && <small>Canceled</small>}
    {order.locked && <small>Locked after admin review</small>}
    {pending && <small role="status">Saving {pending}…</small>}
    {error && <div className={styles.statusError} role="alert">{error}
      <button type="button" onClick={onSaved}>Refresh orders</button>
    </div>}
  </div>;
}
