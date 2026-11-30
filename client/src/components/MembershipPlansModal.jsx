import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.js';

const DEFAULT_TIERS = [
  {
    id: 'member', name: 'Member', monthly_rm: 0, annual_rm: 0, monthly_total_rm: 0, annual_total_rm: 0,
    appliances_covered: 0, included_visits_per_year: 0, rollover_max_visits: 0, waiting_period_days: 0,
    diagnostic_fee: 'Standard', labour: 'Standard rate', parts: 'Standard', emergency_multiplier: 'Applies',
    response_target: 'Normal queue', preventive_service_per_year: 0, repair_warranty: '30 days', extras: 'Booking and chat',
  },
  {
    id: 'essential', name: 'Essential', monthly_rm: 25, annual_rm: 249, monthly_total_rm: 27, annual_total_rm: 268.92,
    appliances_covered: 2, included_visits_per_year: 2, rollover_max_visits: 0, waiting_period_days: 14,
    diagnostic_fee: 'Waived on included visits', labour: '10% off', parts: '5% off', emergency_multiplier: 'Applies',
    response_target: 'Normal', preventive_service_per_year: 0, repair_warranty: '90 days', extras: 'Booking and chat',
  },
  {
    id: 'plus', name: 'Plus', monthly_rm: 59, annual_rm: 599, monthly_total_rm: 63.72, annual_total_rm: 646.92,
    appliances_covered: 5, included_visits_per_year: 4, rollover_max_visits: 1, waiting_period_days: 21,
    diagnostic_fee: 'Waived', labour: '25% off', parts: '15% off', emergency_multiplier: 'Waived once a year',
    response_target: 'Priority, offer within 60 min (URGENT SLA)', preventive_service_per_year: 1, repair_warranty: '6 months', extras: 'Priority chat',
  },
  {
    id: 'premier', name: 'Premier (whole home)', monthly_rm: 119, annual_rm: 1199, monthly_total_rm: 128.52, annual_total_rm: 1294.92,
    appliances_covered: 10, included_visits_per_year: 8, rollover_max_visits: 2, waiting_period_days: 30,
    diagnostic_fee: 'Waived', labour: 'Included up to the visit quota', parts: '25% off, plus RM 800 cap/claim', emergency_multiplier: 'Waived',
    response_target: 'Priority, offer within 15 min (CRITICAL SLA)', preventive_service_per_year: 2, repair_warranty: '12 months', extras: 'Dedicated support, loan unit for fridge or washer, price lock',
  },
];

const DEFAULT_ROLES = [
  { role: 'super_admin', plans_manage: true, assign_customer: true, set_tech_tiers: true, view_sla_csat: true, billing_refund: true },
  { role: 'admin', plans_manage: true, assign_customer: true, set_tech_tiers: true, view_sla_csat: true, billing_refund: true },
  { role: 'branch_admin', plans_manage: false, assign_customer: true, set_tech_tiers: true, view_sla_csat: true, billing_refund: false },
  { role: 'hr_manager', plans_manage: false, assign_customer: false, set_tech_tiers: true, view_sla_csat: true, billing_refund: false },
  { role: 'executive', plans_manage: false, assign_customer: false, set_tech_tiers: false, view_sla_csat: true, billing_refund: false },
  { role: 'technician', plans_manage: false, assign_customer: false, set_tech_tiers: false, view_sla_csat: true, billing_refund: false },
  { role: 'customer', plans_manage: false, assign_customer: true, set_tech_tiers: false, view_sla_csat: false, billing_refund: true },
];

