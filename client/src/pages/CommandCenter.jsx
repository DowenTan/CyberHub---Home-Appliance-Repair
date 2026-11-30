import OrderCustomerInput from '../components/OrderCustomerInput.jsx';
import { useFormSave } from '../hooks/useFormSave.js';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useDashboardStore } from '../store/useDashboardStore.js';
import SmartTable from '../components/SmartTable.jsx';
import InteractiveGraph from '../components/InteractiveGraph.jsx';
import CommandCenterCharts from '../components/CommandCenterCharts.jsx';
import OpsBriefingCard from '../components/OpsBriefingCard.jsx';
import CoverageZonePicker from '../components/CoverageZonePicker.jsx';
import { isValidServiceZone } from '../lib/locationZones.js';
import { formatUnifiedPhone } from '../lib/phoneUtils.js';

const APPLIANCE_TAG_OPTIONS = [
  'Refrigerator',
  'Air Conditioner',
  'Washing Machine',
  'Oven & Range',
  'Heat Pump',
  'Dryer',
  'Dishwasher',
  'Microwave',
  'Water Heater',
];

const CommandCenter = () => {
  const loadError = useDashboardStore((state) => state.loadErrors?.orders);
  const { save, saving, saveError, clearSaveError } = useFormSave();
  const {
    orders,
    technicians,
    customers = [],
    globalPricing,
    addOrder,
    updateOrder,
    deleteOrder,
    selectedRecord,
    setSelectedRecord,
  } = useDashboardStore();

  const [activeTableTab, setActiveTableTab] = useState('orders');
  const [applianceBreakdownView, setApplianceBreakdownView] = useState('month');

  const [editingOrder, setEditingOrder] = useState(null);
  const [isAddingOrder, setIsAddingOrder] = useState(false);
  const [newOrder, setNewOrder] = useState({
    id: '',
    customer: '',
    location: '',
    appliance: '',
    issue: '',
    urgency: 'NORMAL',
    priority: 'Normal',
    cost: '',
    matchedTech: '',
    aiEstimate: null,
    status: 'PENDING',
  });
  const [deletingOrder, setDeletingOrder] = useState(null);
  const pendingCount = orders.filter((o) => o.status === 'PENDING').length;
  const activeTechs = technicians.filter((t) => ['ON_JOB', 'BUSY', 'AVAILABLE'].includes(t.status)).length;
  const totalRevenueEst = orders.reduce((sum, o) => sum + Number(o.aiEstimate || 0), 0);

  const handleOpenAddModal = () => {
    clearSaveError();
    setNewOrder({
      id: '',
      customer: '',
      location: '',
      appliance: '',
      issue: '',
      urgency: 'NORMAL',
      priority: 'Normal',
      cost: '',
      matchedTech: '',
      aiEstimate: null,
      status: 'PENDING',
    });
    setIsAddingOrder(true);
  };

  const handleSubmitAddOrder = async (e) => {
    e.preventDefault();
    if (!newOrder.customer.trim() || !newOrder.appliance.trim()) return;
    if (!isValidServiceZone(newOrder.location)) {
      alert('Please select a valid service zone from the Malaysian regions dropdown list.');
      return;
    }
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const saved = await save(() => addOrder({
      id: newOrder.id || undefined,
      time: nowStr,
      customer: newOrder.customer.trim(),
      customer_id: newOrder.customer_id ?? null,
      appliance: newOrder.appliance.trim(),
      issue: newOrder.issue.trim() || 'General maintenance check',
      location: newOrder.location.trim(),
      urgency: newOrder.urgency || 'NORMAL',
      priority: newOrder.urgency === 'CRITICAL' ? 'Critical' : newOrder.urgency === 'URGENT' ? 'High' : 'Normal',
      cost: newOrder.cost || `RM ${(Number(newOrder.aiEstimate ?? 0)).toFixed(2)}`,
      matchedTech: newOrder.matchedTech || '',
      aiEstimate: Number(newOrder.aiEstimate ?? 0),
      status: newOrder.status || 'PENDING',
      assignedTech: newOrder.matchedTechCode || '',
      matchedTechCode: newOrder.matchedTechCode || '',
      matchedTechZone: newOrder.matchedTechZone || '',
    }));
    if (!saved) return;
    setIsAddingOrder(false);
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deletingOrder) return;
    if (!await save(() => deleteOrder(deletingOrder.id))) return;
    if (selectedRecord?.type === 'order' && selectedRecord?.data?.id === deletingOrder.id) {
      setSelectedRecord(null);
    }
    setDeletingOrder(null);
  };

  const columns = [
    { key: 'id', label: 'Order ID', className: 'accent-text mono' },
    { key: 'time', label: 'Time', className: 'mono' },
    { key: 'customer', label: 'Customer', sortType: 'alphabetical' },
    {
      key: 'applianceIssue',
      label: 'Appliance & Issue',
      sortType: 'alphabetical',
      getValue: (o) => `${o.appliance} ${o.issue}`,
      render: (o) => (
        <div>
          <strong>{o.appliance}</strong>
          <div className="sub-cell">{o.issue}</div>
        </div>
      ),
    },
    { key: 'location', label: 'Zone', sortType: 'alphabetical' },
    {
      key: 'aiEstimate',
      label: 'Estimate (RM)',
      render: (o) => <span className="mono">RM {o.aiEstimate == null ? 'Unavailable' : Number(o.aiEstimate).toFixed(2)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      width: '135px',
      sortType: 'alphabetical',
      render: (o) => {
        const s = String(o.status || 'PENDING').toUpperCase();
        const tagMap = {
          PENDING: { bg: 'rgba(255, 165, 2, 0.18)', color: '#ffa502', border: 'rgba(255, 165, 2, 0.45)', dot: '#ffa502', label: 'Pending' },
          OFFERED: { bg: 'rgba(56, 189, 248, 0.18)', color: '#38bdf8', border: 'rgba(56, 189, 248, 0.45)', dot: '#38bdf8', label: 'Offered' },
          DISPATCHED: { bg: 'rgba(255, 115, 0, 0.18)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.45)', dot: '#ff8c2b', label: 'In Route' },
          IN_TRANSIT: { bg: 'rgba(255, 115, 0, 0.18)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.45)', dot: '#ff8c2b', label: 'In Transit' },
          ON_JOB: { bg: 'rgba(52, 152, 219, 0.18)', color: '#5dade2', border: 'rgba(52, 152, 219, 0.45)', dot: '#5dade2', label: 'On Job' },
          COMPLETED: { bg: 'rgba(46, 213, 115, 0.18)', color: '#2ed573', border: 'rgba(46, 213, 115, 0.45)', dot: '#2ed573', label: 'Completed' },
          CANCELLED: { bg: 'rgba(255, 71, 87, 0.18)', color: '#ff4757', border: 'rgba(255, 71, 87, 0.45)', dot: '#ff4757', label: 'Cancelled' },
        };
        const cfg = tagMap[s] || { bg: 'rgba(255, 115, 0, 0.15)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.35)', dot: '#ff8c2b', label: s };
        return (
          <span
            className={`status-pill status-tag-${s.toLowerCase().replace('_', '-')}`}
            style={{
              background: cfg.bg,
              color: cfg.color,
              border: `1px solid ${cfg.border}`,
              padding: '3px 8px',
              borderRadius: '12px',
              fontWeight: 700,
              fontSize: '11px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: cfg.dot, display: 'inline-block' }} />
            {cfg.label}
          </span>
        );
      },
    },
    {
      key: 'action',
      label: 'Action',
      sortable: false,
      width: '110px',
      render: (o) => (
        <div className="table-action-btns" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <button
            type="button"
            className="btn-action-edit"
            title="Edit Order"
            onClick={(e) => {
              e.stopPropagation();
              clearSaveError();
              setEditingOrder({ ...o });
            }}
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
          </button>
          <button
            type="button"
            className="btn-action-delete"
            title="Delete Order"
            onClick={(e) => {
              e.stopPropagation();
              setDeletingOrder(o);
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

  const customerColumns = [
    {
      key: 'id',
      label: 'Client ID',
      width: '100px',
      render: (c) => <span style={{ fontFamily: 'monospace', color: '#ff7300', fontWeight: 700 }}>{c.id}</span>,
    },
    {
      key: 'name',
      label: 'Customer Name',
      width: '180px',
      render: (c) => (
        <div>
          <div style={{ fontWeight: 700, color: '#f8fafc' }}>{c.name}</div>
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>{c.email}</div>
        </div>
      ),
    },
    {
      key: 'phone',
      label: 'Phone',
      width: '140px',
      render: (c) => <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{formatUnifiedPhone(c.phone)}</span>,
    },
    {
      key: 'city',
      label: 'Region / City',
      width: '160px',
      render: (c) => <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{c.city || 'Unreported'}</span>,
    },
    {
      key: 'totalOrders',
      label: 'Repairs',
      width: '80px',
      render: (c) => <span style={{ fontWeight: 700, color: '#f1f5f9' }}>{c.totalOrders ?? 0}</span>,
    },
    {
      key: 'totalSpend',
      label: 'Total Spend',
      width: '110px',
      render: (c) => (
        <span style={{ fontWeight: 700, color: '#00d2d3', fontFamily: 'monospace' }}>
          RM {Number(c.totalSpend || 0).toFixed(2)}
        </span>
      ),
    },
    {
      key: 'segment',
      label: 'Segment',
      width: '110px',
      render: (c) => {
        const isVip = c.segment === 'HIGH_VALUE';
        return (
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: isVip ? 'rgba(0, 210, 211, 0.15)' : 'rgba(255, 115, 0, 0.15)',
              border: `1px solid ${isVip ? '#00d2d3' : '#ff7300'}`,
              color: isVip ? '#00d2d3' : '#ff7300',
            }}
          >
            {c.segment || 'STANDARD'}
          </span>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      width: '90px',
      render: (c) => {
        const active = c.status === 'active';
        return (
          <span
            style={{
              padding: '2px 7px',
              borderRadius: '4px',
              fontSize: '10.5px',
              fontWeight: 700,
              background: active ? 'rgba(46, 213, 115, 0.15)' : 'rgba(255, 71, 87, 0.15)',
              border: `1px solid ${active ? '#2ed573' : '#ff4757'}`,
              color: active ? '#2ed573' : '#ff4757',
            }}
          >
            {active ? 'ACTIVE' : 'SUSPENDED'}
          </span>
        );
      },
    },
    {
      key: 'action',
      label: 'Action',
      sortable: false,
      width: '100px',
      render: (c) => (
        <Link
          to="/customers"
          title="View Customer 360 Profile"
          aria-label="View Customer 360 Profile"
          style={{
            color: '#ff7300',
            textDecoration: 'none',
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            background: 'rgba(255, 115, 0, 0.12)',
            border: '1px solid rgba(255, 115, 0, 0.35)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
        </Link>
      ),
    },
  ];

  const technicianColumns = [
    {
      key: 'code',
      label: 'Tech ID',
      width: '90px',
      render: (t) => <span style={{ fontFamily: 'monospace', color: '#ff7300', fontWeight: 700 }}>{t.code}</span>,
    },
    {
      key: 'name',
      label: 'Technician',
      width: '180px',
      render: (t) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <img
            src={t.avatar || t.avatarPath || t.avatarUrl || '/logo1.png'}
            alt={t.name}
            style={{ width: '28px', height: '28px', borderRadius: '50%', objectFit: 'cover' }}
          />
          <div>
            <div style={{ fontWeight: 700, color: '#f8fafc' }}>{t.name}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8' }}>{t.email || ''}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'specialty',
      label: 'Specialty',
      width: '180px',
      render: (t) => <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{t.specialty || 'Appliance Specialist'}</span>,
    },
    {
      key: 'zone',
      label: 'Zone',
      width: '180px',
      render: (t) => <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{t.zone || 'Unreported'}</span>,
    },
    {
      key: 'rating',
      label: 'Rating',
      width: '80px',
      render: (t) => (
        <span style={{ fontWeight: 700, color: '#ffa502' }}>
          ★ {t.rating > 0 ? Number(t.rating).toFixed(1) : 'Unrated'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: '100px',
      render: (t) => {
        const s = (t.status || 'AVAILABLE').toUpperCase();
        let bg = 'rgba(46, 213, 115, 0.15)';
        let border = '#2ed573';
        let color = '#2ed573';
        if (s === 'ON_JOB' || s === 'BUSY') {
          bg = 'rgba(255, 115, 0, 0.15)';
          border = '#ff7300';
          color = '#ff7300';
        } else if (s === 'OFFLINE') {
          bg = 'rgba(100, 116, 139, 0.2)';
          border = '#64748b';
          color = '#94a3b8';
        }
        return (
          <span style={{ padding: '2px 7px', borderRadius: '4px', fontSize: '10.5px', fontWeight: 700, background: bg, border: `1px solid ${border}`, color }}>
            {s}
          </span>
        );
      },
    },
    {
      key: 'action',
      label: 'Action',
      sortable: false,
      width: '100px',
      render: (t) => (
        <Link
          to="/technicians"
          title="View Fleet"
          aria-label="View Fleet"
          style={{
            color: '#38bdf8',
            textDecoration: 'none',
            width: '28px',
            height: '28px',
            borderRadius: '6px',
            background: 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(56, 189, 248, 0.35)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </Link>
      ),
    },
  ];

  return (
    <div className="page-wrapper">
      {loadError && <p role="alert">Could not refresh orders.</p>}
      <div className="main-header-line page-header" style={{ marginBottom: '18px' }}>
        <div>
          <h1>Repair Operations & Dispatch Center</h1>
          <p className="subtitle">Live operations across Klang Valley repair zones.</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link to="/smart-orders" className="btn-primary" style={{ textDecoration: 'none' }}>
            Open Dispatch Queue ({pendingCount})
          </Link>
        </div>
      </div>

      {/* D1: Daily Operations Briefing Card */}
      <OpsBriefingCard orders={orders} technicians={technicians} />

      {/* 2. CyberHub KPI Grid */}
      <div className="kpi-grid" style={{ marginBottom: '20px' }}>
        <div className="ch-card">
          <span className="kpi-label">Recent Repair Requests</span>
          <h2 className="kpi-value">{orders.length} Orders</h2>
          <span className="kpi-sub orange">{pendingCount} awaiting technician dispatch</span>
        </div>
        <div className="ch-card">
          <span className="kpi-label">Field Technicians Online</span>
          <h2 className="kpi-value">
            {activeTechs} / {technicians.length}
          </h2>
          <span className="kpi-sub green">Reported availability</span>
        </div>
        <div className="ch-card">
          <span className="kpi-label">Recorded order estimates</span>
          <h2 className="kpi-value">RM {totalRevenueEst.toFixed(2)}</h2>
          <span className="kpi-sub">Base Diagnostic: RM {globalPricing.diagnosticFee?.toFixed(2) ?? 'Unavailable'}</span>
        </div>
      </div>

      {/* Circular Metric Cards from Copy (3) */}
      <div className="chart-row three" style={{ marginBottom: '16px' }}>
        <div className="chart-container-wrapper">
          <div className="chart-container">
            <div className="chart-info-wrapper">
              <h2>Total Repairs</h2>
              <span>{orders.length} Units</span>
            </div>
            <div className="chart-svg">
              <svg viewBox="0 0 36 36" className="circular-chart pink">
                <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <path className="circle" strokeDasharray="82, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <text x="18" y="20.35" className="percentage">82%</text>
              </svg>
            </div>
          </div>
        </div>
        <div className="chart-container-wrapper">
          <div className="chart-container">
            <div className="chart-info-wrapper">
              <h2>Active Techs</h2>
              <span>{technicians.length ? Math.round((activeTechs / technicians.length) * 100) : 0}%</span>
            </div>
            <div className="chart-svg">
              <svg viewBox="0 0 36 36" className="circular-chart orange">
                <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <path className="circle" strokeDasharray={`${technicians.length ? Math.round((activeTechs / technicians.length) * 100) : 0}, 100`} d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <text x="18" y="20.35" className="percentage">{technicians.length ? Math.round((activeTechs / technicians.length) * 100) : 0}%</text>
              </svg>
            </div>
          </div>
        </div>
        <div className="chart-container-wrapper">
          <div className="chart-container">
            <div className="chart-info-wrapper">
              <h2>1st-Fix Rate</h2>
              <span>94%</span>
            </div>
            <div className="chart-svg">
              <svg viewBox="0 0 36 36" className="circular-chart green">
                <path className="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <path className="circle" strokeDasharray="94, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                <text x="18" y="20.35" className="percentage">94%</text>
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* Main Trend Graph + Appliance Breakdown */}
      <div className="chart-row two align-techs-row" style={{ marginBottom: '20px' }}>
        <div className="chart-container-wrapper big">
          <div className="chart-container align-techs-card">
            <InteractiveGraph title="Live Revenue & Completed Repair Services (E-Waste Diverted)" compact />
          </div>
        </div>
        <div className="chart-container-wrapper small" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <CommandCenterCharts square />
          <div className="chart-container" id="applianceBreakdownCard">
            <div className="chart-container-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2>Appliance Breakdown</h2>
              <div className="time-sort-group" style={{ padding: '1px' }}>
                <button type="button" className={`time-sort-btn ${applianceBreakdownView === 'month' ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: '11px' }} onClick={() => setApplianceBreakdownView('month')}>
                  Month
                </button>
                <button type="button" className={`time-sort-btn ${applianceBreakdownView === 'year' ? 'active' : ''}`} style={{ padding: '2px 8px', fontSize: '11px' }} onClick={() => setApplianceBreakdownView('year')}>
                  Year
                </button>
              </div>
            </div>
            <div className="acquisitions-bar" style={{ marginTop: '8px' }}>
              <span className="bar-progress rejected" style={{ width: '12%' }} />
              <span className="bar-progress on-hold" style={{ width: '18%' }} />
              <span className="bar-progress shortlisted" style={{ width: '26%' }} />
              <span className="bar-progress applications" style={{ width: '44%' }} />
            </div>
            <div className="progress-bar-info"><span className="progress-color applications" /><span className="progress-type">Refrigerators</span><span className="progress-amount">44%</span></div>
            <div className="progress-bar-info"><span className="progress-color shortlisted" /><span className="progress-type">Washing Machines</span><span className="progress-amount">26%</span></div>
            <div className="progress-bar-info"><span className="progress-color on-hold" /><span className="progress-type">HVAC / Air Conditioners</span><span className="progress-amount">18%</span></div>
            <div className="progress-bar-info"><span className="progress-color rejected" /><span className="progress-type">Ovens / Induction Hobs</span><span className="progress-amount">12%</span></div>
          </div>
        </div>
      </div>

      {/* 5. Smart Operations Table (Orders, Customers, Technicians) wrapped in ch-card */}
      <div className="ch-card" style={{ padding: 0, overflow: 'hidden', marginBottom: '24px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'rgba(5, 19, 64, 0.6)',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setActiveTableTab('orders')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                background: activeTableTab === 'orders' ? 'rgba(255, 115, 0, 0.2)' : 'transparent',
                border: activeTableTab === 'orders' ? '1px solid #ff7300' : '1px solid rgba(255, 255, 255, 0.1)',
                color: activeTableTab === 'orders' ? '#ff7300' : '#9ca3af',
              }}
            >
              <span>Live Repair Orders</span>
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: activeTableTab === 'orders' ? '#ff7300' : 'rgba(255, 255, 255, 0.1)',
                  color: activeTableTab === 'orders' ? '#fff' : '#9ca3af',
                }}
              >
                {orders.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTableTab('customers')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                background: activeTableTab === 'customers' ? 'rgba(0, 210, 211, 0.2)' : 'transparent',
                border: activeTableTab === 'customers' ? '1px solid #00d2d3' : '1px solid rgba(255, 255, 255, 0.1)',
                color: activeTableTab === 'customers' ? '#00d2d3' : '#9ca3af',
              }}
            >
              <span>Customers Directory</span>
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: activeTableTab === 'customers' ? '#00d2d3' : 'rgba(255, 255, 255, 0.1)',
                  color: activeTableTab === 'customers' ? '#051340' : '#9ca3af',
                  fontWeight: 800,
                }}
              >
                {customers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTableTab('technicians')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
                background: activeTableTab === 'technicians' ? 'rgba(56, 189, 248, 0.2)' : 'transparent',
                border: activeTableTab === 'technicians' ? '1px solid #38bdf8' : '1px solid rgba(255, 255, 255, 0.1)',
                color: activeTableTab === 'technicians' ? '#38bdf8' : '#9ca3af',
              }}
            >
              <span>Technicians Roster</span>
              <span
                style={{
                  fontSize: '10.5px',
                  padding: '1px 6px',
                  borderRadius: '10px',
                  background: activeTableTab === 'technicians' ? '#38bdf8' : 'rgba(255, 255, 255, 0.1)',
                  color: activeTableTab === 'technicians' ? '#051340' : '#9ca3af',
                  fontWeight: 800,
                }}
              >
                {technicians.length}
              </span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {activeTableTab === 'customers' && (
              <Link to="/customers" className="btn-secondary" style={{ textDecoration: 'none', fontSize: '11.5px', padding: '4px 10px' }}>
                Open Full CRM
              </Link>
            )}
            {activeTableTab === 'technicians' && (
              <Link to="/technicians" className="btn-secondary" style={{ textDecoration: 'none', fontSize: '11.5px', padding: '4px 10px' }}>
                Open Fleet Roster
              </Link>
            )}
          </div>
        </div>

        {activeTableTab === 'orders' && (
          <SmartTable
            columns={columns}
            data={orders}
            rowKey="id"
            defaultSortKey="time"
            defaultSortOrder="desc"
            onAddNew={handleOpenAddModal}
            addNewLabel="+ Add New Order"
            searchPlaceholder="Search orders, appliances, time, or zone..."
            maxHeight="calc(100vh - 330px)"
            onRowClick={(order) => setSelectedRecord({ type: 'order', data: order })}
            selectedRowKey={selectedRecord?.data?.id}
          />
        )}

        {activeTableTab === 'customers' && (
          <SmartTable
            columns={customerColumns}
            data={customers}
            rowKey="id"
            tableId="cmd_customers_table"
            defaultSortKey="totalSpend"
            defaultSortOrder="desc"
            searchPlaceholder="Search customers by name, email, phone, city..."
            maxHeight="calc(100vh - 330px)"
            onRowClick={(c) => setSelectedRecord({ type: 'customer', data: c })}
            selectedRowKey={selectedRecord?.data?.id}
          />
        )}

        {activeTableTab === 'technicians' && (
          <SmartTable
            columns={technicianColumns}
            data={technicians}
            rowKey="code"
            tableId="cmd_technicians_table"
            defaultSortKey="rating"
            defaultSortOrder="desc"
            searchPlaceholder="Search technicians by name, specialty, zone, code..."
            maxHeight="calc(100vh - 330px)"
            onRowClick={(t) => setSelectedRecord({ type: 'technician', data: t })}
            selectedRowKey={selectedRecord?.data?.code}
          />
        )}
      </div>

      {/* Edit Order Modal */}
      {editingOrder && (
        <div className="dispatch-modal-overlay show" onClick={() => setEditingOrder(null)}>
          <div className="dispatch-modal ch-crud-modal" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header ch-crud-modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
                <span>Edit Work Order</span>
              </h3>
              <button type="button" className="modal-close ch-crud-modal-close" onClick={() => setEditingOrder(null)}>✕</button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (editingOrder.location !== orders.find((o) => o.id === editingOrder.id)?.location && !isValidServiceZone(editingOrder.location)) {
                  alert('Please select a valid service zone from the Malaysian regions dropdown list.');
                  return;
                }
                const saved = await save(() => updateOrder(editingOrder.id, {
                  customer: editingOrder.customer,
                  customer_id: editingOrder.customer_id ?? null,
                  appliance: editingOrder.appliance,
                  issue: editingOrder.issue,
                  location: editingOrder.location,
                  urgency: editingOrder.urgency || 'NORMAL',
                  priority: editingOrder.urgency === 'CRITICAL' ? 'Critical' : editingOrder.urgency === 'URGENT' ? 'High' : 'Normal',
                  status: editingOrder.status,
                  aiEstimate: Number(editingOrder.aiEstimate ?? 0),
                  cost: editingOrder.cost || `RM ${(Number(editingOrder.aiEstimate ?? 0)).toFixed(2)}`,
                  assignedTech: editingOrder.matchedTechCode || '',
                  matchedTech: editingOrder.matchedTech || '',
                  matchedTechCode: editingOrder.matchedTechCode || '',
                  matchedTechZone: editingOrder.matchedTechZone || '',
                }));
                if (!saved) return;
                setEditingOrder(null);
              }}
              className="modal-body ch-crud-modal-body"
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <p className="modal-order-tag" style={{ margin: 0 }}>#{editingOrder.id}</p>
                <span className="status-pill active" style={{ fontSize: '11px' }}>{editingOrder.status}</span>
              </div>

              <div className="modal-grid ch-form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="ch-form-group">
                  <span className="modal-label">Customer Name</span>
                  <OrderCustomerInput order={editingOrder} onChange={setEditingOrder} />
                </div>
                <div className="ch-form-group">
                  <span className="modal-label">Urgency Level</span>
                  <select
                    className="ch-select"
                    value={editingOrder.urgency || 'NORMAL'}
                    onChange={(e) => setEditingOrder({ ...editingOrder, urgency: e.target.value })}
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="URGENT">URGENT</option>
                    <option value="NORMAL">NORMAL</option>
                    <option value="LOW">LOW</option>
                  </select>
                </div>
              </div>

              <CoverageZonePicker
                value={editingOrder.location || ''}
                onChange={(loc) => setEditingOrder({ ...editingOrder, location: loc })}
              />

              <div className="modal-grid ch-form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="ch-form-group">
                  <span className="modal-label">Order Status</span>
                  <select
                    className="ch-select"
                    value={editingOrder.status || 'PENDING'}
                    onChange={(e) => setEditingOrder({ ...editingOrder, status: e.target.value })}
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="OFFERED">OFFERED</option>
                    <option value="DISPATCHED">DISPATCHED</option>
                    <option value="ON_JOB">ON_JOB</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="CANCELLED">CANCELLED</option>
                  </select>
                </div>
                <div className="ch-form-group">
                  <span className="modal-label">Service Fee / Est. (RM)</span>
                  <input
                    type="number"
                    step="5"
                    className="ch-input"
                    value={editingOrder.aiEstimate ?? 0}
                    onChange={(e) => setEditingOrder({ ...editingOrder, aiEstimate: parseFloat(e.target.value) || 0, cost: `RM ${(parseFloat(e.target.value) || 0).toFixed(2)}` })}
                  />
                </div>
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Appliance Model & Category</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                  {APPLIANCE_TAG_OPTIONS.map((tag) => {
                    const active = (editingOrder.appliance || '').toLowerCase().includes(tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`ch-chip-btn ${active ? 'selected' : ''}`}
                        onClick={() => {
                          setEditingOrder({
                            ...editingOrder,
                            appliance: active ? editingOrder.appliance : `${tag} - ${editingOrder.appliance || ''}`.replace(/^ - /, '').trim(),
                          });
                        }}
                      >
                        {active ? `✓ ${tag}` : `+ ${tag}`}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  className="ch-input"
                  value={editingOrder.appliance || ''}
                  onChange={(e) => setEditingOrder({ ...editingOrder, appliance: e.target.value })}
                  required
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Reported Issue / Fault Symptoms</span>
                <textarea
                  className="ch-input"
                  rows={2}
                  style={{ resize: 'vertical' }}
                  value={editingOrder.issue || ''}
                  onChange={(e) => setEditingOrder({ ...editingOrder, issue: e.target.value })}
                  required
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Assigned Field Technician</span>
                <select
                  className="ch-select"
                  value={editingOrder.matchedTechCode || ''}
                  onChange={(e) => {
                    const technician = technicians.find((t) => t.code === e.target.value);
                    setEditingOrder({ ...editingOrder, matchedTech: technician?.name || '', matchedTechCode: e.target.value, matchedTechZone: technician?.zone || '', assignedTech: e.target.value });
                  }}
                >
                  <option value="">Unassigned</option>
                  {technicians.map((t) => (
                    <option key={t.code || t.name} value={t.code}>
                      {t.name} ({t.code}) - {t.status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="modal-footer ch-crud-modal-footer" style={{ marginTop: '16px' }}>
                <button type="button" className="btn-cancel btn-small outline ch-modal-cancel" onClick={() => setEditingOrder(null)}>Cancel</button>
                {saveError && <p role="alert">{saveError}</p>}
                <button type="submit" disabled={saving} className="btn-dispatch btn-primary ch-modal-save">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Order Modal */}
      {isAddingOrder && (
        <div className="dispatch-modal-overlay show" onClick={() => setIsAddingOrder(false)}>
          <div className="dispatch-modal ch-crud-modal" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header ch-crud-modal-header">
              <h3>+ Create New Work Order</h3>
              <button type="button" className="modal-close ch-crud-modal-close" onClick={() => setIsAddingOrder(false)}>✕</button>
            </div>
            <form onSubmit={handleSubmitAddOrder} className="modal-body ch-crud-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
                <span className="status-pill active" style={{ fontSize: '11px' }}>NEW ORDER</span>
              </div>

              <div className="modal-grid ch-form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="ch-form-group">
                  <span className="modal-label">Customer Name</span>
                  <OrderCustomerInput order={newOrder} onChange={setNewOrder} />
                </div>
                <div className="ch-form-group">
                  <span className="modal-label">Urgency Level</span>
                  <select
                    className="ch-select"
                    value={newOrder.urgency || 'NORMAL'}
                    onChange={(e) =>
                      setNewOrder({
                        ...newOrder,
                        urgency: e.target.value,
                        priority: e.target.value === 'CRITICAL' ? 'Critical' : e.target.value === 'URGENT' ? 'High' : 'Normal',
                      })
                    }
                  >
                    <option value="NORMAL">NORMAL</option>
                    <option value="URGENT">URGENT</option>
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="LOW">LOW</option>
                  </select>
                </div>
              </div>

              <CoverageZonePicker
                value={newOrder.location || ''}
                onChange={(loc) => setNewOrder({ ...newOrder, location: loc })}
              />

              <div className="modal-grid ch-form-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div className="ch-form-group">
                  <span className="modal-label">Initial Status</span>
                  <select
                    className="ch-select"
                    value={newOrder.status}
                    onChange={(e) => setNewOrder({ ...newOrder, status: e.target.value })}
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="OFFERED">OFFERED</option>
                    <option value="DISPATCHED">DISPATCHED</option>
                  </select>
                </div>
                <div className="ch-form-group">
                  <span className="modal-label">Service Fee / Est. (RM)</span>
                  <input
                    type="number"
                    step="5"
                    className="ch-input"
                    value={newOrder.aiEstimate}
                    onChange={(e) => setNewOrder({ ...newOrder, aiEstimate: parseFloat(e.target.value) || 0, cost: `RM ${(parseFloat(e.target.value) || 0).toFixed(2)}` })}
                  />
                </div>
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Appliance Model & Category</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '8px' }}>
                  {APPLIANCE_TAG_OPTIONS.map((tag) => {
                    const active = (newOrder.appliance || '').toLowerCase().includes(tag.toLowerCase());
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`ch-chip-btn ${active ? 'selected' : ''}`}
                        onClick={() => {
                          setNewOrder({
                            ...newOrder,
                            appliance: active ? newOrder.appliance : `${tag} - ${newOrder.appliance || ''}`.replace(/^ - /, '').trim(),
                          });
                        }}
                      >
                        {active ? `✓ ${tag}` : `+ ${tag}`}
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  className="ch-input"
                  placeholder="e.g. Midea 1.5HP Split AC"
                  value={newOrder.appliance}
                  onChange={(e) => setNewOrder({ ...newOrder, appliance: e.target.value })}
                  required
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Reported Issue / Fault Symptoms</span>
                <textarea
                  className="ch-input"
                  rows={2}
                  placeholder="Symptoms and diagnostics notes..."
                  value={newOrder.issue}
                  onChange={(e) => setNewOrder({ ...newOrder, issue: e.target.value })}
                  required
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Assigned Field Technician</span>
                <select
                  className="ch-select"
                  value={newOrder.matchedTechCode || ''}
                  onChange={(e) => {
                    const technician = technicians.find((t) => t.code === e.target.value);
                    setNewOrder({ ...newOrder, matchedTech: technician?.name || '', matchedTechCode: e.target.value, matchedTechZone: technician?.zone || '', assignedTech: e.target.value });
                  }}
                >
                  <option value="">Unassigned</option>
                  {technicians.map((t) => (
                    <option key={t.code || t.name} value={t.code}>
                      {t.name} ({t.code}) - {t.status}
                    </option>
                  ))}
                </select>
              </div>

              <div className="modal-footer ch-crud-modal-footer" style={{ marginTop: '16px' }}>
                <button type="button" className="btn-cancel btn-small outline ch-modal-cancel" onClick={() => setIsAddingOrder(false)}>Cancel</button>
                {saveError && <p role="alert">{saveError}</p>}
                <button type="submit" disabled={saving} className="btn-dispatch btn-primary ch-modal-save">Add</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Order Confirmation Modal */}
      {deletingOrder && (
        <div className="dispatch-modal-overlay show" onClick={() => setDeletingOrder(null)}>
          <div className="dispatch-modal ch-crud-modal" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header ch-crud-modal-header">
              <h3 style={{ color: '#ff4757', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ff4757" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                Confirm Order Deletion
              </h3>
              <button type="button" className="modal-close ch-crud-modal-close" onClick={() => setDeletingOrder(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ padding: '8px 4px 14px 4px' }}>
              <p style={{ margin: '0 0 14px 0', fontSize: '13.5px', color: '#e5e7eb', lineHeight: 1.5 }}>
                Are you sure you want to permanently delete order <strong style={{ color: '#ff7300', fontFamily: 'monospace' }}>#{deletingOrder.id}</strong>?
              </p>
              <div style={{ background: 'rgba(255, 255, 255, 0.04)', borderRadius: '6px', padding: '10px 14px', marginBottom: '14px', fontSize: '12px', color: '#9ca3af', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div>Client: <span style={{ color: '#fff' }}>{deletingOrder.customer}</span></div>
                <div>Appliance: <span style={{ color: '#fff' }}>{deletingOrder.appliance}</span></div>
                <div>Zone: <span style={{ color: '#fff' }}>{deletingOrder.location}</span></div>
                <div>Estimate: <span style={{ color: '#2ed573', fontWeight: 600 }}>RM {Number(deletingOrder.aiEstimate || 0).toFixed(2)}</span></div>
              </div>
              {saveError && <p role="alert">{saveError}</p>}
              <div className="modal-footer">
                <button type="button" className="btn-cancel" onClick={() => setDeletingOrder(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-cancel"
                  style={{
                    background: '#e84118',
                    borderColor: '#c23616',
                    color: '#fff',
                    fontWeight: 700,
                  }}
                  onClick={handleConfirmDeleteOrder}
                >
                  Delete Order
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CommandCenter;
