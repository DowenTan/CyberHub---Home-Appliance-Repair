import { useMemo, useState } from 'react';
import { useDashboardStore } from '../store/useDashboardStore.js';

function ChartFullscreenModal({ title, onClose, children }) {
  if (!title) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(1, 6, 22, 0.82)',
        backdropFilter: 'blur(6px)',
        zIndex: 2500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '80vw',
          height: '80vh',
          background: 'linear-gradient(145deg, #051340, #01081f)',
          border: '1px solid rgba(255, 115, 0, 0.45)',
          borderRadius: '14px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          padding: '20px 24px',
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '10px' }}>
          <h3 style={{ margin: 0, color: '#ff7300', fontSize: '18px', fontWeight: 700 }}>{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close fullscreen chart"
            style={{
              background: 'rgba(255, 71, 87, 0.16)',
              border: '1px solid rgba(255, 71, 87, 0.45)',
              color: '#ff6b81',
              borderRadius: '8px',
              padding: '4px 10px',
              fontSize: '14px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            ✕
          </button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function PieChartBody({ segments, totalLabel = 'Total', size = 220 }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const sum = segments.reduce((acc, s) => acc + s.value, 0);
  const total = Math.max(1, sum);
  const r = 38;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const slices = segments.map((seg, idx) => {
    const frac = seg.value / total;
    const strokeDash = frac * circumference;
    const strokeOffset = offset;
    offset += strokeDash;
    return {
      ...seg,
      idx,
      strokeDash,
      strokeOffset,
      pct: sum > 0 ? ((seg.value / sum) * 100).toFixed(1) : '0.0',
    };
  });

  const active = hoverIdx !== null ? slices[hoverIdx] : null;
  const activeColor = active?.color || '#ff7300';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
      <div style={{ position: 'relative', width: `${size}px`, height: `${size}px`, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '4px auto' }}>
        <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="12" />
          {slices.map((slice) => {
            if (slice.value <= 0) return null;
            const isHovered = hoverIdx === slice.idx;
            return (
              <circle
                key={slice.label}
                cx="50"
                cy="50"
                r={r}
                fill="none"
                stroke={slice.color}
                strokeWidth={isHovered ? 15 : 12}
                strokeDasharray={`${slice.strokeDash} ${circumference}`}
                strokeDashoffset={-slice.strokeOffset}
                style={{
                  transition: 'all 0.25s ease',
                  cursor: 'pointer',
                  filter: isHovered ? `drop-shadow(0 0 8px ${slice.color})` : 'none',
                }}
                onMouseEnter={() => setHoverIdx(slice.idx)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            );
          })}
        </svg>

        <div style={{ position: 'absolute', textAlign: 'center', pointerEvents: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', maxWidth: '64%' }}>
          <span style={{ fontSize: '28px', fontWeight: 800, color: active ? activeColor : '#ffffff', display: 'block', lineHeight: 1.1, fontFamily: 'monospace', transition: 'color 0.25s ease' }}>
            {active ? `${active.pct}%` : sum}
          </span>
          <span style={{ fontSize: '10.5px', color: active ? activeColor : '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 600, marginTop: '3px', transition: 'color 0.25s ease' }}>
            {active ? `${active.label} (${active.value})` : totalLabel}
          </span>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px', maxWidth: '400px', margin: '10px auto 0', width: '100%' }}>
        {slices.map((s) => {
          const isHovered = hoverIdx === s.idx;
          return (
            <div
              key={s.label}
              onMouseEnter={() => setHoverIdx(s.idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                padding: '5px 9px',
                borderRadius: '6px',
                background: isHovered ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.025)',
                border: `1px solid ${isHovered ? s.color : 'rgba(255,255,255,0.06)'}`,
                fontSize: '11.5px',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
                {s.label}
              </span>
              <strong style={{ color: s.color, fontFamily: 'monospace', flexShrink: 0 }}>{s.value}</strong>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function CommandCenterCharts({ square = false }) {
  const orders = useDashboardStore((state) => state.orders || []);
  const technicians = useDashboardStore((state) => state.technicians || []);
  const [fullscreen, setFullscreen] = useState(false);
  const [activeTab, setActiveTab] = useState('orders');

  const pieSegments = useMemo(() => {
    const counts = { COMPLETED: 0, IN_PROGRESS: 0, PENDING: 0, CANCELLED: 0 };
    for (const o of orders) {
      const s = String(o.status || 'PENDING').toUpperCase();
      if (s === 'COMPLETED') counts.COMPLETED += 1;
      else if (s === 'CANCELLED') counts.CANCELLED += 1;
      else if (['DISPATCHED', 'ON_JOB', 'IN_PROGRESS', 'ASSIGNED'].includes(s)) counts.IN_PROGRESS += 1;
      else counts.PENDING += 1;
    }
    return [
      { label: 'Completed', value: counts.COMPLETED, color: '#2ed573' },
      { label: 'In Progress', value: counts.IN_PROGRESS, color: '#38bdf8' },
      { label: 'Pending', value: counts.PENDING, color: '#ff7300' },
      { label: 'Cancelled', value: counts.CANCELLED, color: '#ff4757' },
    ];
  }, [orders]);

  const techPie = useMemo(() => {
    let avail = 0;
    let busy = 0;
    let off = 0;
    for (const t of technicians) {
      const s = String(t.status || 'AVAILABLE').toUpperCase();
      if (s === 'AVAILABLE') avail += 1;
      else if (s === 'ON_JOB' || s === 'BUSY') busy += 1;
      else off += 1;
    }
    return [
      { label: 'Available', value: avail, color: '#2ed573' },
      { label: 'On Job / Busy', value: busy, color: '#f59e0b' },
      { label: 'Offline / Leave', value: off, color: '#64748b' },
    ];
  }, [technicians]);

  const activeSegments = activeTab === 'orders' ? pieSegments : techPie;
  const activeTotalLabel = activeTab === 'orders' ? 'Total Orders' : 'Total Fleet';

  return (
    <div style={{ marginBottom: square ? 0 : '20px', width: '100%' }}>
      <section
        className="ch-card analytics-chart-card"
        style={{
          padding: '16px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          ...(square ? { aspectRatio: '1 / 1', minHeight: '340px' } : {}),
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', flexWrap: 'wrap', gap: '10px', marginBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h3 style={{ margin: 0, fontSize: '16px', color: '#f8fafc' }}>
              {activeTab === 'orders' ? 'Order Status Distribution' : 'Technician Fleet Distribution'}
            </h3>
            <span className="mono" style={{ fontSize: '11px', color: '#ff7300', background: 'rgba(255, 115, 0, 0.15)', padding: '2px 8px', borderRadius: '4px', border: '1px solid rgba(255, 115, 0, 0.3)' }}>
              LIVE
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'inline-flex', background: 'rgba(255,255,255,0.04)', borderRadius: '8px', padding: '2px', border: '1px solid rgba(255,255,255,0.1)' }}>
              {[
                { id: 'orders', label: 'Orders' },
                { id: 'fleet', label: 'Technician Fleet' },
              ].map((tab) => {
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      padding: '4px 10px',
                      fontSize: '11.5px',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      background: isSelected ? 'rgba(255, 115, 0, 0.22)' : 'transparent',
                      color: isSelected ? '#ff9f43' : '#94a3b8',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <button type="button" className="btn-small outline" onClick={() => setFullscreen(true)} title="Fullscreen distribution chart">
              ⛶
            </button>
          </div>
        </div>

        <PieChartBody segments={activeSegments} totalLabel={activeTotalLabel} size={230} />
      </section>

      <ChartFullscreenModal
        title={fullscreen ? 'Order & Fleet Distribution (Fullscreen)' : ''}
        onClose={() => setFullscreen(false)}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px', alignItems: 'center', width: '100%' }}>
          <div>
            <h4 style={{ textAlign: 'center', color: '#38bdf8', marginBottom: '12px' }}>Order Statuses</h4>
            <PieChartBody segments={pieSegments} totalLabel="Total Orders" size={250} />
          </div>
          <div>
            <h4 style={{ textAlign: 'center', color: '#ff7300', marginBottom: '12px' }}>Technician Fleet</h4>
            <PieChartBody segments={techPie} totalLabel="Total Fleet" size={250} />
          </div>
        </div>
      </ChartFullscreenModal>
    </div>
  );
}