export default function MembershipPlansModal({ isOpen, onClose }) {
  const [tiers, setTiers] = useState(DEFAULT_TIERS);
  const [roles, setRoles] = useState(DEFAULT_ROLES);
  const [quoteTier, setQuoteTier] = useState('plus');
  const [quoteCycle, setQuoteCycle] = useState('annual');
  const [daysUsed, setDaysUsed] = useState(0);
  const [quote, setQuote] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    apiFetch('/api/membership/plans')
      .then((res) => {
        if (Array.isArray(res?.tiers)) setTiers(res.tiers);
        if (Array.isArray(res?.role_matrix)) setRoles(res.role_matrix);
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    apiFetch('/api/membership/quote', {
      method: 'POST',
      body: JSON.stringify({ tier_id: quoteTier, billing_cycle: quoteCycle, days_used: Number(daysUsed) || 0 }),
    })
      .then((res) => setQuote(res))
      .catch(() => setQuote(null));
  }, [isOpen, quoteTier, quoteCycle, daysUsed]);

  if (!isOpen) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(1, 6, 22, 0.82)',
        backdropFilter: 'blur(6px)',
        zIndex: 2300,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '18px',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Membership Plans & Governance"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(1060px, 94vw)',
          maxHeight: '88vh',
          overflowY: 'auto',
          background: 'linear-gradient(145deg, #051340, #01081f)',
          border: '1px solid rgba(255, 115, 0, 0.45)',
          borderRadius: '14px',
          padding: '22px 24px',
          color: '#f8fafc',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '12px', marginBottom: '14px' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '18px', color: '#ff7300' }}>Membership & Subscription Tiers</h2>
            <p style={{ margin: '4px 0 0', fontSize: '11.5px', color: '#94a3b8' }}>
              Illustrative starting prices (calibrate against parts costs, technician hours, and claim rates). Malaysian 8% SST (`core/tax.py`) applies to invoices.
            </p>
          </div>
          <button type="button" className="btn-small outline" onClick={onClose}>Close</button>
        </div>

        {/* Comparison Table */}
        <div style={{ overflowX: 'auto', marginBottom: '18px' }}>
          <table className="orders-table" style={{ width: '100%', fontSize: '12px' }}>
            <thead>
              <tr>
                <th>Feature</th>
                {tiers.map((t) => (
                  <th key={t.id} style={{ color: t.id === 'premier' ? '#f59e0b' : t.id === 'plus' ? '#38bdf8' : '#f8fafc' }}>
                    {t.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr><td>Price (excl. SST)</td>{tiers.map((t) => <td key={t.id}>{t.monthly_rm === 0 ? 'Free' : `RM ${t.monthly_rm}/mo or RM ${t.annual_rm}/yr`}</td>)}</tr>
              <tr><td>Total incl. 8% SST</td>{tiers.map((t) => <td key={t.id} style={{ color: '#2ed573', fontWeight: 600 }}>{t.monthly_rm === 0 ? 'RM 0.00' : `RM ${Number(t.monthly_total_rm).toFixed(2)}/mo · RM ${Number(t.annual_total_rm).toFixed(2)}/yr`}</td>)}</tr>
              <tr><td>Appliances covered</td>{tiers.map((t) => <td key={t.id}>{t.appliances_covered || 'None (pay per visit)'}</td>)}</tr>
              <tr><td>Included visits / yr</td>{tiers.map((t) => <td key={t.id}>{t.included_visits_per_year} (Rollover: {t.rollover_max_visits})</td>)}</tr>
              <tr><td>Waiting period</td>{tiers.map((t) => <td key={t.id}>{t.waiting_period_days ? `${t.waiting_period_days} days` : 'None'}</td>)}</tr>
              <tr><td>Diagnostic fee</td>{tiers.map((t) => <td key={t.id}>{t.diagnostic_fee}</td>)}</tr>
              <tr><td>Labour</td>{tiers.map((t) => <td key={t.id}>{t.labour}</td>)}</tr>
              <tr><td>Parts</td>{tiers.map((t) => <td key={t.id}>{t.parts}</td>)}</tr>
              <tr><td>Emergency multiplier</td>{tiers.map((t) => <td key={t.id}>{t.emergency_multiplier}</td>)}</tr>
              <tr><td>Response target</td>{tiers.map((t) => <td key={t.id}>{t.response_target}</td>)}</tr>
              <tr><td>Preventive service</td>{tiers.map((t) => <td key={t.id}>{t.preventive_service_per_year ? `${t.preventive_service_per_year} per year` : 'None'}</td>)}</tr>
              <tr><td>Repair warranty</td>{tiers.map((t) => <td key={t.id}>{t.repair_warranty}</td>)}</tr>
              <tr><td>Extras</td>{tiers.map((t) => <td key={t.id}>{t.extras}</td>)}</tr>
            </tbody>
          </table>
        </div>

        {/* Plan Rules & SST / Pro-Rata Calculator */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px', marginBottom: '18px' }}>
          <div style={{ background: 'rgba(2, 9, 33, 0.75)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '14px', fontSize: '12px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', color: '#38bdf8' }}>Plan Rules</h3>
            <ul style={{ margin: 0, paddingLeft: '16px', display: 'flex', flexDirection: 'column', gap: '5px', color: '#cbd5e1' }}>
              <li><strong>Waiting period:</strong> 14 to 30 days before claims.</li>
              <li><strong>Pre-existing faults:</strong> Excluded (requires intake photos & notes at enrolment).</li>
              <li><strong>Exclusions:</strong> Cosmetic damage, misuse, unauthorised repair, force majeure.</li>
              <li><strong>Fair use:</strong> Annual visit quota with rollover (1 on Plus, 2 on Premier).</li>
              <li><strong>Billing:</strong> Auto-renewal with cancellation & pro-rata refund.</li>
              <li><strong>Tax:</strong> 8% Malaysian SST via `core/tax.py`.</li>
            </ul>
          </div>

          <div style={{ background: 'rgba(2, 9, 33, 0.75)', border: '1px solid rgba(255,115,0,0.3)', borderRadius: '10px', padding: '14px', fontSize: '12px' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: '14px', color: '#ff7300' }}>SST Invoice & Pro-Rata Refund Calculator</h3>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
              <select className="ch-input" value={quoteTier} onChange={(e) => setQuoteTier(e.target.value)} style={{ flex: 1 }}>
                <option value="essential">Essential</option>
                <option value="plus">Plus</option>
                <option value="premier">Premier</option>
              </select>
              <select className="ch-input" value={quoteCycle} onChange={(e) => setQuoteCycle(e.target.value)} style={{ flex: 1 }}>
                <option value="monthly">Monthly</option>
                <option value="annual">Annual</option>
              </select>
              <input
                type="number"
                className="ch-input"
                min={0}
                max={365}
                value={daysUsed}
                onChange={(e) => setDaysUsed(e.target.value)}
                placeholder="Days used"
                style={{ width: '95px' }}
              />
            </div>
            {quote && (
              <div style={{ color: '#e2e8f0', lineHeight: 1.6 }}>
                <div>Subtotal: <strong>RM {Number(quote.subtotal_rm).toFixed(2)}</strong> · 8% SST: <strong>RM {Number(quote.tax_rm).toFixed(2)}</strong></div>
                <div>Total Invoice: <strong style={{ color: '#2ed573' }}>RM {Number(quote.total_rm).toFixed(2)}</strong></div>
                <div>Pro-Rata Refund ({daysUsed} days used): <strong style={{ color: '#38bdf8' }}>RM {Number(quote.pro_rata_refund_rm).toFixed(2)}</strong></div>
              </div>
            )}
          </div>
        </div>

        {/* Role Matrix */}
        <h3 style={{ margin: '0 0 8px', fontSize: '14px', color: '#f59e0b' }}>Role Governance Matrix</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="orders-table" style={{ width: '100%', fontSize: '11.5px' }}>
            <thead>
              <tr>
                <th>Role</th>
                <th>Manage Plans</th>
                <th>Assign Customer</th>
                <th>Set Tech Tiers</th>
                <th>View SLA & CSAT</th>
                <th>Billing & Refund</th>
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => (
                <tr key={r.role}>
                  <td className="mono">{r.role}</td>
                  <td>{r.plans_manage ? '✓' : '—'}</td>
                  <td>{r.assign_customer ? '✓' : '—'}</td>
                  <td>{r.set_tech_tiers ? '✓' : '—'}</td>
                  <td>{r.view_sla_csat ? '✓' : '—'}</td>
                  <td>{r.billing_refund ? '✓' : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
