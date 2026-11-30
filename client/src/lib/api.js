// Single place that knows where the FastAPI backend lives.
import {
  QueueResponseSchema,
  AssessmentDetailSchema,
  RepriceResponseSchema,
  QuoteResponseSchema,
} from './diagnosticsSchemas.js';
import { supabase } from './supabaseClient.js';

// Override in .env: VITE_API_URL=https://api.your-domain.com
const BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (!headers.Authorization && supabase?.auth) {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (data?.session?.access_token) headers.Authorization = `Bearer ${data.session.access_token}`;
  }

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...options,
      headers,
    });
  } catch (networkErr) {
    const fallbacks = [];
    if (BASE.includes('localhost:8000')) fallbacks.push(BASE.replace('localhost:8000', '127.0.0.1:8000'));
    if (BASE) fallbacks.push('');
    for (const altBase of fallbacks) {
      try {
        res = await fetch(`${altBase}${path}`, {
          ...options,
          headers,
        });
        break;
      } catch {}
    }
    if (!res) throw networkErr;
  }
  if (!res.ok) {
    let body = null;
    try {
      body = await res.json();
    } catch {
      /* body was not JSON */
    }
    const detail = body?.detail ?? body?.details ?? body?.message;
    const err = new Error(
      Array.isArray(detail)
        ? detail.map((item) => [item.loc?.slice(1).join('.') || item.field, item.msg || item.message].filter(Boolean).join(': ')).join('; ')
        : typeof detail === 'string'
        ? detail
        : detail?.message || `API ${res.status} ${path}`
    );
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json();
}

// -------------------------------------------------------------
// AI Diagnostics API Client
// -------------------------------------------------------------

function validateOrThrow(schema, data, contextMsg) {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    console.error(`Schema validation failed (${contextMsg}):`, parsed.error);
    throw new Error(`Data format error: Response from server does not match expected schema.`);
  }
  return parsed.data;
}

export async function getDiagnosticsQueue(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.status && params.status !== 'all') searchParams.set('status', params.status);
  if (params.category && params.category !== 'all') searchParams.set('category', params.category);
  if (params.minConfidence !== undefined) searchParams.set('min_confidence', params.minConfidence);
  if (params.maxConfidence !== undefined) searchParams.set('max_confidence', params.maxConfidence);
  if (params.urgency && params.urgency !== 'all') searchParams.set('urgency', params.urgency);
  if (params.cursor) searchParams.set('cursor', params.cursor);
  if (params.limit) searchParams.set('limit', params.limit);
  if (params.search) searchParams.set('search', params.search);

  const qs = searchParams.toString();
  const path = `/api/admin/diagnostics/assessments${qs ? `?${qs}` : ''}`;
  const raw = await apiFetch(path);
  return validateOrThrow(QueueResponseSchema, raw, 'getDiagnosticsQueue');
}

export async function getDiagnosticDetail(assessmentId) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}`);
  return validateOrThrow(AssessmentDetailSchema, raw, 'getDiagnosticDetail');
}

export async function reviewDiagnostic(assessmentId, { review_status, review_notes, changes = {} }) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}/review`, {
    method: 'POST',
    body: JSON.stringify({ review_status, review_notes, changes }),
  });
  return raw;
}

export async function repriceDiagnostic(assessmentId, { causes, parts, labor_hours }) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}/reprice`, {
    method: 'POST',
    body: JSON.stringify({ causes, parts, labor_hours }),
  });
  return validateOrThrow(RepriceResponseSchema, raw, 'repriceDiagnostic');
}

export async function rerunDiagnostic(assessmentId, { reason }) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}/rerun`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
  return raw;
}

