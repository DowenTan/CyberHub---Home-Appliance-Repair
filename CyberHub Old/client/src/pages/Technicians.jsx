import { useEffect, useState } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';
import SmartTable from '../components/SmartTable.jsx';
import { apiFetch } from '../lib/api.js';

const CERT_COLORS = { verified: '#2ed573', pending: '#ff7300', expired: '#ff4757', rejected: '#9ca3af' };

const CertBadges = ({ certs = [] }) => {
  if (!certs.length) return <span className="mono" style={{ color: '#9ca3af' }}>—</span>;
  const count = (status) => certs.filter((c) => c.status === status).length;
  const tooltip = certs
    .map((c) => `${c.title} - ${c.issuer || 'n/a'} [${c.status}${c.expiresOn ? `, exp ${c.expiresOn}` : ''}]`)
    .join('\n');
  return (
    <span className="mono" title={tooltip} style={{ cursor: 'help', fontSize: '12px', whiteSpace: 'nowrap' }}>
      {Object.keys(CERT_COLORS).map((status) =>
        count(status) ? (
          <span key={status} style={{ color: CERT_COLORS[status], marginRight: '8px' }}>
            {count(status)} {status}
          </span>
        ) : null
      )}
    </span>
  );
};

const Technicians = () => {
  const { technicians, addTechnician, setTechnicians } = useDashboardStore();
  const [certSummary, setCertSummary] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch('/api/admin/technicians'), apiFetch('/api/admin/technicians/certifications/summary')])
      .then(([techs, summary]) => {
        if (cancelled) return;
        setTechnicians(techs);
        setCertSummary(summary);
      })
      .catch(() => {}); // backend offline: keep the local demo roster
    return () => {
      cancelled = true;
    };
  }, [setTechnicians]);

  const handleAddTech = () => {
    const nextCode = `T-${132 + technicians.length}`;
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    addTechnician({
      code: nextCode,
      time: nowStr,
      name: `Tech Specialist ${technicians.length + 1}`,
      specialty: 'Smart Appliances & HVAC',
      zone: 'Ampang / Cheras',
      rating: 4.8,
      completedJobs: 50,
      status: 'AVAILABLE',
      certifications: [],
    });
  };

  const columns = [
    { key: 'code', label: 'Tech ID', className: 'accent-text mono', width: '72px' },
    { key: 'time', label: 'Time', className: 'mono' },
    { key: 'name', label: 'Technician Name', sortType: 'alphabetical' },
    {
      key: 'email',
      label: 'Contact',
      className: 'mono',
      render: (t) => (
        <span style={{ color: '#38bdf8', fontSize: '12px', display: 'inline-flex', alignItems: 'center' }}>
          <i className="fa-solid fa-envelope" style={{ color: '#38bdf8', fontSize: '11px', marginRight: '6px' }}></i>
          {t.email || `${(t.code || 't-000').toLowerCase()}@cyberhub.com`}
        </span>
      ),
    },
    {
      key: 'specialty',
      label: 'Specialty',
      sortType: 'alphabetical',
      width: '130px',
      render: (t) => (
        <span
          className="appliance-tag"
          style={{
            background: 'rgba(255, 115, 0, 0.15)',
            color: '#ff7300',
            border: '1px solid rgba(255, 115, 0, 0.3)',
            padding: '3px 6px',
            borderRadius: '4px',
            fontWeight: 600,
            fontSize: '11px',
            whiteSpace: 'normal',
            lineHeight: 1.25,
            display: 'inline-block',
            maxWidth: '125px',
          }}
        >
          {t.specialty}
        </span>
      ),
    },
    { key: 'zone', label: 'Coverage Zone', sortType: 'alphabetical' },
    {
      key: 'rating',
      label: 'Rating',
      render: (t) => <span style={{ color: '#f1c40f', fontWeight: 700 }}>★ {t.rating.toFixed(1)}</span>,
    },
    { key: 'completedJobs', label: 'Completed Jobs', className: 'mono' },
    {
      key: 'certifications',
      label: 'Certifications',
      width: '180px',
      sortable: false,
      // searchable by certificate title / issuer
      getValue: (t) => (t.certifications || []).map((c) => `${c.title} ${c.issuer || ''}`).join(' '),
      render: (t) => <CertBadges certs={t.certifications} />,
    },
    {
      key: 'status',
      label: 'Status',
      sortType: 'alphabetical',
      render: (t) => <span className={`status-pill ${t.status.toLowerCase()}`}>{t.status}</span>,
    },
    {
      key: 'action',
      label: 'Action',
      sortable: false,
      render: (t) => (
        <span className="ch-static-action-badge">{t.status === 'AVAILABLE' ? 'Auto-Queue Ready' : 'Standby'}</span>
      ),
    },
  ];

  const kpis = certSummary
    ? [
        ['Verified Certificates', certSummary.verified, CERT_COLORS.verified],
        ['Pending Review', certSummary.pending, CERT_COLORS.pending],
        ['Expiring in 90 Days', certSummary.expiring_90d, '#f1c40f'],
        ['Expired', certSummary.expired, CERT_COLORS.expired],
      ]
    : [];

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div>
          <h1>Field Technicians Roster</h1>
          <p className="subtitle">Live technician availability, certifications, and aggregate customer ratings.</p>
        </div>
      </div>

      {kpis.length > 0 && (
        <div className="kpi-grid">
          {kpis.map(([label, value, color]) => (
            <div className="ch-card" key={label}>
              <span className="kpi-label">{label}</span>
              <h2 className="kpi-value" style={{ color }}>
                {value}
              </h2>
            </div>
          ))}
        </div>
      )}

      <div className="ch-card" style={{ padding: 0, overflow: 'hidden' }}>
        <SmartTable
          columns={columns}
          data={technicians}
          rowKey="code"
          defaultSortKey="rating"
          defaultSortOrder="desc"
          onAddNew={handleAddTech}
          addNewLabel="+ Add New Tech"
          searchPlaceholder="Search technician name, ID, specialty, zone, certificate..."
          maxHeight="520px"
        />
      </div>
    </div>
  );
};

export default Technicians;
