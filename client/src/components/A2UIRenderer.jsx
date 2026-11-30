import { useState } from 'react';
import { validateA2UIPayload } from '../lib/a2uiValidator';

function A2UIComponentView({ comp, onAction }) {
  const [activeTab, setActiveTab] = useState(0);
  const [formState, setFormState] = useState({});

  switch (comp.type) {
    case 'text':
      return <div style={{ fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.5 }}>{comp.text}</div>;

    case 'badge':
      return (
        <span
          style={{
            display: 'inline-block',
            fontSize: '10px',
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: '999px',
            background: comp.variant === 'warn' ? 'rgba(245,158,11,0.18)' : 'rgba(56,189,248,0.18)',
            border: `1px solid ${comp.variant === 'warn' ? '#f59e0b' : '#38bdf8'}`,
            color: comp.variant === 'warn' ? '#fcd34d' : '#7dd3fc',
          }}
        >
          {comp.text}
        </span>
      );

    case 'stat_cards':
      return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(95px, 1fr))', gap: '6px' }}>
          {(comp.items || []).map((it, idx) => (
            <div key={idx} className="ch-card" style={{ padding: '7px 9px', margin: 0 }}>
              <div style={{ fontSize: '10px', color: '#94a3b8', textTransform: 'uppercase' }}>{it.label}</div>
              <div className="mono" style={{ fontSize: '13.5px', fontWeight: 700, color: '#f8fafc' }}>{it.value}</div>
            </div>
          ))}
        </div>
      );

    case 'key_value_list':
      return (
        <div className="ch-card" style={{ padding: '8px 10px', margin: 0, display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '12px' }}>
          {comp.title && <strong style={{ color: '#38bdf8' }}>{comp.title}</strong>}
          {(comp.items || []).map((it, idx) => (
            <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span style={{ color: '#94a3b8' }}>{it.key || it.label}</span>
              <span className="mono" style={{ color: '#f8fafc', fontWeight: 600 }}>{it.value}</span>
            </div>
          ))}
        </div>
      );

    case 'table':
      return (
        <div style={{ overflowX: 'auto', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)' }}>
          <table className="orders-table" style={{ width: '100%', fontSize: '11.5px' }}>
            {Array.isArray(comp.columns) && comp.columns.length > 0 && (
              <thead>
                <tr>{comp.columns.map((c, i) => <th key={i}>{c}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {(comp.rows || []).map((row, rIdx) => (
                <tr key={rIdx}>{(Array.isArray(row) ? row : []).map((cell, cIdx) => <td key={cIdx}>{String(cell)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      );

    case 'chart':
      return (
        <div className="ch-card" style={{ padding: '8px 10px', margin: 0 }}>
          {comp.title && <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#38bdf8', marginBottom: '6px' }}>{comp.title}</div>}
          {(comp.items || []).map((it, idx) => {
            const pct = Math.min(100, Math.max(0, Number(it.pct ?? it.value ?? 0)));
            return (
              <div key={idx} style={{ marginBottom: '4px', fontSize: '11px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
                  <span>{it.label}</span>
                  <span className="mono">{it.value}</span>
                </div>
                <div style={{ height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: '#ff7300' }} />
                </div>
              </div>
            );
          })}
        </div>
      );

    case 'timeline':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderLeft: '2px solid rgba(56,189,248,0.4)', paddingLeft: '10px' }}>
          {(comp.items || []).map((it, idx) => (
            <div key={idx} style={{ fontSize: '11.5px' }}>
              <div style={{ color: '#38bdf8', fontWeight: 700 }}>{it.title || it.step || `Step ${idx + 1}`}</div>
              {it.detail && <div style={{ color: '#cbd5e1' }}>{it.detail}</div>}
            </div>
          ))}
        </div>
      );

    case 'citation_list':
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: '#94a3b8' }}>
          {(comp.items || []).map((it, idx) => (
            <div key={idx} style={{ padding: '4px 8px', borderRadius: '6px', background: 'rgba(15,23,42,0.55)', border: '1px solid rgba(148,163,184,0.2)' }}>
              <strong style={{ color: '#e2e8f0' }}>{it.title || it.source_id}</strong> {it.page ? `(p.${it.page})` : ''} — {it.snippet}
            </div>
          ))}
        </div>
      );

    case 'choice_chips':
      return (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {(comp.items || []).map((it, idx) => (
            <button
              key={idx}
              type="button"
              className="btn-small outline"
              onClick={() => onAction?.({ intent: it.intent || 'run_report', label: it.label, payload: it.payload || {} })}
            >
              {it.label}
            </button>
          ))}
        </div>
      );

    case 'action_button':
      return comp.action ? (
        <button
          type="button"
          className="btn-small outline"
          style={{ color: '#38bdf8', borderColor: 'rgba(56,189,248,0.45)' }}
          onClick={() => onAction?.(comp.action)}
        >
          {comp.action.label}
        </button>
      ) : null;

    case 'confirm_card':
      return (
        <div className="ch-card" style={{ padding: '10px', margin: 0, borderColor: 'rgba(245,158,11,0.45)' }}>
          {comp.title && <div style={{ fontWeight: 700, color: '#fbbf24', fontSize: '12px' }}>{comp.title}</div>}
          {comp.text && <div style={{ fontSize: '12px', color: '#e2e8f0', margin: '4px 0 8px' }}>{comp.text}</div>}
          {comp.action && (
            <button type="button" className="btn-small primary" onClick={() => onAction?.(comp.action)}>
              {comp.action.label}
            </button>
          )}
        </div>
      );

    case 'form':
      return (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (comp.action) onAction?.({ ...comp.action, payload: { ...comp.action.payload, ...formState } });
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}
        >
          {(comp.items || []).map((field, idx) => (
            <input
              key={idx}
              className="ch-input"
              placeholder={field.label || field.name}
              value={formState[field.name] ?? ''}
              onChange={(e) => setFormState((prev) => ({ ...prev, [field.name]: e.target.value }))}
            />
          ))}
          {comp.action && <button type="submit" className="btn-small primary">{comp.action.label}</button>}
        </form>
      );

    case 'tabs': {
      const tabList = comp.tabs || [];
      const current = tabList[activeTab];
      return (
        <div>
          <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
            {tabList.map((t, idx) => (
              <button
                key={idx}
                type="button"
                className="btn-small outline"
                style={{ borderColor: idx === activeTab ? '#ff7300' : undefined, color: idx === activeTab ? '#ff7300' : undefined }}
                onClick={() => setActiveTab(idx)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {current && <div style={{ fontSize: '12px', color: '#e2e8f0' }}>{current.content}</div>}
        </div>
      );
    }

    default:
      return null;
  }
}

export default function A2UIRenderer({ ui, onAction }) {
  const validated = validateA2UIPayload(ui);
  if (!validated || !validated.components.length) return null;
  return (
    <div data-testid="a2ui-surface" data-version={validated.version} style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' }}>
      {validated.components.map((comp, idx) => (
        <A2UIComponentView key={comp.id || idx} comp={comp} onAction={onAction} />
      ))}
    </div>
  );
}
