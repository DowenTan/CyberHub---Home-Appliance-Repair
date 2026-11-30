import { useFormSave } from '../hooks/useFormSave.js';
import { useState, useMemo, useEffect } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';
import { generateGoogleStrongPassword, getPasswordWarning } from '../store/initialDbData.js';
import SmartTable from '../components/SmartTable.jsx';
import Customer360Card from '../components/Customer360Card.jsx';
import CoverageZonePicker from '../components/CoverageZonePicker.jsx';
import { containsSqlInjection } from '../lib/sqliProtection.js';
import { validatePersonName, validatePersonNameLive } from '../lib/nameValidation.js';
import { formatUnifiedPhone, maskUnifiedPhone } from '../lib/phoneUtils.js';
import { isValidServiceZone, resolveServiceZone } from '../lib/locationZones.js';
import { usePresenceStore } from '../store/usePresenceStore.js';
import { getRoleAvatarStyle } from '../lib/avatarRoleBorder.js';
import RoleAvatarBadge from '../components/RoleAvatarBadge.jsx';
import MembershipPlansModal from '../components/MembershipPlansModal.jsx';
import { apiFetch } from '../lib/api.js';

const getMembershipAvatarFrame = (tierRaw, isScamFlagged = false) => {
  if (isScamFlagged) {
    return {
      border: '2.5px solid #ff4757',
      boxShadow: '0 0 12px rgba(255, 71, 87, 0.55)',
    };
  }
  const tier = String(tierRaw || 'member').toLowerCase();
  if (tier === 'premier') {
    return {
      border: '3px solid #f59e0b',
      boxShadow: '0 0 18px rgba(245, 158, 11, 0.78), 0 0 0 2px rgba(252, 211, 77, 0.45)',
    };
  }
  if (tier === 'plus') {
    return {
      border: '3px solid #38bdf8',
      boxShadow: '0 0 14px rgba(56, 189, 248, 0.65), inset 0 0 6px rgba(56, 189, 248, 0.3)',
    };
  }
  if (tier === 'essential') {
    return {
      border: '2.5px solid #10b981',
      boxShadow: '0 0 10px rgba(16, 185, 129, 0.45)',
    };
  }
  return {
    border: '2px solid #2ed573',
    boxShadow: '0 0 6px rgba(46, 213, 115, 0.25)',
  };
};

const getEffectiveSegment = (c) => {
  const spend = Number(c?.totalSpend || 0);
  const orders = Number(c?.totalOrders || 0);
  if (spend >= 1500) return 'HIGH_VALUE';
  if (spend >= 500 || orders > 1) return 'RETURNING';
  if (spend > 0) return 'STANDARD';
  return c?.segment || 'STANDARD';
};

