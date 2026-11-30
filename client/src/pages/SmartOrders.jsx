import OrderCustomerInput from '../components/OrderCustomerInput.jsx';
import { useFormSave } from '../hooks/useFormSave.js';
import { useState, useMemo } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';
import { useTechChatStore } from '../store/useTechChatStore.js';
import SmartTable from '../components/SmartTable.jsx';
import CategorySubcategoryFilter from '../components/CategorySubcategoryFilter.jsx';
import { resolveApplianceCategory, DEFAULT_TAXONOMY } from '../lib/categories.js';
import { calculateOrderSlaRisk } from '../lib/slaRisk.js';
import { detectLocalDuplicates } from '../lib/duplicateDetection.js';
import DuplicateReviewModal from '../components/DuplicateReviewModal.jsx';
import BatchDispatchPlanner from '../components/BatchDispatchPlanner.jsx';
import CoverageZonePicker from '../components/CoverageZonePicker.jsx';
import { isValidServiceZone } from '../lib/locationZones.js';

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

const SmartOrders = () => {
  const loadError = useDashboardStore((state) => state.loadErrors?.orders);
  const { save, saving, saveError, clearSaveError } = useFormSave();
  const { orders, technicians, addOrder, updateOrder, deleteOrder, dispatchTechnician, selectedRecord, setSelectedRecord } = useDashboardStore();
  const { openChatWithTech } = useTechChatStore();
  const [filter, setFilter] = useState('all');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedSubcategory, setSelectedSubcategory] = useState('all');
  
  // Smart Dispatch State & Controls
  const [activeDispatchOrder, setActiveDispatchOrder] = useState(null);
  const [dispatchTech, setDispatchTech] = useState('');
  const [selectedDispatchOrder, setSelectedDispatchOrder] = useState(null);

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
    status: 'PENDING',
  });
  const [deletingOrder, setDeletingOrder] = useState(null);
  const [showDispatchPlanner, setShowDispatchPlanner] = useState(false);
  const [selectedDuplicate, setSelectedDuplicate] = useState(null);

  // D8 Duplicate & Repeat-Fault Detection
  const duplicateFindings = useMemo(() => {
    return detectLocalDuplicates(orders);
  }, [orders]);

  const duplicateMap = useMemo(() => {
    const map = {};
    duplicateFindings.forEach((f) => {
      map[f.orderId] = f;
      map[f.relatedOrderId] = f;
    });
    return map;
  }, [duplicateFindings]);

  // Dynamic simulation for live tracking speed and route progression
  function handleOpenDispatch(order) {
    clearSaveError();
    setActiveDispatchOrder(order);
    setDispatchTech(order.matchedTechCode || '');
  }

  async function handleConfirmDispatch() {
    if (!dispatchTech) return;
    if (await save(() => dispatchTechnician(activeDispatchOrder.id, dispatchTech))) setActiveDispatchOrder(null);
  }

  // Compute live KPI metrics
  const pendingCount = useMemo(
    () => orders.filter((o) => (o.status || '').toUpperCase() === 'PENDING').length,
    [orders]
  );

  const emergencyCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.urgency || '').toUpperCase() === 'CRITICAL' ||
          (o.urgency || '').toUpperCase() === 'URGENT' ||
          (o.priority || '').toLowerCase() === 'critical'
      ).length,
    [orders]
  );

  const activeInTransitCount = useMemo(
    () =>
      orders.filter((o) => {
        const st = (o.status || '').toUpperCase();
        return st === 'DISPATCHED' || st === 'IN_TRANSIT' || st === 'IN ROUTE' || st === 'OFFERED';
      }).length,
    [orders]
  );

  const vanStockedCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          (o.partsStock || '').toLowerCase().includes('van') ||
          (o.partsStock || '').toLowerCase().includes('stock')
      ).length,
    [orders]
  );

  const vanStockedPct = orders.length > 0 ? Math.round((vanStockedCount / orders.length) * 100) : null;

  const completedCount = useMemo(
    () => orders.filter((o) => (o.status || '').toUpperCase() === 'COMPLETED').length,
    [orders]
  );

  // D2 SLA Risk Scoring per order
  const ordersWithRisk = useMemo(() => {
    return orders.map((o) => {
      const risk = calculateOrderSlaRisk(o, technicians);
      return {
        ...o,
        slaRiskScore: risk.risk,
        slaRiskBand: risk.band,
        slaRiskReasons: risk.reasons,
        slaSuggestedAction: risk.suggestedAction,
      };
    });
  }, [orders, technicians]);

  const atRiskCount = useMemo(
    () => ordersWithRisk.filter((o) => o.slaRiskBand === 'breached' || o.slaRiskBand === 'high').length,
    [ordersWithRisk]
  );

  // Compute category breakdown counts for tag chips
  const categoryCounts = useMemo(() => {
    const counts = { all: orders.length };
    orders.forEach((o) => {
      const res = resolveApplianceCategory(o);
      counts[res.group] = (counts[res.group] || 0) + 1;
      counts[res.category] = (counts[res.category] || 0) + 1;
    });
    return counts;
  }, [orders]);

  // Filter orders according to tab selection and category/subcategory tags
  const filteredOrders = useMemo(() => {
    return ordersWithRisk.filter((o) => {
      // 1. Status Filter
      if (filter === 'duplicate_review') {
        if (!duplicateMap[o.id]) return false;
      } else if (filter === 'at_risk') {
        if (o.slaRiskBand !== 'high' && o.slaRiskBand !== 'breached') return false;
      } else if (filter === 'emergency') {
        const isEmerg =
          (o.urgency || '').toUpperCase() === 'CRITICAL' ||
          (o.urgency || '').toUpperCase() === 'URGENT' ||
          (o.priority || '').toLowerCase() === 'critical';
        if (!isEmerg) return false;
      } else if (filter === 'pending') {
        if ((o.status || '').toUpperCase() !== 'PENDING') return false;
      } else if (filter === 'dispatched') {
        const st = (o.status || '').toUpperCase();
        if (st !== 'DISPATCHED' && st !== 'IN_TRANSIT' && st !== 'IN ROUTE' && st !== 'OFFERED') return false;
      } else if (filter === 'completed') {
        if ((o.status || '').toUpperCase() !== 'COMPLETED') return false;
      }

      // 2. Category & Subcategory Filter
      if (selectedCategory !== 'all' || selectedSubcategory !== 'all') {
        const res = resolveApplianceCategory(o);
        if (selectedCategory !== 'all' && res.group !== selectedCategory) {
          return false;
        }
        if (selectedSubcategory !== 'all' && res.category !== selectedSubcategory) {
          return false;
        }
      }

      return true;
    });
  }, [ordersWithRisk, filter, selectedCategory, selectedSubcategory]);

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
      issue: newOrder.issue.trim() || 'General maintenance & diagnostic',
      location: newOrder.location.trim(),
      urgency: newOrder.urgency || 'NORMAL',
      priority: newOrder.priority || 'Normal',
      status: newOrder.status || 'PENDING',
      cost: newOrder.cost || '',
      matchedTech: newOrder.matchedTech || '',
      dateCategory: 'Today',
      aiEstimate: Number(String(newOrder.cost).replace(/[^0-9.]/g, '')) || 0,
      assignedTech: '',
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

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingOrder) return;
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
      urgency: editingOrder.urgency,
      priority: editingOrder.priority,
      status: editingOrder.status,
    }));
    if (!saved) return;
    setEditingOrder(null);
  };

  // Dynamic CyberHub Smart Orders layout (Standard vs Compact View)
  const getColumns = (layoutView) => [
    {
      key: 'id',
      label: 'Order ID',
      width: '105px',
      sortType: 'alphabetical',
      render: (o) => (
        <div>
          <span className="order-id">#{o.id}</span>
          {duplicateMap[o.id] && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedDuplicate(duplicateMap[o.id]);
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                marginTop: '3px',
                padding: '1px 5px',
                borderRadius: '4px',
                fontSize: '9.5px',
                fontWeight: 700,
                background: duplicateMap[o.id].kind === 'repeat_fault' ? 'rgba(234, 179, 8, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                color: duplicateMap[o.id].kind === 'repeat_fault' ? '#eab308' : '#ef4444',
                border: `1px solid ${duplicateMap[o.id].kind === 'repeat_fault' ? 'rgba(234, 179, 8, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
                cursor: 'pointer',
              }}
              title={duplicateMap[o.id].explanation}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              {duplicateMap[o.id].kind === 'repeat_fault' ? 'Repeat' : 'Duplicate'}
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'dateCategory',
      label: 'Date Category',
      width: '115px',
      sortType: 'alphabetical',
      getValue: (o) => `${o.dateCategory} ${o.time}`,
      render: (o) => {
        const cat = (o.dateCategory || 'Today').toLowerCase().replace(' ', '-');
        const timePart = o.time && o.time.includes(' ') ? o.time.split(' ')[1] : '09:15';
        return (
          <div>
            <span className={`date-category-tag ${cat}`}>{o.dateCategory || 'Today'}</span>
            <div style={{ fontSize: '10px', color: '#6b7280', marginTop: '2px' }}>{timePart}</div>
          </div>
        );
      },
    },
    {
      key: 'customer',
      label: 'Client & Location',
      sortType: 'alphabetical',
      width: layoutView === 'standard' ? '280px' : '180px',
      className: 'ch-col-client',
      getValue: (o) => `${o.customer} ${o.location}`,
      render: (o) => {
        const u = (o.urgency || 'NORMAL').toLowerCase();
        const p = (o.priority || (o.urgency === 'CRITICAL' ? 'Critical' : 'Normal')).toLowerCase();
        const stock = o.partsStock || 'Unreported';
        const isOrderReq = stock.toLowerCase().includes('order');
        const isHub = stock.toLowerCase().includes('hub');
        const stockCls = isOrderReq ? 'order-req' : isHub ? 'hub-stock' : 'in-stock';

        if (layoutView === 'standard') {
          return (
            <div className="client-cell view-standard-cell" style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              {/* Row 1: Client Name */}
              <div
                className="client-name"
                style={{
                  fontSize: '13.5px',
                  fontWeight: 700,
                  color: '#f8fafc',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  lineHeight: 1.2,
                }}
              >
                {o.customer || 'Walk-In Customer'}
              </div>
              {/* Row 2: Location */}
              <div
                className="client-loc"
                style={{
                  fontSize: '11.5px',
                  color: '#9ca3af',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  lineHeight: 1.2,
                }}
              >
                {o.location || 'Unreported'}
              </div>
              {/* Row 3: Merged Urgency, Priority, and Parts Stock */}
              <div
                className="order-relocated-badges"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  lineHeight: 1,
                  flexWrap: 'nowrap',
                  marginTop: '3px',
                }}
              >
                <span
                  className={`urgency-pill ${u}`}
                  style={{ fontSize: '10px', padding: '1.5px 6px', lineHeight: 1.1 }}
                >
                  {o.urgency || 'NORMAL'}
                </span>
                <span
                  className={`priority-pill ${p}`}
                  style={{ fontSize: '10px', padding: '1.5px 6px', lineHeight: 1.1 }}
                >
                  {p === 'critical' ? 'Critical' : p.charAt(0).toUpperCase() + p.slice(1)}
                </span>
                <span
                  className={`truck-stock-tag ${stockCls}`}
                  style={{ fontSize: '10px', padding: '1.5px 6px', lineHeight: 1.1, borderRadius: '4px' }}
                >
                  {stock}
                </span>
              </div>
            </div>
          );
        }

        return (
          <div className="client-cell">
            <span className="client-name">{o.customer || 'Walk-In Customer'}</span>
            <span className="client-loc">{o.location || 'Unreported'}</span>
          </div>
        );
      },
    },
    {
      key: 'applianceIssue',
      label: 'Appliance & Reported Issue',
      sortType: 'alphabetical',
      width: layoutView === 'standard' ? '240px' : '200px',
      getValue: (o) => `${o.appliance} ${o.issue}`,
      render: (o) => (
        <div className="fault-cell">
          <span className="appliance-tag">{o.appliance || 'Home Appliance'}</span>
          <span className="fault-desc">{o.issue || 'Diagnostic Request'}</span>
        </div>
      ),
    },
    {
      key: 'urgency',
      label: 'Urgency',
      width: '100px',
      sortType: 'alphabetical',
      hideInStandard: true,
      className: 'ch-col-urgency',
      render: (o) => {
        const u = (o.urgency || 'NORMAL').toLowerCase();
        return <span className={`urgency-pill ${u}`}>{o.urgency || 'NORMAL'}</span>;
      },
    },
    {
      key: 'priority',
      label: 'Priority',
      width: '100px',
      sortType: 'alphabetical',
      hideInStandard: true,
      className: 'ch-col-priority',
      render: (o) => {
        const p = (o.priority || (o.urgency === 'CRITICAL' ? 'Critical' : 'Normal')).toLowerCase();
        return (
          <span className={`priority-pill ${p}`}>
            {p === 'critical' ? 'Critical' : p.charAt(0).toUpperCase() + p.slice(1)}
          </span>
        );
      },
    },
    {
      key: 'partsStock',
      label: 'Parts Stock',
      width: '115px',
      sortType: 'alphabetical',
      hideInStandard: true,
      className: 'ch-col-parts',
      render: (o) => {
        const stock = o.partsStock || 'Unreported';
        const isOrderReq = stock.toLowerCase().includes('order');
        const isHub = stock.toLowerCase().includes('hub');
        const cls = isOrderReq ? 'order-req' : isHub ? 'hub-stock' : 'in-stock';
        return <span className={`truck-stock-tag ${cls}`}>{stock}</span>;
      },
    },
    {
      key: 'slaRiskScore',
      label: 'SLA Risk',
      width: '120px',
      sortType: 'numeric',
      getValue: (o) => o.slaRiskScore ?? 0,
      render: (o) => {
        const band = o.slaRiskBand || 'low';
        const reasons = o.slaRiskReasons || [];
        const config = {
          breached: { bg: 'rgba(239, 68, 68, 0.18)', color: '#f87171', border: 'rgba(239, 68, 68, 0.45)', label: 'Breached' },
          high: { bg: 'rgba(249, 115, 22, 0.18)', color: '#fb923c', border: 'rgba(249, 115, 22, 0.45)', label: 'High Risk' },
          medium: { bg: 'rgba(245, 158, 11, 0.18)', color: '#fbbf24', border: 'rgba(245, 158, 11, 0.45)', label: 'Medium' },
          low: { bg: 'rgba(34, 197, 94, 0.18)', color: '#4ade80', border: 'rgba(34, 197, 94, 0.45)', label: 'Low' },
        }[band] || { bg: 'rgba(34, 197, 94, 0.18)', color: '#4ade80', border: 'rgba(34, 197, 94, 0.45)', label: 'Low' };

        return (
          <div
            title={reasons.join(' • ')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              background: config.bg,
              color: config.color,
              border: `1px solid ${config.border}`,
              padding: '2px 8px',
              borderRadius: '6px',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'help',
            }}
          >
            {band === 'breached' ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            ) : band === 'high' ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            ) : band === 'medium' ? (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
            <span>{config.label}</span>
          </div>
        );
      },
    },
    {
      key: 'matchedTech',
      label: layoutView === 'standard' ? 'Matched Tech & Status' : 'Matched Tech',
      width: layoutView === 'standard' ? '250px' : '200px',
      sortType: 'alphabetical',
      getValue: (o) => {
        const raw = o.matchedTech || o.assignedTech;
        return (!raw || /auto[- ]?dispatched/i.test(raw)) ? 'Unassigned' : raw;
      },
      render: (o) => {
        const raw = o.matchedTech || o.assignedTech;
        const techName = (!raw || /auto[- ]?dispatched/i.test(raw)) ? 'Unassigned' : raw;
        const s = String(o.status || 'PENDING').toUpperCase();
        const tagMap = {
          PENDING: { bg: 'rgba(255, 165, 2, 0.18)', color: '#ffa502', border: 'rgba(255, 165, 2, 0.45)', dot: '#ffa502', label: 'Pending Dispatch' },
          OFFERED: { bg: 'rgba(56, 189, 248, 0.18)', color: '#38bdf8', border: 'rgba(56, 189, 248, 0.45)', dot: '#38bdf8', label: 'Offered' },
          DISPATCHED: { bg: 'rgba(255, 115, 0, 0.18)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.45)', dot: '#ff8c2b', label: 'In Route' },
          IN_TRANSIT: { bg: 'rgba(255, 115, 0, 0.18)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.45)', dot: '#ff8c2b', label: 'In Transit' },
          ON_JOB: { bg: 'rgba(52, 152, 219, 0.18)', color: '#5dade2', border: 'rgba(52, 152, 219, 0.45)', dot: '#5dade2', label: 'On Job' },
          COMPLETED: { bg: 'rgba(46, 213, 115, 0.18)', color: '#2ed573', border: 'rgba(46, 213, 115, 0.45)', dot: '#2ed573', label: 'Completed' },
          CANCELLED: { bg: 'rgba(255, 71, 87, 0.18)', color: '#ff4757', border: 'rgba(255, 71, 87, 0.45)', dot: '#ff4757', label: 'Cancelled' },
        };
        const cfg = tagMap[s] || { bg: 'rgba(255, 115, 0, 0.15)', color: '#ff8c2b', border: 'rgba(255, 115, 0, 0.35)', dot: '#ff8c2b', label: s };

        if (layoutView === 'standard') {
          return (
            <div className="tech-cell" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <img
                  src={o.matchedTechAvatar || '/logo1.png'}
                  alt={techName}
                  className="tech-avatar-img"
                />
                <div>
                  <p className="tech-name" style={{ margin: 0, lineHeight: 1.2 }}>{techName}</p>
                </div>
              </div>
              <div style={{ marginTop: '2px' }}>
                <span
                  className={`status-pill status-tag-${s.toLowerCase().replace('_', '-')}`}
                  style={{
                    background: cfg.bg,
                    color: cfg.color,
                    border: `1px solid ${cfg.border}`,
                    padding: '2px 7px',
                    borderRadius: '12px',
                    fontWeight: 700,
                    fontSize: '10.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: cfg.dot, display: 'inline-block' }} />
                  {cfg.label}
                </span>
              </div>
            </div>
          );
        }

        return (
          <div className="tech-cell" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <img
              src={o.matchedTechAvatar || '/logo1.png'}
              alt={techName}
              className="tech-avatar-img"
            />
            <div>
              <p className="tech-name">{techName}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      width: '135px',
      sortType: 'alphabetical',
      hideInStandard: true,
      className: 'ch-col-status',
      render: (o) => {
        const s = String(o.status || 'PENDING').toUpperCase();
        const tagMap = {
          PENDING: { bg: 'rgba(255, 165, 2, 0.18)', color: '#ffa502', border: 'rgba(255, 165, 2, 0.45)', dot: '#ffa502', label: 'Pending Dispatch' },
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
      width: '145px',
      render: (o) => {
        const isPending = (o.status || '').toUpperCase() === 'PENDING' || (o.status || '').toUpperCase() === 'OFFERED';
        const raw = o.matchedTech || o.assignedTech;
        const techName = (!raw || /auto[- ]?dispatched/i.test(raw)) ? 'Unassigned' : raw;
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {isPending ? (
              <button
                type="button"
                className="btn-dispatch btn-dispatch-icon"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenDispatch(o);
                }}
                title="Smart Dispatch Technician"
                aria-label="Smart Dispatch Technician"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '28px',
                  height: '28px',
                  padding: 0,
                  borderRadius: '6px',
                  background: 'rgba(255, 115, 0, 0.15)',
                  border: '1px solid rgba(255, 115, 0, 0.4)',
                  color: '#ff8c2b',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1" y="3" width="15" height="13" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                className="btn-dispatch btn-livetrack-icon"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedDispatchOrder(o);
                }}
                title="Dispatch details"
                aria-label="Dispatch details"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '28px',
                  height: '28px',
                  padding: 0,
                  borderRadius: '6px',
                  background: 'rgba(52, 152, 219, 0.2)',
                  border: '1px solid #3498db',
                  color: '#38bdf8',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="22" y1="12" x2="18" y2="12" />
                  <line x1="6" y1="12" x2="2" y2="12" />
                  <line x1="12" y1="6" x2="12" y2="2" />
                  <line x1="12" y1="22" x2="12" y2="18" />
                  <circle cx="12" cy="3" r="1" />
                </svg>
              </button>
            )}
            <div className="table-action-btns" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                disabled={!(o.matchedTechCode || o.assignedTech) || techName === 'Unassigned'} className="btn-action-chat"
                title={`Chat with ${techName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  openChatWithTech({
                    code: o.matchedTechCode || o.assignedTech,
                    name: techName,
                    avatar: o.matchedTechAvatar,
                    zone: o.matchedTechZone || o.location,
                  });
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </button>
              <button
                type="button"
                className="btn-action-edit"
                title="Edit Record"
                onClick={(e) => {
                  e.stopPropagation();
                  clearSaveError();
                  setEditingOrder({ ...o });
                }}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
                </svg>
              </button>
              <button
                type="button"
                className="btn-action-delete"
                title="Delete Record"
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
          </div>
        );
      },
    },
  ];

  return (
    <div className="page-wrapper" style={{ minHeight: 'auto', paddingBottom: '6px' }}>
      {loadError && <p role="alert">Could not refresh orders.</p>}
      {/* Page Title & Subtitle */}
      <div className="page-header">
        <div>
          <h1>Orders and dispatch</h1>
          <p className="subtitle">
            Manage repair orders and technician assignments.
          </p>
        </div>
      </div>

      {/* 1. Dispatcher Operations KPI Ribbon */}
      <div className="dispatcher-kpi-ribbon">
        <div className="dispatcher-kpi-card">
          <div className="dispatcher-kpi-info">
            <h3>Pending Dispatch</h3>
            <span style={{ color: '#ffa502' }}>{pendingCount} Orders</span>
          </div>
          <div className="dispatcher-kpi-icon" style={{ background: 'rgba(255, 165, 2, 0.15)', color: '#ffa502' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
        </div>

        <div className="dispatcher-kpi-card">
          <div className="dispatcher-kpi-info">
            <h3>Emergency / Urgent</h3>
            <span style={{ color: '#ff6b6b' }}>{emergencyCount} Active</span>
          </div>
          <div className="dispatcher-kpi-icon" style={{ background: 'rgba(231, 76, 60, 0.15)', color: '#ff6b6b' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </div>
        </div>

        <div className="dispatcher-kpi-card">
          <div className="dispatcher-kpi-info">
            <h3>Assigned or in transit</h3>
            <span style={{ color: '#3498db' }}>{activeInTransitCount} orders</span>
          </div>
          <div className="dispatcher-kpi-icon" style={{ background: 'rgba(52, 152, 219, 0.15)', color: '#3498db' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="1" y="3" width="15" height="13" />
              <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
              <circle cx="5.5" cy="18.5" r="2.5" />
              <circle cx="18.5" cy="18.5" r="2.5" />
            </svg>
          </div>
        </div>

        <div className="dispatcher-kpi-card">
          <div className="dispatcher-kpi-info">
            <h3>Van Parts Stocked</h3>
            <span style={{ color: '#2ed573' }}>{vanStockedPct == null ? 'No orders' : vanStockedPct + '% of orders'}</span>
          </div>
          <div className="dispatcher-kpi-icon" style={{ background: 'rgba(46, 213, 115, 0.15)', color: '#2ed573' }}>
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
              <line x1="12" y1="22.08" x2="12" y2="12" />
            </svg>
          </div>
        </div>
      </div>

      {/* 2. Filter / Metrics Quick Bar */}
      <div className="orders-filter-bar">
        <button
          type="button"
          className={`filter-tab ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          All Orders ({orders.length})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'at_risk' ? 'active' : ''}`}
          style={{ color: '#fb923c', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '5px' }}
          onClick={() => setFilter('at_risk')}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
          At Risk ({atRiskCount})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'emergency' ? 'active' : ''}`}
          style={{ color: '#ff6b6b', fontWeight: 600 }}
          onClick={() => setFilter('emergency')}
        >
          Emergency ({emergencyCount})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'pending' ? 'active' : ''}`}
          onClick={() => setFilter('pending')}
        >
          Pending Dispatch ({pendingCount})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'dispatched' ? 'active' : ''}`}
          onClick={() => setFilter('dispatched')}
        >
          In Route / Active ({activeInTransitCount})
        </button>
        <button
          type="button"
          className={`filter-tab ${filter === 'completed' ? 'active' : ''}`}
          onClick={() => setFilter('completed')}
        >
          Completed ({completedCount})
        </button>
        {duplicateFindings.length > 0 && (
          <button
            type="button"
            className={`filter-tab ${filter === 'duplicate_review' ? 'active' : ''}`}
            style={{ color: '#ef4444', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '5px' }}
            onClick={() => setFilter('duplicate_review')}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
            Duplicate Review ({duplicateFindings.length})
          </button>
        )}
        <button
          type="button"
          className={`filter-tab ${showDispatchPlanner ? 'active' : ''}`}
          style={{ marginLeft: 'auto', color: '#ff7300', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px' }}
          onClick={() => setShowDispatchPlanner(!showDispatchPlanner)}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          Dispatch Planner
        </button>
      </div>

      {/* 2.2 Batch Dispatch Planner (D6) */}
      {showDispatchPlanner && (
        <BatchDispatchPlanner
          orders={orders}
          technicians={technicians}
          onApplyPlan={(assignments) => {
            return Promise.all(
              assignments.map((a) => dispatchTechnician(a.orderId, a.techCode))
            );
          }}
          onClose={() => setShowDispatchPlanner(false)}
        />
      )}

      {/* 2.5 CyberHub Category & Subcategory Filter System */}
      <CategorySubcategoryFilter
        taxonomy={DEFAULT_TAXONOMY}
        selectedCategory={selectedCategory}
        selectedSubcategory={selectedSubcategory}
        onSelectCategory={setSelectedCategory}
        onSelectSubcategory={setSelectedSubcategory}
        counts={categoryCounts}
      />

      {/* 3. Orders Smart Table (Height Reaches Near Bottom, Internal Scrollbar Only, Draggable Columns, Pagination) */}
      <div className="ch-card smart-orders-table-card" style={{ padding: 0, overflow: 'visible' }}>
        <SmartTable
          columns={getColumns}
          data={filteredOrders}
          rowKey="id"
          tableId="smart_orders"
          maxHeight="calc(100vh - 515px)"
          showIndex={true}
          defaultSortKey="dateCategory"
          defaultSortOrder="asc"
          onAddNew={handleOpenAddModal}
          addNewLabel="+ Add New Order"
          searchPlaceholder="Search Order ID, customer, appliance, issue, or technician..."
          onRowClick={(order) => setSelectedRecord({ type: 'order', data: order })}
          selectedRowKey={selectedRecord?.data?.id}
        />
      </div>

      {activeDispatchOrder && <div className="dispatch-modal-overlay show">
        <section className="dispatch-modal ch-crud-modal" role="dialog" aria-label="Assign technician">
          <header className="modal-header"><h2>Assign technician</h2></header>
          <p>{activeDispatchOrder.id} &middot; {activeDispatchOrder.customer}</p>
          <label>Technician <select className="ch-select" value={dispatchTech} onChange={(event) => setDispatchTech(event.target.value)}>
            <option value="">Select a technician</option>
            {technicians.map((tech) => <option key={tech.code} value={tech.code}>{tech.name} ({tech.code})</option>)}
          </select></label>
          {saveError && <p role="alert">{saveError}</p>}
          <footer className="modal-footer"><button onClick={() => setActiveDispatchOrder(null)}>Cancel</button>
            <button className="btn-dispatch" disabled={saving || !dispatchTech} onClick={handleConfirmDispatch}>Confirm assignment</button></footer>
        </section></div>}
      {selectedDispatchOrder && <div className="dispatch-modal-overlay show">
        <section className="dispatch-modal ch-crud-modal" role="dialog" aria-label="Dispatch details">
          <h2>Dispatch details</h2><p>{selectedDispatchOrder.id} &middot; {selectedDispatchOrder.status}</p>
          <p>Technician: {selectedDispatchOrder.matchedTech || selectedDispatchOrder.assignedTech || 'Unassigned'}</p>
          {selectedDispatchOrder.location && <p>Service address: {selectedDispatchOrder.location}</p>}
          {selectedDispatchOrder.dispatchNotes && <p>{selectedDispatchOrder.dispatchNotes}</p>}
          <button onClick={() => setSelectedDispatchOrder(null)}>Close</button>
        </section></div>}

      {/* 6. Order Edit Modal (CyberHub Old Layout) */}
      {editingOrder && (
        <div className="dispatch-modal-overlay show" onClick={() => setEditingOrder(null)}>
          <div
            className="dispatch-modal ch-crud-modal"
            style={{ maxWidth: '520px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header ch-crud-modal-header">
              <h3>Edit Service Order</h3>
              <button
                type="button"
                className="modal-close ch-crud-modal-close"
                onClick={() => setEditingOrder(null)}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="modal-body ch-crud-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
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
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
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
                />
              </div>

              <div className="modal-footer ch-crud-modal-footer" style={{ marginTop: '16px' }}>
                <button
                  type="button"
                  className="btn-cancel btn-small outline ch-modal-cancel"
                  onClick={() => setEditingOrder(null)}
                >
                  Cancel
                </button>
                {saveError && <p role="alert">{saveError}</p>}
                <button type="submit" disabled={saving} className="btn-dispatch btn-primary ch-modal-save">
                  Add
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Datalist for Orders Autocomplete Coverage Zones */}
      <datalist id="orders-coverage-zones">
        <option value="Petaling Jaya" />
        <option value="Subang Jaya" />
        <option value="Shah Alam" />
        <option value="Kuala Lumpur" />
        <option value="Ampang / Cheras" />
        <option value="Damansara" />
        <option value="Puchong" />
        <option value="Klang" />
        <option value="Cyberjaya / Putrajaya" />
        <option value="Bangsar / Mont Kiara" />
        <option value="Klang Valley" />
      </datalist>

      {/* 6. Add New Order Modal (CyberHub Old Layout) */}
      {isAddingOrder && (
        <div className="dispatch-modal-overlay show" onClick={() => setIsAddingOrder(false)}>
          <div
            className="dispatch-modal ch-crud-modal"
            style={{ maxWidth: '520px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header ch-crud-modal-header">
              <h3>+ Create New Service Order</h3>
              <button
                type="button"
                className="modal-close ch-crud-modal-close"
                onClick={() => setIsAddingOrder(false)}
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitAddOrder} className="modal-body ch-crud-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                <span className="status-pill active" style={{ fontSize: '11px' }}>NEW WORK ORDER</span>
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
                    value={newOrder.urgency}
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
                  placeholder="e.g. Samsung Inverter Refrigerator RF28R7351SR"
                  value={newOrder.appliance}
                  onChange={(e) => setNewOrder({ ...newOrder, appliance: e.target.value })}
                  required
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Reported Issue / Symptoms</span>
                <textarea
                  className="ch-input"
                  rows={2}
                  style={{ resize: 'vertical' }}
                  placeholder="Describe observed failure symptoms..."
                  value={newOrder.issue}
                  onChange={(e) => setNewOrder({ ...newOrder, issue: e.target.value })}
                />
              </div>

              <div className="ch-form-group">
                <span className="modal-label">Estimated Fee (RM)</span>
                <input
                  type="text"
                  className="ch-input"
                  value={newOrder.cost}
                  onChange={(e) => setNewOrder({ ...newOrder, cost: e.target.value })}
                />
              </div>

              <div className="modal-footer ch-crud-modal-footer" style={{ marginTop: '16px' }}>
                <button
                  type="button"
                  className="btn-cancel btn-small outline ch-modal-cancel"
                  onClick={() => setIsAddingOrder(false)}
                >
                  Cancel
                </button>
                {saveError && <p role="alert">{saveError}</p>}
                <button type="submit" disabled={saving} className="btn-dispatch btn-primary ch-modal-save">
                  + Create Order
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 7. Delete Work Order Confirmation Modal */}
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
            <div className="modal-body ch-crud-modal-body" style={{ padding: '8px 4px 14px 4px' }}>
              <p style={{ margin: '0 0 14px 0', fontSize: '13.5px', color: '#e5e7eb', lineHeight: 1.5 }}>
                Are you sure you want to permanently delete order <strong style={{ color: '#ff7300', fontFamily: 'monospace' }}>#{deletingOrder.id}</strong>?
              </p>
              <div style={{ background: 'rgba(255, 255, 255, 0.04)', borderRadius: '6px', padding: '10px 14px', marginBottom: '14px', fontSize: '12px', color: '#9ca3af', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div>Client: <span style={{ color: '#fff' }}>{deletingOrder.customer}</span></div>
                <div>Appliance: <span style={{ color: '#fff' }}>{deletingOrder.appliance}</span></div>
                <div>Location: <span style={{ color: '#fff' }}>{deletingOrder.location}</span></div>
                <div>Status: <span style={{ color: '#fff' }}>{deletingOrder.status}</span></div>
              </div>
              <div className="modal-footer ch-crud-modal-footer">
                <button type="button" className="btn-cancel btn-small outline ch-modal-cancel" onClick={() => setDeletingOrder(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-cancel btn-primary"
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

      {/* Duplicate Review Modal (D8) */}
      <DuplicateReviewModal
        isOpen={Boolean(selectedDuplicate)}
        finding={selectedDuplicate}
        onClose={() => setSelectedDuplicate(null)}
        onResolve={async (finding, action) => {
          if (action === 'link_and_cancel') {
            try {
              await updateOrder(finding.orderA.id, {
              status: 'CANCELLED',
              cancellationReason: `Duplicate of ORD-${finding.orderB.id}`,
              });
            } catch (error) {
              alert(error.message);
              return;
            }
          }
          setSelectedDuplicate(null);
        }}
      />
    </div>
  );
};

export default SmartOrders;
