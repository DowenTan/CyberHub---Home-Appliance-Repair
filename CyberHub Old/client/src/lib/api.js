// Single place that knows where the FastAPI backend lives.
// Override in .env:  VITE_API_URL=https://api.your-domain.com
const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export async function apiFetch(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    let detail = null;
    try {
      detail = (await res.json()).detail;
    } catch {
      /* body was not JSON */
    }
    const err = new Error(
      typeof detail === 'string' ? detail : detail?.message || `API ${res.status} ${path}`
    );
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json();
}