export default function Customers() {
  const loadError = useDashboardStore((state) => state.loadErrors?.customers);
  const { save, saving, saveError, clearSaveError } = useFormSave();
  const customers = useDashboardStore((state) => state.customers || []);
  const isOnline = usePresenceStore((state) => state.isOnline);
  usePresenceStore((state) => state.onlineUserIds);
  usePresenceStore((state) => state.onlineEmails);
  const addCustomer = useDashboardStore((state) => state.addCustomer);
  const updateCustomer = useDashboardStore((state) => state.updateCustomer);
  const deleteCustomer = useDashboardStore((state) => state.deleteCustomer);
  const fetchSupabaseData = useDashboardStore((state) => state.fetchSupabaseData);

  useEffect(() => {
    fetchSupabaseData?.();
  }, [fetchSupabaseData]);

  const [activeSegmentFilter, setActiveSegmentFilter] = useState('ALL');
  const [selectedCustomer360, setSelectedCustomer360] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showMembershipModal, setShowMembershipModal] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [formMembershipTier, setFormMembershipTier] = useState('member');
  const [formBillingCycle, setFormBillingCycle] = useState('monthly');
  const [formAutoRenew, setFormAutoRenew] = useState(true);
  const [formIntakeNotes, setFormIntakeNotes] = useState('');

  // Revealed phone numbers and passwords map (customer id -> boolean)
  const [revealedPhones, setRevealedPhones] = useState({});
  const [revealedPasswords, setRevealedPasswords] = useState({});

  // Form states for Add/Edit
  const [formName, setFormName] = useState('');
  const [formNameError, setFormNameError] = useState(null);
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formSegment, setFormSegment] = useState('STANDARD');
  const [formRisk, setFormRisk] = useState('LOW_RISK_LEGITIMATE');
  const [formStatus, setFormStatus] = useState('active');

  const stats = useMemo(() => {
    const total = customers.length;
    const highValue = customers.filter((c) => getEffectiveSegment(c) === 'HIGH_VALUE').length;
    const returning = customers.filter((c) => getEffectiveSegment(c) === 'RETURNING').length;
    const suspicious = customers.filter((c) => c.riskEvaluation === 'SCAM_FLAGGED' || c.status === 'suspended').length;
    const totalRevenue = customers.reduce((acc, c) => acc + (Number(c.totalSpend) || 0), 0);
    return { total, highValue, returning, suspicious, totalRevenue };
  }, [customers]);

  const filteredCustomers = useMemo(() => {
    if (activeSegmentFilter === 'ALL') return customers;
    if (activeSegmentFilter === 'HIGH_VALUE') return customers.filter((c) => getEffectiveSegment(c) === 'HIGH_VALUE');
    if (activeSegmentFilter === 'RETURNING') return customers.filter((c) => getEffectiveSegment(c) === 'RETURNING');
    if (activeSegmentFilter === 'STANDARD') return customers.filter((c) => getEffectiveSegment(c) === 'STANDARD');
    if (activeSegmentFilter === 'SCAM_FLAGGED') return customers.filter((c) => c.riskEvaluation === 'SCAM_FLAGGED' || c.status === 'suspended');
    return customers;
  }, [customers, activeSegmentFilter]);

  const openAddModal = () => {
    clearSaveError();
    setEditingCustomer(null);
    setFormName('');
    setFormNameError(null);
    setFormEmail('');
    setFormPassword(generateGoogleStrongPassword());
    setFormPhone('+60 12-345 6789');
    setFormCity('');
    setFormAddress('');
    setFormSegment('STANDARD');
    setFormRisk('LOW_RISK_LEGITIMATE');
    setFormStatus('active');
    setShowAddModal(true);
  };

  const openEditModal = (c) => {
    clearSaveError();
    setEditingCustomer(c);
    setFormName(c.name || '');
    setFormNameError(null);
    setFormEmail(c.email || '');
    setFormPassword('');
    setFormPhone(c.phone || '');
    setFormCity(resolveServiceZone(c.city || ''));
    setFormAddress(c.address || '');
    setFormSegment(c.segment || 'STANDARD');
    setFormRisk(c.riskEvaluation || 'LOW_RISK_LEGITIMATE');
    setFormStatus(c.status || 'active');
    setFormMembershipTier((c.membershipTier || c.membership_tier || 'member').toLowerCase());
    setFormBillingCycle(c.billingCycle || c.billing_cycle || 'monthly');
    setFormAutoRenew(c.autoRenew ?? c.auto_renew ?? true);
    setFormIntakeNotes(c.intakeNotes || c.intake_notes || '');
    setShowAddModal(true);
  };

  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    if (!formName.trim() || !formEmail.trim()) return;

    if (containsSqlInjection(formEmail) || containsSqlInjection(formName)) {
      alert('Invalid character sequence or SQL injection attempt detected.');
      return;
    }

    const nameErr = validatePersonName(formName);
    setFormNameError(nameErr);
    if (nameErr) {
      return;
    }

    if (formCity && formCity !== editingCustomer?.city && !isValidServiceZone(formCity)) {
      alert('Please select a valid service zone from the Malaysian regions dropdown list.');
      return;
    }

    const cleanPhone = formatUnifiedPhone(formPhone.trim());

    const details = {
      name: formName.trim(),
      email: editingCustomer ? (editingCustomer.email || formEmail.trim()) : formEmail.trim(),
      password: formPassword.trim() || (editingCustomer ? undefined : generateGoogleStrongPassword()),
      phone: cleanPhone,
      city: formCity.trim(),
      address: formAddress.trim(),
      segment: formSegment,
      riskEvaluation: formRisk,
      status: formStatus,
      membershipTier: formMembershipTier,
      billingCycle: formBillingCycle,
      autoRenew: formAutoRenew,
      intakeNotes: formIntakeNotes,
    };
    const saved = await save(() => editingCustomer
      ? updateCustomer(editingCustomer.id, details)
      : addCustomer(details));
    if (!saved) return;
    if (editingCustomer?.id && formMembershipTier) {
      apiFetch(`/api/membership/customers/${encodeURIComponent(editingCustomer.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          tier_id: formMembershipTier,
          billing_cycle: formBillingCycle,
          auto_renew: formAutoRenew,
          intake_notes: formIntakeNotes,
        }),
      }).catch(() => {});
    }
    setShowAddModal(false);
  };

  const togglePhoneReveal = (id) => {
    setRevealedPhones((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const maskPhoneNumber = (raw) => {
    return maskUnifiedPhone(raw);
  };

  const getColumns = (layoutView) => [
    {
      key: 'id',
      label: 'Customer ID',
      width: 110,
      sortType: 'alphabetical',
      render: (row, idx) => {
        const raw = String(row.id || '');
        const clean = raw.replace(/^CUST-/i, 'C-');
        let displayId;
        if (/^C-\d{1,6}$/i.test(clean) && parseInt(clean.slice(2), 10) < 1000) {
          displayId = `C-${clean.slice(2).padStart(4, '0')}`;
        } else {
          displayId = `C-${String((typeof idx === 'number' ? idx : 0) + 1).padStart(4, '0')}`;
        }
        return (
          <span style={{ fontFamily: 'monospace', fontWeight: 700, color: '#ff7300', fontSize: '12px' }} title={raw}>
            {displayId}
          </span>
        );
      },
    },
    {
      key: 'name',
      label: 'Client Name',
      width: layoutView === 'standard' ? 360 : 180,
      sortType: 'alphabetical',
      render: (row, idx, layout) => {
        const isStandard = (layout || layoutView) === 'standard';
        const initials = (row.name || 'C')
          .split(' ')
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 2);

        if (isStandard) {
          const custOnline = isOnline({ userId: row.user_id, email: row.email });
          const dotColor = custOnline ? '#2ed573' : '#64748b';
          return (
            <div className="view-standard-cell" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              {/* Icon expanded to 56px matching 3 rows of client data */}
              <div style={{ position: 'relative', flexShrink: 0 }}>
                <div
                  style={{
                    width: '56px',
                    height: '56px',
                    minWidth: '56px',
                    maxWidth: '56px',
                    borderRadius: '50%',
                    background: row.riskEvaluation === 'SCAM_FLAGGED' ? 'rgba(255, 71, 87, 0.2)' : 'rgba(46, 213, 115, 0.16)',
                    ...getRoleAvatarStyle('customer'),
                    ...getMembershipAvatarFrame(row.membershipTier || row.membership_tier, row.riskEvaluation === 'SCAM_FLAGGED'),
                    color: row.riskEvaluation === 'SCAM_FLAGGED' ? '#ff4757' : '#2ed573',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '17px',
                    fontWeight: 800,
                  }}
                >
                  {initials}
                </div>
                <span
                  style={{
                    position: 'absolute',
                    bottom: 0,
                    right: 0,
                    width: '12px',
                    height: '12px',
                    borderRadius: '50%',
                    background: dotColor,
                    border: '2px solid #051340',
                    boxShadow: `0 0 6px ${dotColor}`,
                  }}
                  title={custOnline ? 'Online (Using App)' : 'Offline'}
                />
                <RoleAvatarBadge role="customer" size={17} membershipTier={row.membershipTier || row.membership_tier} />
              </div>

              {/* Three rows of Client Data */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  height: '56px',
                  minHeight: '56px',
                  minWidth: 0,
                  boxSizing: 'border-box',
                }}
              >
                {/* 1st Row: Fullname + Membership Tier */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    minWidth: 0,
                    lineHeight: 1.2,
                  }}
                >
                  <span
                    style={{
                      fontSize: '14px',
                      fontWeight: 700,
                      color: '#f8fafc',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {row.name}
                  </span>
                  {(() => {
                    const tier = String(row.membershipTier || row.membership_tier || 'member').toLowerCase();
                    const styles = {
                      premier: { label: 'Premier', bg: 'rgba(245, 158, 11, 0.2)', border: '#f59e0b', color: '#fcd34d' },
                      plus: { label: 'Plus', bg: 'rgba(56, 189, 248, 0.18)', border: '#38bdf8', color: '#7dd3fc' },
                      essential: { label: 'Essential', bg: 'rgba(46, 213, 115, 0.16)', border: '#2ed573', color: '#6ee7b7' },
                      member: { label: 'Member', bg: 'rgba(148, 163, 184, 0.15)', border: '#64748b', color: '#cbd5e1' },
                    }[tier] || { label: tier, bg: 'rgba(148, 163, 184, 0.15)', border: '#64748b', color: '#cbd5e1' };
                    return (
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: '9.5px',
                          fontWeight: 700,
                          padding: '1.5px 6px',
                          borderRadius: '999px',
                          background: styles.bg,
                          border: `1px solid ${styles.border}`,
                          color: styles.color,
                          textTransform: 'uppercase',
                          letterSpacing: '0.3px',
                        }}
                        title={`Membership Tier: ${styles.label}`}
                      >
                        {styles.label}
                      </span>
                    );
                  })()}
                </div>

                {/* 2nd Row: Email */}
                <div
                  style={{
                    fontSize: '11.5px',
                    color: '#94a3b8',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    lineHeight: 1.2,
                  }}
                >
                  {row.email || 'No email registered'}
                </div>

                {/* 3rd Row: Value Segment, AI Evaluation, Status Badges */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                    lineHeight: 1,
                    flexWrap: 'nowrap',
                  }}
                >
                  {/* Value Segment Badge (calculated from spendings) */}
                  {(() => {
                    const seg = getEffectiveSegment(row);
                    return (
                      <span
                        style={{
                          fontSize: '9.5px',
                          fontWeight: 700,
                          padding: '1.5px 6px',
                          borderRadius: '4px',
                          background:
                            seg === 'HIGH_VALUE'
                              ? 'rgba(0, 210, 211, 0.15)'
                              : seg === 'RETURNING'
                              ? 'rgba(255, 115, 0, 0.15)'
                              : 'rgba(100, 116, 139, 0.2)',
                          border: `1px solid ${
                            seg === 'HIGH_VALUE'
                              ? '#00d2d3'
                              : seg === 'RETURNING'
                              ? '#ff7300'
                              : '#64748b'
                          }`,
                          color:
                            seg === 'HIGH_VALUE'
                              ? '#00d2d3'
                              : seg === 'RETURNING'
                              ? '#ff7300'
                              : '#94a3b8',
                        }}
                      >
                        {seg === 'HIGH_VALUE'
                          ? 'High Value VIP'
                          : seg === 'RETURNING'
                          ? 'Returning'
                          : 'Standard'}
                      </span>
                    );
                  })()}

                  {/* AI Evaluation Badge */}
                  <span
                    style={{
                      fontSize: '9.5px',
                      fontWeight: 700,
                      padding: '1.5px 6px',
                      borderRadius: '4px',
                      background:
                        row.riskEvaluation === 'SCAM_FLAGGED'
                          ? 'rgba(255, 71, 87, 0.2)'
                          : row.riskEvaluation === 'POTENTIAL_RETURNING'
                          ? 'rgba(59, 130, 246, 0.15)'
                          : 'rgba(46, 213, 115, 0.15)',
                      border: `1px solid ${
                        row.riskEvaluation === 'SCAM_FLAGGED'
                          ? '#ff4757'
                          : row.riskEvaluation === 'POTENTIAL_RETURNING'
                          ? '#3b82f6'
                          : '#2ed573'
                      }`,
                      color:
                        row.riskEvaluation === 'SCAM_FLAGGED'
                          ? '#ff4757'
                          : row.riskEvaluation === 'POTENTIAL_RETURNING'
                          ? '#60a5fa'
                          : '#2ed573',
                    }}
                  >
                    {row.riskEvaluation === 'SCAM_FLAGGED'
                      ? 'Scam Risk'
                      : row.riskEvaluation === 'POTENTIAL_RETURNING'
                      ? 'Potential Returning'
                      : 'Low Risk'}
                  </span>

                  {/* Account Status Badge */}
                  <span
                    style={{
                      fontSize: '9.5px',
                      fontWeight: 700,
                      padding: '1.5px 6px',
                      borderRadius: '4px',
                      background:
                        row.status === 'active'
                          ? 'rgba(46, 213, 115, 0.15)'
                          : 'rgba(255, 71, 87, 0.15)',
                      border: `1px solid ${row.status === 'active' ? '#2ed573' : '#ff4757'}`,
                      color: row.status === 'active' ? '#2ed573' : '#ff4757',
                    }}
                  >
                    {row.status === 'active' ? 'ACTIVE' : 'SUSPENDED'}
                  </span>
                </div>
              </div>
            </div>
          );
        }

        // Compact Mode Fallback
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '50%',
                background:
                  row.riskEvaluation === 'SCAM_FLAGGED'
                    ? 'rgba(255, 71, 87, 0.2)'
                    : 'rgba(255, 115, 0, 0.18)',
                border: `1px solid ${
                  row.riskEvaluation === 'SCAM_FLAGGED' ? '#ff4757' : '#ff7300'
                }`,
                color: row.riskEvaluation === 'SCAM_FLAGGED' ? '#ff4757' : '#ff7300',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              {initials}
            </div>
            <div style={{ overflow: 'hidden' }}>
              <div
                style={{
                  fontWeight: 600,
                  color: '#f1f5f9',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis',
                  overflow: 'hidden',
                }}
              >
                {row.name}
              </div>
              <div
                style={{
                  fontSize: '10.5px',
                  color: '#94a3b8',
                  whiteSpace: 'nowrap',
                }}
              >
                {row.email}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'phone',
      label: 'Contact Phone',
      width: 160,
      render: (row) => {
        const isRevealed = Boolean(revealedPhones[row.id]);
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#cbd5e1' }}>
              {isRevealed ? formatUnifiedPhone(row.phone) : maskPhoneNumber(row.phone)}
            </span>
            <button
              type="button"
              onClick={() => togglePhoneReveal(row.id)}
              title={isRevealed ? 'Mask Contact Number' : 'Reveal phone number'}
              style={{
                background: 'transparent',
                border: 'none',
                color: isRevealed ? '#ff7300' : '#64748b',
                cursor: 'pointer',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {isRevealed ? (
                  <>
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                ) : (
                  <>
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </>
                )}
              </svg>
            </button>
          </div>
        );
      },
    },
    {
      key: 'city',
      label: 'Region / City',
      width: 150,
      sortType: 'alphabetical',
      render: (row) => <span style={{ color: '#cbd5e1', fontSize: '11.5px' }}>{row.city}</span>,
    },
    {
      key: 'totalOrders',
      label: 'Repairs',
      width: 85,
      render: (row) => (
        <span style={{ fontWeight: 700, color: '#f1f5f9', fontSize: '12px' }}>
          {row.totalOrders || 0}
        </span>
      ),
    },
    {
      key: 'totalSpend',
      label: 'Total Spend',
      width: 110,
      render: (row) => (
        <span style={{ fontWeight: 700, color: '#00d2d3', fontFamily: 'monospace', fontSize: '12px' }}>
          RM {Number(row.totalSpend || 0).toFixed(2)}
        </span>
      ),
    },
    {
      key: 'membershipTier',
      label: 'Package Subbed',
      width: 120,
      sortType: 'alphabetical',
      render: (row) => {
        const tier = String(row.membershipTier || row.membership_tier || 'member').toLowerCase();
        const badge = {
          premier: { label: 'Premier', bg: 'rgba(245, 158, 11, 0.2)', border: '#f59e0b', color: '#fcd34d' },
          plus: { label: 'Plus', bg: 'rgba(56, 189, 248, 0.18)', border: '#38bdf8', color: '#7dd3fc' },
          essential: { label: 'Essential', bg: 'rgba(46, 213, 115, 0.16)', border: '#2ed573', color: '#6ee7b7' },
          member: { label: 'Member', bg: 'rgba(148, 163, 184, 0.15)', border: '#64748b', color: '#cbd5e1' },
        }[tier] || { label: tier, bg: 'rgba(148, 163, 184, 0.15)', border: '#64748b', color: '#cbd5e1' };
        return (
          <span
            style={{
              display: 'inline-block',
              padding: '2px 8px',
              borderRadius: '999px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: badge.bg,
              border: `1px solid ${badge.border}`,
              color: badge.color,
              textTransform: 'uppercase',
            }}
          >
            {badge.label}
          </span>
        );
      },
    },
    {
      key: 'segment',
      label: 'Value Segment',
      width: 130,
      hideInStandard: true,
      sortType: 'alphabetical',
      render: (row) => {
        const seg = getEffectiveSegment(row);
        let bg = 'rgba(100, 116, 139, 0.2)';
        let border = '#64748b';
        let color = '#94a3b8';
        let label = 'Standard';

        if (seg === 'HIGH_VALUE') {
          bg = 'rgba(0, 210, 211, 0.15)';
          border = '#00d2d3';
          color = '#00d2d3';
          label = 'High Value VIP';
        } else if (seg === 'RETURNING') {
          bg = 'rgba(255, 115, 0, 0.15)';
          border = '#ff7300';
          color = '#ff7300';
          label = 'Returning';
        } else if (seg === 'LOW_VALUE') {
          bg = 'rgba(239, 68, 68, 0.15)';
          border = '#ef4444';
          color = '#ef4444';
          label = 'Low Activity';
        }

        return (
          <span
            style={{
              display: 'inline-block',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: bg,
              border: `1px solid ${border}`,
              color,
              letterSpacing: '0.4px',
            }}
          >
            {label}
          </span>
        );
      },
    },
    {
      key: 'riskEvaluation',
      label: 'AI Evaluation & Risk',
      width: 160,
      hideInStandard: true,
      render: (row) => {
        let bg = 'rgba(46, 213, 115, 0.15)';
        let border = '#2ed573';
        let color = '#2ed573';
        let label = 'Low Risk Legitimate';

        if (row.riskEvaluation === 'SCAM_FLAGGED') {
          bg = 'rgba(255, 71, 87, 0.2)';
          border = '#ff4757';
          color = '#ff4757';
          label = 'Scam / Fraud Risk';
        } else if (row.riskEvaluation === 'POTENTIAL_RETURNING') {
          bg = 'rgba(59, 130, 246, 0.15)';
          border = '#3b82f6';
          color = '#60a5fa';
          label = 'Potential Returning';
        }

        return (
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '2px 8px',
              borderRadius: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: bg,
              border: `1px solid ${border}`,
              color,
            }}
          >
            <span
              style={{
                width: '6px',
                height: '6px',
                borderRadius: '50%',
                background: color,
              }}
            />
            {label}
          </span>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      width: 95,
      hideInStandard: true,
      render: (row) => {
        const isActive = row.status === 'active';
        return (
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: isActive ? 'rgba(46, 213, 115, 0.15)' : 'rgba(255, 71, 87, 0.15)',
              border: `1px solid ${isActive ? '#2ed573' : '#ff4757'}`,
              color: isActive ? '#2ed573' : '#ff4757',
            }}
          >
            {isActive ? 'ACTIVE' : 'SUSPENDED'}
          </span>
        );
      },
    },
    {
      key: 'actions',
      label: 'Actions',
      width: 140,
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            onClick={() => setSelectedCustomer360(row)}
            title="View Customer 360 Profile"
            aria-label="View Customer 360 Profile"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              background: 'rgba(255, 115, 0, 0.12)',
              border: '1px solid rgba(255, 115, 0, 0.4)',
              color: '#ff7300',
              cursor: 'pointer',
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          <button
            type="button"
            className="btn-action-edit"
            onClick={() => openEditModal(row)}
            title="Edit Customer"
            aria-label="Edit Customer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
            </svg>
          </button>
          <button
            type="button"
            className="btn-action-delete"
            onClick={() => { clearSaveError(); setDeletingCustomer(row); }}
            title="Delete Customer"
            aria-label="Delete Customer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '28px',
              height: '28px',
              borderRadius: '6px',
              background: 'rgba(255, 71, 87, 0.12)',
              border: '1px solid rgba(255, 71, 87, 0.4)',
              color: '#ff4757',
              cursor: 'pointer',
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            </svg>
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="ch-page-container" style={{ padding: '20px 24px' }}>
      {loadError && <p role="alert">Could not refresh customers.</p>}
      {/* 1. Header Section */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#f8fafc', margin: 0, letterSpacing: '0.5px' }}>
              Customers Directory & CRM
            </h1>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '12px',
                background: 'rgba(255, 115, 0, 0.18)',
                color: '#ff7300',
                border: '1px solid rgba(255, 115, 0, 0.35)',
              }}
            >
              {customers.length} Verified Clients
            </span>
          </div>
          <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
            Unified registry of residential appliance owners, booking metrics, AI customer value segmentation, and risk evaluations.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            className="btn-small outline"
            onClick={() => setShowMembershipModal(true)}
            style={{ color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.45)' }}
          >
            Membership Plans & Rules
          </button>
        </div>
      </div>

      {/* 2. Top Metric Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '16px' }}>
        <div style={{ background: 'rgba(5, 19, 64, 0.45)', border: '1px solid rgba(255, 115, 0, 0.25)', borderRadius: '8px', padding: '12px 14px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Total Registered Clients</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#f8fafc', marginTop: '4px' }}>{stats.total}</div>
          <div style={{ fontSize: '11px', color: '#ff7300', marginTop: '2px' }}>RM {stats.totalRevenue.toLocaleString()} lifetime spend</div>
        </div>
        <div style={{ background: 'rgba(5, 19, 64, 0.45)', border: '1px solid rgba(0, 210, 211, 0.25)', borderRadius: '8px', padding: '12px 14px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>High Value VIP Clients</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#00d2d3', marginTop: '4px' }}>{stats.highValue}</div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>≥ RM 1,000 spend & recurring repairs</div>
        </div>
        <div style={{ background: 'rgba(5, 19, 64, 0.45)', border: '1px solid rgba(255, 115, 0, 0.25)', borderRadius: '8px', padding: '12px 14px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Returning Customers</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#ff7300', marginTop: '4px' }}>{stats.returning}</div>
          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>High loyalty index & multiple bookings</div>
        </div>
        <div style={{ background: 'rgba(5, 19, 64, 0.45)', border: '1px solid rgba(255, 71, 87, 0.25)', borderRadius: '8px', padding: '12px 14px' }}>
          <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}>Scam & Fraud Risk Flags</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#ff4757', marginTop: '4px' }}>{stats.suspicious}</div>
          <div style={{ fontSize: '11px', color: '#ff4757', marginTop: '2px' }}>Flagged by AI security heuristics</div>
        </div>
      </div>

      {/* 3. Filter Pills */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px', flexWrap: 'wrap' }}>
        {[
          { key: 'ALL', label: 'All Clients', count: customers.length },
          { key: 'HIGH_VALUE', label: 'High Value', count: stats.highValue },
          { key: 'RETURNING', label: 'Returning', count: stats.returning },
          { key: 'STANDARD', label: 'Standard', count: customers.filter((c) => c.segment === 'STANDARD').length },
          { key: 'SCAM_FLAGGED', label: 'Scam / Risk Flagged', count: stats.suspicious },
        ].map((tab) => {
          const active = activeSegmentFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveSegmentFilter(tab.key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 12px',
                borderRadius: '6px',
                fontSize: '11.5px',
                fontWeight: 700,
                cursor: 'pointer',
                background: active ? 'rgba(255, 115, 0, 0.18)' : 'rgba(5, 19, 64, 0.45)',
                border: active ? '1px solid #ff7300' : '1px solid rgba(255, 255, 255, 0.08)',
                color: active ? '#ff7300' : '#94a3b8',
                transition: 'all 0.15s ease',
              }}
            >
              <span>{tab.label}</span>
              <span
                style={{
                  fontSize: '10px',
                  padding: '1px 5px',
                  borderRadius: '10px',
                  background: active ? '#ff7300' : 'rgba(255, 255, 255, 0.08)',
                  color: active ? '#fff' : '#94a3b8',
                }}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 4. SmartTable Component */}
      <div style={{ background: 'rgba(5, 19, 64, 0.4)', borderRadius: '8px', border: '1px solid rgba(255, 115, 0, 0.15)', overflow: 'hidden' }}>
        <SmartTable
          columns={getColumns}
          data={filteredCustomers}
          rowKey="id"
          tableId="customers_table"
          searchPlaceholder="Search customer by name, email, phone, city..."
          enableAiFilter={true}
          defaultSortKey="totalSpend"
          defaultSortOrder="desc"
          maxHeight="calc(100vh - 360px)"
          showIndex={true}
          onAddNew={openAddModal}
          addNewLabel="Add New Customer"
        />
      </div>

      {/* Customer 360 Modal */}
      {selectedCustomer360 && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(1, 8, 31, 0.85)',
            backdropFilter: 'blur(6px)',
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setSelectedCustomer360(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '560px',
              background: '#01081f',
              border: '1.5px solid #ff7300',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.9)',
              position: 'relative',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', paddingBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#f8fafc' }}>
                  Customer 360 Profile: {selectedCustomer360.name}
                </h3>
                <span style={{ fontSize: '11px', color: '#ff7300', fontFamily: 'monospace' }}>
                  {selectedCustomer360.id} • {selectedCustomer360.city}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer360(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: '18px',
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <Customer360Card
              customer={{
                id: selectedCustomer360.id,
                name: selectedCustomer360.name,
                phone: selectedCustomer360.phone,
                email: selectedCustomer360.email,
                city: selectedCustomer360.city,
                address: selectedCustomer360.address,
                completed_orders_count: selectedCustomer360.totalOrders,
                total_spend_myr: selectedCustomer360.totalSpend,
                loyalty_tier: selectedCustomer360.segment,
                risk_status: selectedCustomer360.riskEvaluation,
              }}
              onClose={() => setSelectedCustomer360(null)}
            />
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {showAddModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(1, 8, 31, 0.85)',
            backdropFilter: 'blur(6px)',
            zIndex: 1100,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setShowAddModal(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '480px',
              background: '#01081f',
              border: '1.5px solid #ff7300',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 20px 40px rgba(0, 0, 0, 0.9)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', paddingBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#f8fafc' }}>
                {editingCustomer ? `Edit Customer (${editingCustomer.id})` : 'Add New Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', fontSize: '18px', cursor: 'pointer' }}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                <p className="modal-order-tag" style={{ margin: 0 }}>
                  {(() => {
                    if (editingCustomer) {
                      const raw = String(editingCustomer.id || '');
                      const clean = raw.replace(/^CUST-/i, 'C-');
                      if (/^C-\d{1,6}$/i.test(clean) && parseInt(clean.slice(2), 10) < 1000) {
                        return `C-${clean.slice(2).padStart(4, '0')}`;
                      }
                      const idx = customers.findIndex((c) => c.id === editingCustomer.id);
                      return `C-${String((idx >= 0 ? idx : 0) + 1).padStart(4, '0')}`;
                    }
                    const used = new Set(
                      customers
                        .map((c) => {
                          const m = String(c.id || '').match(/^C-(\d+)$/i);
                          return m ? parseInt(m[1], 10) : null;
                        })
                        .filter((n) => n !== null && n < 1000)
                    );
                    let next = 1;
                    while (used.has(next)) next += 1;
                    return `C-${String(next).padStart(4, '0')}`;
                  })()}
                </p>
                <span className="status-pill active" style={{ fontSize: '11px' }}>
                  {editingCustomer ? 'CLIENT RECORD' : 'NEW CLIENT'}
                </span>
              </div>
              <div>
                <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Full Name</label>
                <input
                  type="text"
                  required
                  className="ch-input"
                  value={formName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setFormName(val);
                    setFormNameError(validatePersonNameLive(val, formNameError));
                  }}
                  placeholder="e.g. Mohd Syakir bin Rosli"
                  style={{ width: '100%', borderColor: formNameError ? '#ff4757' : undefined }}
                />
                {formNameError && (
                  <div style={{ color: '#ff4757', fontSize: '11.5px', marginTop: '4px', fontWeight: 500 }}>
                    {formNameError}
                  </div>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>
                    {editingCustomer ? 'Email (Uneditable)' : 'Email'}
                  </label>
                  <input
                    type="email"
                    required
                    readOnly={Boolean(editingCustomer)}
                    disabled={Boolean(editingCustomer)}
                    className="ch-input"
                    value={formEmail}
                    onChange={(e) => {
                      if (!editingCustomer) setFormEmail(e.target.value);
                    }}
                    placeholder="client@gmail.com"
                    style={{
                      width: '100%',
                      ...(editingCustomer ? {
                        background: 'rgba(255, 255, 255, 0.05)',
                        color: '#9ca3af',
                        cursor: 'not-allowed',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                      } : {}),
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Phone Number</label>
                  <input
                    type="text"
                    required
                    className="ch-input"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+60 12-345 6789"
                    style={{ width: '100%' }}
                  />
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                  <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, margin: 0 }}>Password</label>
                  <button
                    type="button"
                    style={{ padding: '2px 8px', fontSize: '11px', color: '#ff7300', border: '1px solid rgba(255, 115, 0, 0.4)', background: 'transparent', borderRadius: '4px', cursor: 'pointer' }}
                    onClick={() => {
                      setFormPassword(generateGoogleStrongPassword());
                    }}
                  >
                    Generate Strong Password
                  </button>
                </div>
                <input
                  type="text"
                  className="ch-input"
                  placeholder={editingCustomer ? 'Leave blank to keep current password' : 'Click generate or enter password...'}
                  value={formPassword || ''}
                  onChange={(e) => setFormPassword(e.target.value)}
                  style={{ fontFamily: 'monospace', letterSpacing: '0.5px', width: '100%' }}
                />
                <div style={{ fontSize: '11.5px', marginTop: '4px', color: getPasswordWarning(formPassword) ? '#f59e0b' : '#9ca3af' }}>
                  {getPasswordWarning(formPassword) ||
                    (editingCustomer
                      ? 'Passwords cannot be viewed again after saving. Leave blank to keep existing.'
                      : 'Save or copy this password now — it cannot be viewed again after saving.')}
                </div>
              </div>

              <CoverageZonePicker
                value={formCity}
                onChange={setFormCity}
                label="Region / Service Hub"
                required={false}
              />

              <div>
                <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Street Address</label>
                <input
                  type="text"
                  className="ch-input"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="e.g. No. 42, Jalan SS2/72"
                  style={{ width: '100%' }}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Value Segment</label>
                  <select
                    className="ch-input"
                    value={formSegment}
                    onChange={(e) => setFormSegment(e.target.value)}
                    style={{ width: '100%' }}
                  >
                    <option value="STANDARD">Standard</option>
                    <option value="RETURNING">Returning</option>
                    <option value="HIGH_VALUE">High Value VIP</option>
                    <option value="LOW_VALUE">Low Value</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>AI Risk Evaluation</label>
                  <select
                    className="ch-input"
                    value={formRisk}
                    onChange={(e) => setFormRisk(e.target.value)}
                    style={{ width: '100%' }}
                  >
                    <option value="LOW_RISK_LEGITIMATE">Low Risk Legitimate</option>
                    <option value="POTENTIAL_RETURNING">Potential Returning</option>
                    <option value="SCAM_FLAGGED">Scam Flagged</option>
                  </select>
                </div>
              </div>

              <div style={{ background: 'rgba(56, 189, 248, 0.06)', border: '1px solid rgba(56, 189, 248, 0.25)', borderRadius: '8px', padding: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#38bdf8' }}>Membership / Subscription Tier</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <select className="ch-input" value={formMembershipTier} onChange={(e) => setFormMembershipTier(e.target.value)}>
                    <option value="member">Member (Free)</option>
                    <option value="essential">Essential (RM 25/mo · RM 249/yr)</option>
                    <option value="plus">Plus (RM 59/mo · RM 599/yr)</option>
                    <option value="premier">Premier (RM 119/mo · RM 1,199/yr)</option>
                  </select>
                  <select className="ch-input" value={formBillingCycle} onChange={(e) => setFormBillingCycle(e.target.value)}>
                    <option value="monthly">Monthly (Auto-Renew)</option>
                    <option value="annual">Annual (Auto-Renew)</option>
                  </select>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#cbd5e1' }}>
                  <input type="checkbox" checked={formAutoRenew} onChange={(e) => setFormAutoRenew(e.target.checked)} />
                  <span>Auto-renewal enabled (pro-rata refund on cancel; 14–30d waiting period)</span>
                </label>
                <input
                  type="text"
                  className="ch-input"
                  value={formIntakeNotes}
                  onChange={(e) => setFormIntakeNotes(e.target.value)}
                  placeholder="Intake notes & photo refs for pre-existing fault check..."
                  style={{ width: '100%', fontSize: '11.5px' }}
                />
                {editingCustomer && (
                  <button
                    type="button"
                    className="btn-small outline"
                    onClick={async () => {
                      try {
                        const res = await apiFetch(`/api/membership/customers/${encodeURIComponent(editingCustomer.id)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            tier_id: formMembershipTier,
                            billing_cycle: formBillingCycle,
                            auto_renew: formAutoRenew,
                            intake_notes: formIntakeNotes,
                          }),
                        });
                        useDashboardStore.setState((state) => ({
                          customers: (state.customers || []).map((c) =>
                            c.id === editingCustomer.id
                              ? {
                                  ...c,
                                  membershipTier: res.tier || formMembershipTier,
                                  billingCycle: formBillingCycle,
                                  autoRenew: formAutoRenew,
                                  intakeNotes: formIntakeNotes,
                                }
                              : c
                          ),
                        }));
                        alert(`Updated membership to ${res.tier.toUpperCase()} (Total incl. 8% SST: RM ${Number(res.invoice?.total_rm || 0).toFixed(2)})`);
                      } catch (err) {
                        alert(err?.message || 'Could not update membership tier.');
                      }
                    }}
                    style={{ alignSelf: 'flex-start', color: '#2ed573', borderColor: 'rgba(46,213,115,0.45)' }}
                  >
                    Apply Membership & Calculate SST
                  </button>
                )}
              </div>

              <div>
                <label style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 600, display: 'block', marginBottom: '4px' }}>Account Status</label>
                <select
                  className="ch-input"
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value)}
                  style={{ width: '100%' }}
                >
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </select>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '10px' }}>
                <button
                  type="button"
                  className="ch-btn"
                  onClick={() => setShowAddModal(false)}
                  style={{ padding: '7px 14px', fontSize: '12px', background: 'transparent', border: '1px solid rgba(255, 255, 255, 0.2)', color: '#cbd5e1', borderRadius: '6px', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                {saveError && <p role="alert">{saveError}</p>}
                <button
                  type="submit" disabled={saving}
                  className="ch-btn ch-btn-primary"
                  style={{ padding: '7px 16px', fontSize: '12px', fontWeight: 700, background: '#ff7300', border: 'none', color: '#fff', borderRadius: '6px', cursor: 'pointer' }}
                >
                  {editingCustomer ? 'Update Customer' : 'Create Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <MembershipPlansModal isOpen={showMembershipModal} onClose={() => setShowMembershipModal(false)} />

      {/* Delete Customer Confirmation Modal */}
      {deletingCustomer && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(1, 8, 31, 0.85)',
            backdropFilter: 'blur(6px)',
            zIndex: 1150,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setDeletingCustomer(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '420px',
              background: 'linear-gradient(145deg, #051340, #01081f)',
              border: '1px solid rgba(255, 71, 87, 0.45)',
              borderRadius: '12px',
              padding: '20px',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.8)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 10px 0', color: '#ff4757', fontSize: '16px', fontWeight: 700 }}>
              Confirm Customer Removal
            </h3>
            <p style={{ margin: '0 0 12px 0', fontSize: '13px', color: '#e2e8f0', lineHeight: 1.5 }}>
              Are you sure you want to remove customer <strong style={{ color: '#fff' }}>{deletingCustomer.name}</strong>? Existing repair history will be retained.
            </p>
            <div style={{ background: 'rgba(255,255,255,0.04)', borderRadius: '6px', padding: '8px 12px', marginBottom: '12px', fontSize: '12px', color: '#94a3b8' }}>
              <div>Email: <span style={{ color: '#fff' }}>{deletingCustomer.email || '—'}</span></div>
              <div>City / Zone: <span style={{ color: '#fff' }}>{deletingCustomer.city || '—'}</span></div>
            </div>
            {saveError && <p role="alert" style={{ color: '#ff4757', fontSize: '12px' }}>{saveError}</p>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                className="btn-small outline"
                onClick={() => setDeletingCustomer(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  const ok = await save(() => deleteCustomer(deletingCustomer.id));
                  if (!ok) return;
                  if (selectedCustomer360?.id === deletingCustomer.id) {
                    setSelectedCustomer360(null);
                  }
                  setDeletingCustomer(null);
                }}
                style={{
                  padding: '7px 14px',
                  borderRadius: '6px',
                  background: '#ff4757',
                  border: 'none',
                  color: '#fff',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {saving ? 'Deleting...' : 'Delete Customer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
