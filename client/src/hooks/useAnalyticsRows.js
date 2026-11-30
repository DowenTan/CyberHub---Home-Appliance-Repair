import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export function useAnalyticsRows(path) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return;
    let current = true;
    apiFetch(path).then((rows) => {
      if (!Array.isArray(rows)) throw new Error('The report response was incomplete.');
      if (current) setResult({ path, attempt, rows });
    }).catch((error) => {
      if (current) setResult({ path, attempt, error: error.message || 'Could not load this report.' });
    });
    return () => { current = false; };
  }, [path, attempt]);
  const active = result?.path === path && result.attempt === attempt ? result : null;
  return { rows: active?.rows || [], loading: Boolean(path && !active), error: active?.error, retry: () => setAttempt((n) => n + 1) };
}
