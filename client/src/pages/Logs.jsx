import { useEffect, useState } from 'react';
import { useDashboardStore } from '../store/useDashboardStore';
import { useAuthStore } from '../store/useAuthStore';
import SmartTable from '../components/SmartTable';
import { canUndoLogs, isNormalAdmin } from '../lib/adminPermissions';

export default function Logs() {
  const { auditLogs, fetchSupabaseData, undoLogAction, redoLogAction, loadErrors } = useDashboardStore();
  const profile = useAuthStore((state) => state.profile);
  const userId = useAuthStore((state) => state.user?.id || state.profile?.id);
  const allowUndo = !profile || canUndoLogs(profile);
  const ownOnly = Boolean(profile && isNormalAdmin(profile));
  const [actor, setActor] = useState('all');
  const [undoingId, setUndoingId] = useState(null);
  const [undoError, setUndoError] = useState('');
  useEffect(() => { fetchSupabaseData(); }, [fetchSupabaseData]);

  async function handleUndo(logId) {
    setUndoError('');
    setUndoingId(logId);
    try {
      await undoLogAction(logId);
    } catch (err) {
      setUndoError(err?.message || 'Could not undo this action.');
    } finally {
      setUndoingId(null);
    }
  }

  async function handleRedo(logId) {
    setUndoError('');
    setUndoingId(logId);
    try {
      await redoLogAction(logId);
    } catch (err) {
      setUndoError(err?.message || 'Could not redo this action.');
    } finally {
      setUndoingId(null);
    }
  }

  const columns = [
    { key: 'time', label: 'Recorded at' },
    { key: 'actorName', label: 'Actor' },
    { key: 'action', label: 'Event' },
    { key: 'target', label: 'Record' },
    { key: 'details', label: 'Details' },
    {
      key: 'undo',
      label: 'Action',
      sortable: false,
      render: (row) => {
        const actionStr = String(row.action || '');
        const isUndoEntry = actionStr.endsWith('.undo') || actionStr === 'audit.undo';
        const isRedoEntry = actionStr.endsWith('.redo') || actionStr === 'audit.redo';
        if (isRedoEntry || row.status === 'redone') return <span className="sub-cell">Redone</span>;
        if (isUndoEntry) {
          return (
            <button
              type="button"
              className="btn-action-edit"
              title="Redo this action"
              aria-label="Redo this action"
              disabled={undoingId === row.id}
              onClick={(e) => {
                e.stopPropagation();
                void handleRedo(row.id);
              }}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 14 20 9 15 4" />
                <path d="M4 20v-7a4 4 0 0 1 4-4h12" />
              </svg>
            </button>
          );
        }
        if (row.status === 'undone') return <span className="sub-cell">Undone</span>;
        return (
          <button
            type="button"
            className="btn-action-edit"
            title="Undo this action"
            aria-label="Undo this action"
            disabled={undoingId === row.id}
            onClick={(e) => {
              e.stopPropagation();
              void handleUndo(row.id);
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 14 4 9 9 4" />
              <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
            </svg>
          </button>
        );
      },
    },
  ];

  const mine = (row) => row.isCurrentUser || (userId && row.actorId === userId);
  const baseLogs = ownOnly ? auditLogs.filter(mine) : auditLogs;
  const visible = baseLogs.filter((row) => actor === 'all' || (actor === 'me' ? mine(row) : row.actorRole === actor));
  const displayColumns = allowUndo ? columns : columns.filter((col) => col.key !== 'undo');
  const roles = [...new Set(baseLogs.map((row) => row.actorRole).filter(Boolean))];
  function exportCsv() {
    const csvCols = columns.filter((col) => col.key !== 'undo');
    const escape = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
    const rows = [csvCols.map((col) => col.label), ...visible.map((row) => csvCols.map((col) => row[col.key]))];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(escape).join(',')).join('\r\n')], { type: 'text/csv' }));
    link.download = 'audit-events.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }
  return <main className="page-wrapper"><header className="page-header"><h1>Audit history</h1>
    <button onClick={exportCsv} disabled={!visible.length}>Export CSV</button></header>
    {loadErrors?.auditLogs && <p role="alert">Could not refresh audit history.</p>}
    {undoError && <p role="alert">{undoError}</p>}
    <label>Actor <select value={actor} onChange={(event) => setActor(event.target.value)}>
      <option value="all">All actors</option><option value="me">My events</option>
      {roles.map((role) => <option value={role} key={role}>{role.replaceAll('_', ' ')}</option>)}</select></label>
    <p>{visible.length} events{ownOnly ? ' · Read-only (Own Actions)' : ''}</p><SmartTable data={visible} columns={displayColumns} tableId="audit-logs" />
  </main>;
}
