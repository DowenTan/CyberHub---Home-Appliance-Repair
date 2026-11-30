import { useState } from 'react';
import { useDashboardStore } from '../store/useDashboardStore';

export default function FieldServiceReportsModal({ isOpen, orderData, onClose }) {
  const orders = useDashboardStore((state) => state.orders || []);
  const [selected, setSelected] = useState('');
  if (!isOpen) return null;
  const order = orderData || orders.find((entry) => entry.id === selected);
  const fields = order
    ? [
        ['Order', order.id],
        ['Customer', order.customer],
        ['Service location', order.location],
        ['Appliance', order.appliance],
        ['Model', order.modelNumber],
        ['Serial number', order.serialNumber],
        ['Reported issue', order.issue],
        ['Technician', order.techName || order.matchedTech || order.assignedTech],
        ['Status', order.status],
        ['Created', order.time || order.date],
        ['Completed', order.completionTime],
        ['Dispatch notes', order.dispatchNotes],
        ['Estimate', order.cost],
      ].filter(([, value]) => value != null && value !== '')
    : [];

  return (
    <div
      className="dispatch-modal-overlay show"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(1, 6, 22, 0.82)',
        backdropFilter: 'blur(6px)',
        zIndex: 2100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
    >
      <section
        className="dispatch-modal ch-crud-modal"
        role="dialog"
        aria-label="Field service report"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(760px, 92vw)',
          maxHeight: '85vh',
          overflowY: 'auto',
          background: 'linear-gradient(145deg, #051340, #01081f)',
          border: '1px solid rgba(255, 115, 0, 0.4)',
          borderRadius: '14px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          padding: '22px 24px',
          color: '#f8fafc',
        }}
      >
        <header
          className="modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            paddingBottom: '12px',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                width: '10px',
                height: '10px',
                borderRadius: '50%',
                background: '#ff7300',
                boxShadow: '0 0 8px #ff7300',
              }}
            />
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#ff7300' }}>
              Field service report
            </h2>
          </div>
          <button
            type="button"
            className="btn-small outline"
            onClick={onClose}
            style={{ color: '#cbd5e1', borderColor: 'rgba(255, 255, 255, 0.2)' }}
          >
            Close
          </button>
        </header>

        {!orderData && (
          <label style={{ display: 'block', marginBottom: '16px' }}>
            <span style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '6px', fontWeight: 600 }}>
              Repair order
            </span>
            <select
              className="ch-input"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
              style={{ width: '100%' }}
            >
              <option value="">Select an order</option>
              {orders.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.id} {entry.customer}
                </option>
              ))}
            </select>
          </label>
        )}

        {!order ? (
          <p style={{ color: '#94a3b8', fontSize: '13px', padding: '16px 0' }}>
            {orders.length ? 'Select an order to view its service record.' : 'No repair orders available.'}
          </p>
        ) : (
          <>
            <dl
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '10px',
                margin: '0 0 18px 0',
              }}
            >
              {fields.map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    background: 'rgba(2, 9, 33, 0.75)',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '8px',
                    padding: '10px 12px',
                  }}
                >
                  <dt style={{ fontSize: '10.5px', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '3px' }}>
                    {label}
                  </dt>
                  <dd style={{ margin: 0, fontSize: '13px', color: '#f8fafc', fontWeight: 600 }}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>

            {order.quotations?.length > 0 && (
              <section style={{ marginBottom: '18px' }}>
                <h3 style={{ fontSize: '14px', color: '#38bdf8', margin: '0 0 10px 0' }}>Quotations</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {order.quotations.map((quote) => (
                    <article
                      key={quote.id}
                      style={{
                        background: 'rgba(56, 189, 248, 0.08)',
                        border: '1px solid rgba(56, 189, 248, 0.3)',
                        borderRadius: '8px',
                        padding: '10px 14px',
                      }}
                    >
                      <h4 style={{ margin: '0 0 4px 0', fontSize: '13px', color: '#38bdf8' }}>
                        Version {quote.version} &middot; {quote.status}
                      </h4>
                      <p style={{ margin: '0 0 4px 0', fontSize: '12.5px', color: '#e2e8f0' }}>{quote.description}</p>
                      <p style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: '#2ed573' }}>
                        RM {Number(quote.total_myr).toFixed(2)}
                      </p>
                      {quote.decision_reason && (
                        <p style={{ margin: '4px 0 0 0', fontSize: '11.5px', color: '#94a3b8' }}>
                          {quote.decision_reason}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '14px' }}>
              <button type="button" className="btn-small outline" onClick={onClose}>
                Close
              </button>
              <button type="button" className="btn-small primary" onClick={() => window.print()}>
                Print report
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