export async function convertDiagnosticToQuote(assessmentId) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}/to-quote`, {
    method: 'POST',
  });
  return validateOrThrow(QuoteResponseSchema, raw, 'convertDiagnosticToQuote');
}

export async function submitDiagnosticFeedback(assessmentId, feedbackData) {
  const raw = await apiFetch(`/api/admin/diagnostics/assessments/${assessmentId}/feedback`, {
    method: 'POST',
    body: JSON.stringify(feedbackData),
  });
  return raw;
}

export async function getDispatchRecommendations(repairRequestId, limit = 3) {
  const raw = await apiFetch('/api/admin/dispatch/recommend', {
    method: 'POST',
    body: JSON.stringify({ repair_request_id: String(repairRequestId), limit }),
  });
  return raw;
}

// -------------------------------------------------------------
// Pricing API
// -------------------------------------------------------------

export async function getGlobalPricing() {
  return apiFetch('/api/admin/pricing/global');
}

export async function updateGlobalPricing(pricingData) {
  return apiFetch('/api/admin/pricing/global', {
    method: 'POST',
    body: JSON.stringify(pricingData),
  });
}

export async function getSpareParts(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.category) searchParams.set('category', params.category);
  if (params.active_only) searchParams.set('active_only', 'true');
  const qs = searchParams.toString();
  return apiFetch(`/api/admin/pricing/parts${qs ? `?${qs}` : ''}`);
}

export async function createSparePart(partData) {
  return apiFetch('/api/admin/pricing/parts', {
    method: 'POST',
    body: JSON.stringify(partData),
  });
}

export async function updateSparePart(sku, updates) {
  return apiFetch(`/api/admin/pricing/parts/${encodeURIComponent(sku)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function deleteSparePart(sku) {
  return apiFetch(`/api/admin/pricing/parts/${encodeURIComponent(sku)}`, {
    method: 'DELETE',
  });
}

// -------------------------------------------------------------
// Technicians API
// -------------------------------------------------------------

export async function getTechnicians() {
  return apiFetch('/api/admin/technicians');
}

export async function createTechnician(techData) {
  return apiFetch('/api/admin/technicians', {
    method: 'POST',
    body: JSON.stringify(techData),
  });
}

export async function updateTechnician(code, updates) {
  return apiFetch(`/api/admin/technicians/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function deleteTechnician(code) {
  return apiFetch(`/api/admin/technicians/${encodeURIComponent(code)}`, {
    method: 'DELETE',
  });
}

// -------------------------------------------------------------
// Smart Orders API
// -------------------------------------------------------------

export async function getOrders() {
  return apiFetch('/api/admin/orders');
}

export async function createOrder(orderData) {
  return apiFetch('/api/admin/orders', {
    method: 'POST',
    body: JSON.stringify(orderData),
  });
}

export async function updateOrder(orderId, updates) {
  return apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function deleteOrder(orderId) {
  return apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
    method: 'DELETE',
  });
}

export async function assignDispatch(orderId, techCode) {
  return apiFetch('/api/admin/dispatch/assign', {
    method: 'POST',
    body: JSON.stringify({ order_id: orderId, tech_code: techCode }),
  });
}

// -------------------------------------------------------------
// Copilot API
// -------------------------------------------------------------

export async function getCopilotStatus() {
  return apiFetch('/api/admin/copilot/status');
}

export async function runCopilotSelfTest() {
  return apiFetch('/api/admin/copilot/selftest', {
    method: 'POST',
  });
}

export async function verifyCopilotChange(changeId) {
  return apiFetch(`/api/admin/copilot/changes/${encodeURIComponent(changeId)}/verify`);
}

export async function applyCopilotChange(changeId) {
  return apiFetch(`/api/admin/copilot/changes/${encodeURIComponent(changeId)}/apply`, {
    method: 'POST',
  });
}

export async function undoCopilotChange(changeId, force = false) {
  return apiFetch(`/api/admin/copilot/changes/${encodeURIComponent(changeId)}/undo`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

// -------------------------------------------------------------
// Authentication & Staff Administration API
// -------------------------------------------------------------

export async function getMe(accessToken) {
  return apiFetch('/api/me', accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {});
}

export async function inviteStaffUser(payload) {
  return apiFetch('/api/admin/users/invite', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function getBranches() {
  return apiFetch('/api/admin/branches');
}

export async function recordAuditEvent(eventType, details = {}) {
  try {
    return await apiFetch('/api/auth/audit', {
      method: 'POST',
      body: JSON.stringify({
        event_type: eventType,
        details,
      }),
    });
  } catch (err) {
    // Graceful offline fallback
    return null;
  }
}

export async function queryTableNaturalLanguage(tableId, text, catalogue) {
  try {
    return await apiFetch('/api/ai/table-query', {
      method: 'POST',
      body: JSON.stringify({
        table_id: tableId,
        text,
        catalogue,
      }),
    });
  } catch (err) {
    const { parseTableQueryFallback } = await import('./tableCatalogue.js');
    return parseTableQueryFallback(tableId, text, catalogue);
  }
}

// -------------------------------------------------------------
// D1: Daily Ops Briefing API Client
// -------------------------------------------------------------

export async function getOpsBriefing(date = null) {
  const query = date ? `?date=${encodeURIComponent(date)}` : '';
  return await apiFetch(`/api/admin/briefing${query}`);
}

export async function regenerateOpsBriefing(payload = {}) {
  return await apiFetch('/api/admin/briefing/regenerate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitBriefingFeedback(briefingId, vote, reason = null) {
  return await apiFetch('/api/admin/briefing/feedback', {
    method: 'POST',
    body: JSON.stringify({
      briefing_id: briefingId,
      vote,
      reason,
    }),
  });
}

// -------------------------------------------------------------
// D4: "Why did this change?" KPI Explainer API Client
// -------------------------------------------------------------

export async function explainKpiMetric(metric, periodA = 'Last Month', periodB = 'Current Month') {
  return await apiFetch('/api/admin/analytics/explain', {
    method: 'POST',
    body: JSON.stringify({ metric, period_a: periodA, period_b: periodB }),
  });
}

// -------------------------------------------------------------
// D5: Monthly Executive Report Writer API Client
// -------------------------------------------------------------

export async function fetchMonthlyExecutiveReport(month = '2026-11') {
  return await apiFetch(`/api/admin/reports/monthly?month=${encodeURIComponent(month)}`);
}

export async function approveExecutiveReport(reportId, approvedBy = 'Admin') {
  return await apiFetch('/api/admin/reports/approve', {
    method: 'POST',
    body: JSON.stringify({ report_id: reportId, approved_by: approvedBy }),
  });
}

// -------------------------------------------------------------
// D9: Spare-parts Catalogue Assistant API Client
// -------------------------------------------------------------

export async function auditPartsCatalogue(parts = []) {
  return await apiFetch('/api/admin/parts/audit', {
    method: 'POST',
    body: JSON.stringify({ parts }),
  });
}

export async function simulatePartsPriceChange(parts = [], markupDeltaPct = 5.0) {
  return await apiFetch('/api/admin/parts/simulate', {
    method: 'POST',
    body: JSON.stringify({ parts, markup_delta_pct: markupDeltaPct }),
  });
}

// -------------------------------------------------------------
// Staff Administration, Customers & Audit Logs API Client
// -------------------------------------------------------------

export async function listAdminUsers() {
  const res = await apiFetch('/api/admin/users');
  return res.users;
}

export async function updateAdminUser(userId, data) {
  return await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function deleteAdminUser(userId) {
  return await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export async function listCustomers() {
  const res = await apiFetch('/api/admin/customers');
  return res.customers;
}

export async function createCustomer(data) {
  return await apiFetch('/api/admin/customers', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateCustomer(customerId, data) {
  return await apiFetch(`/api/admin/customers/${encodeURIComponent(customerId)}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function deleteCustomer(customerId) {
  return await apiFetch(`/api/admin/customers/${encodeURIComponent(customerId)}`, {
    method: 'DELETE',
  });
}

export async function listAuditLogs(params = {}) {
  const searchParams = new URLSearchParams();
  if (params.limit) searchParams.set('limit', params.limit);
  if (params.offset) searchParams.set('offset', params.offset);
  if (params.event_type) searchParams.set('event_type', params.event_type);
  if (params.actor_id) searchParams.set('actor_id', params.actor_id);
  if (params.actor_role && params.actor_role !== 'all') searchParams.set('actor_role', params.actor_role);

  const qs = searchParams.toString();
  const res = await apiFetch(`/api/admin/audit${qs ? `?${qs}` : ''}`);
  return res.data || [];
}

export async function undoAuditLogAction(logId) {
  return await apiFetch(`/api/admin/audit/${encodeURIComponent(logId)}/undo`, {
    method: 'POST',
  });
}

export async function redoAuditLogAction(logId) {
  return await apiFetch(`/api/admin/audit/${encodeURIComponent(logId)}/redo`, {
    method: 'POST',
  });
}






