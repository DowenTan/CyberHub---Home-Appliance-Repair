import React from 'react';

const PLAN_TIER_OPTIONS = [
  { id: 'member', label: 'Member' },
  { id: 'essential', label: 'Essential' },
  { id: 'plus', label: 'Plus' },
  { id: 'premier', label: 'Premier' },
];

const APPLIANCE_CATEGORIES = [
  'Refrigerator',
  'Washing Machine',
  'Dryer',
  'Air Conditioner',
  'Dishwasher',
  'Gas Hob / Oven',
  'Water Heater',
  'Microwave',
];

function toList(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    return val.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export default function TechnicianHrAttributesSection({ value, onChange, showDerived = false }) {
  const tiers = toList(value.planTiersServed ?? ['member', 'essential']);
  const categories = toList(value.applianceCategoriesCertified);
  const vanStockStr = Array.isArray(value.vehicleVanStock)
    ? value.vehicleVanStock.join(', ')
    : value.vehicleVanStock || '';
  const langsStr = Array.isArray(value.languagesSpoken)
    ? value.languagesSpoken.join(', ')
    : value.languagesSpoken || 'English';

  const toggleItem = (arr, item) =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  const derived = value.derivedMetrics || {};
  const slaByTier = derived.slaComplianceByTier || {};

  return (
    <div
      style={{
        marginTop: '14px',
        padding: '12px',
        borderRadius: '10px',
        background: 'rgba(15, 23, 42, 0.55)',
        border: '1px solid rgba(56, 189, 248, 0.22)',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ fontSize: '12px', fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
        HR & Dispatch Qualification Attributes
      </div>

      {/* Plan Tiers Served */}
      <div>
        <span className="modal-label" style={{ display: 'block', marginBottom: '4px' }}>Plan Tiers Served</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {PLAN_TIER_OPTIONS.map((t) => {
            const active = tiers.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onChange({ ...value, planTiersServed: toggleItem(tiers, t.id) })}
                style={{
                  padding: '4px 10px',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  cursor: 'pointer',
                  border: active ? '1px solid #38bdf8' : '1px solid rgba(255,255,255,0.14)',
                  background: active ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255,255,255,0.04)',
                  color: active ? '#7dd3fc' : '#cbd5e1',
                  fontWeight: active ? 600 : 400,
                }}
              >
                {active ? '✓ ' : '+ '}
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Skill Grade, Employment Type, ID/Background Status */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
        <div>
          <span className="modal-label">Skill Grade</span>
          <select
            className="ch-select"
            value={value.skillGrade || 'technician'}
            onChange={(e) => onChange({ ...value, skillGrade: e.target.value })}
          >
            <option value="junior">Junior</option>
            <option value="technician">Technician</option>
            <option value="senior">Senior</option>
            <option value="master">Master</option>
          </select>
        </div>
        <div>
          <span className="modal-label">Employment Type</span>
          <select
            className="ch-select"
            value={value.employmentType || 'full_time'}
            onChange={(e) => onChange({ ...value, employmentType: e.target.value })}
          >
            <option value="full_time">Full-time</option>
            <option value="part_time">Part-time</option>
            <option value="contractor">Contractor</option>
          </select>
        </div>
        <div>
          <span className="modal-label">ID & Background</span>
          <select
            className="ch-select"
            value={value.idBackgroundStatus || 'pending'}
            onChange={(e) => onChange({ ...value, idBackgroundStatus: e.target.value })}
          >
            <option value="pending">Pending</option>
            <option value="verified">Verified</option>
            <option value="expired">Expired</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Appliance Categories Certified */}
      <div>
        <span className="modal-label" style={{ display: 'block', marginBottom: '4px' }}>
          Appliance Categories Certified (Linked to Certifications)
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
          {APPLIANCE_CATEGORIES.map((cat) => {
            const active = categories.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => onChange({ ...value, applianceCategoriesCertified: toggleItem(categories, cat) })}
                style={{
                  padding: '3px 8px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  cursor: 'pointer',
                  border: active ? '1px solid #2ed573' : '1px solid rgba(255,255,255,0.12)',
                  background: active ? 'rgba(46, 213, 115, 0.2)' : 'rgba(255,255,255,0.04)',
                  color: active ? '#6ee7b7' : '#cbd5e1',
                }}
              >
                {active ? '✓ ' : '+ '}
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Clearances & Eligibility Checkboxes */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', fontSize: '12px', color: '#e2e8f0' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(value.gasElectricalClearance)}
            onChange={(e) => onChange({ ...value, gasElectricalClearance: e.target.checked })}
          />
          Gas & Electrical Clearance
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(value.preventiveMaintenanceQualified)}
            onChange={(e) => onChange({ ...value, preventiveMaintenanceQualified: e.target.checked })}
          />
          Preventive Maintenance Qualified
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={Boolean(value.afterHoursOnCall)}
            onChange={(e) => onChange({ ...value, afterHoursOnCall: e.target.checked })}
          />
          After-hours & On-call Eligible
        </label>
      </div>

      {/* Roster Slot, Max Concurrent Jobs, Service Radius */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: '8px' }}>
        <div>
          <span className="modal-label">On-call Roster Slot</span>
          <input
            type="text"
            className="ch-input"
            placeholder="e.g. Shift-B / Sat 18:00-23:00"
            value={value.onCallRosterSlot || ''}
            onChange={(e) => onChange({ ...value, onCallRosterSlot: e.target.value })}
          />
        </div>
        <div>
          <span className="modal-label">Max Concurrent Jobs</span>
          <input
            type="number"
            min={1}
            max={20}
            className="ch-input"
            value={value.maxConcurrentJobs ?? 3}
            onChange={(e) => onChange({ ...value, maxConcurrentJobs: Number(e.target.value || 1) })}
          />
        </div>
        <div>
          <span className="modal-label">Service Radius (km)</span>
          <input
            type="number"
            min={1}
            max={500}
            className="ch-input"
            value={value.serviceRadiusKm ?? 25}
            onChange={(e) => onChange({ ...value, serviceRadiusKm: Number(e.target.value || 1) })}
          />
        </div>
      </div>

      {/* Van Stock & Languages */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
        <div>
          <span className="modal-label">Vehicle & Van Stock (comma-separated)</span>
          <input
            type="text"
            className="ch-input"
            placeholder="e.g. Thermostat, Drain Pump, R32 Refrigerant"
            value={vanStockStr}
            onChange={(e) =>
              onChange({
                ...value,
                vehicleVanStock: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
              })
            }
          />
        </div>
        <div>
          <span className="modal-label">Languages Spoken (comma-separated)</span>
          <input
            type="text"
            className="ch-input"
            placeholder="e.g. English, Bahasa Melayu, Mandarin"
            value={langsStr}
            onChange={(e) =>
              onChange({
                ...value,
                languagesSpoken: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
              })
            }
          />
        </div>
      </div>

      {/* Derived Read-Only Metrics from Real Jobs */}
      {showDerived && (
        <div
          style={{
            marginTop: '4px',
            padding: '10px',
            borderRadius: '8px',
            background: 'rgba(2, 6, 23, 0.65)',
            border: '1px solid rgba(148, 163, 184, 0.2)',
          }}
        >
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#a78bfa', textTransform: 'uppercase', marginBottom: '8px' }}>
            Derived From Real Jobs (Read-Only)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '11.5px', color: '#cbd5e1' }}>
            <div>
              <div style={{ color: '#94a3b8' }}>First-Time-Fix Rate</div>
              <strong style={{ color: '#f8fafc' }}>
                {derived.firstTimeFixRate != null ? `${derived.firstTimeFixRate}%` : 'N/A'}
              </strong>
            </div>
            <div>
              <div style={{ color: '#94a3b8' }}>Callback / Rework Rate</div>
              <strong style={{ color: '#f8fafc' }}>
                {derived.callbackReworkRate != null ? `${derived.callbackReworkRate}%` : '0%'}
              </strong>
            </div>
            <div>
              <div style={{ color: '#94a3b8' }}>Subscriber CSAT (Paid)</div>
              <strong style={{ color: '#fbbf24' }}>
                {derived.subscriberCsat != null ? `★ ${derived.subscriberCsat}` : 'N/A'}
                {derived.payPerVisitRating != null ? ` (PAYG ★ ${derived.payPerVisitRating})` : ''}
              </strong>
            </div>
            <div>
              <div style={{ color: '#94a3b8' }}>Jobs Completed</div>
              <strong style={{ color: '#f8fafc' }}>{derived.jobsCompleted ?? value.completedJobs ?? 0}</strong>
            </div>
            <div>
              <div style={{ color: '#94a3b8' }}>Avg Completion Time</div>
              <strong style={{ color: '#f8fafc' }}>
                {derived.avgCompletionMinutes != null ? `${derived.avgCompletionMinutes} min` : 'N/A'}
              </strong>
            </div>
            <div>
              <div style={{ color: '#94a3b8' }}>Plan Quota Visits</div>
              <strong style={{ color: '#f8fafc' }}>{derived.visitsConsumedAgainstQuotas ?? 0}</strong>
            </div>
          </div>
          <div style={{ marginTop: '8px', fontSize: '11px', color: '#94a3b8', display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <span>SLA by Tier:</span>
            {PLAN_TIER_OPTIONS.map((t) => (
              <span key={t.id} style={{ color: '#e2e8f0' }}>
                {t.label}:{' '}
                <strong>{slaByTier[t.id] != null ? `${slaByTier[t.id]}%` : '—'}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
