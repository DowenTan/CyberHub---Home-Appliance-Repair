import { useEffect, useState } from 'react';

export default function DocumentPreviewModal({ doc, onClose }) {
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    setZoom(1);
  }, [doc]);

  useEffect(() => {
    if (!doc) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, onClose]);

  if (!doc || !doc.url) return null;

  const isImage = /\.(png|jpe?g|gif|webp|bmp|svg)(\?|$)/i.test(doc.url) || doc.type === 'image' || doc.type === 'photo';

  const handleAskCopilot = () => {
    const label = doc.name || (isImage ? 'Image' : 'Document');
    window.dispatchEvent(new CustomEvent('cyberhub:ask-copilot', {
      detail: {
        prompt: `Please analyze this ${isImage ? 'image' : 'document'} (${label}): ${doc.url}`,
        attachment: doc,
      },
    }));
    onClose?.();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${doc.name || 'Document'}`}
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
          border: '1px solid rgba(56, 189, 248, 0.45)',
          borderRadius: '14px',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.85)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            padding: '12px 18px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
            background: 'rgba(2, 9, 33, 0.9)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <span style={{ fontSize: '16px' }}>📄</span>
            <strong
              style={{
                color: '#f8fafc',
                fontSize: '14px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {doc.name || 'Document Preview'}
            </strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0, flexWrap: 'wrap' }}>
            {isImage && (
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'rgba(15, 23, 42, 0.85)', border: '1px solid rgba(148, 163, 184, 0.25)', borderRadius: '8px', padding: '2px 6px' }}>
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  style={{ background: 'transparent', border: 'none', color: '#e2e8f0', cursor: 'pointer', fontSize: '14px', fontWeight: 700, padding: '2px 6px' }}
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Reset zoom"
                  onClick={() => setZoom(1)}
                  style={{ background: 'transparent', border: 'none', color: '#38bdf8', cursor: 'pointer', fontSize: '11.5px', fontWeight: 700, minWidth: '44px', textAlign: 'center' }}
                  title="Reset zoom to 100%"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))}
                  style={{ background: 'transparent', border: 'none', color: '#e2e8f0', cursor: 'pointer', fontSize: '14px', fontWeight: 700, padding: '2px 6px' }}
                >
                  +
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={handleAskCopilot}
              className="btn-small outline"
              style={{ color: '#c084fc', borderColor: 'rgba(168, 85, 247, 0.5)', background: 'rgba(168, 85, 247, 0.12)', cursor: 'pointer' }}
            >
              Ask Copilot
            </button>
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              download={doc.name}
              className="btn-small outline"
              style={{ color: '#38bdf8', borderColor: 'rgba(56, 189, 248, 0.45)', textDecoration: 'none' }}
            >
              Download / Open
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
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
        </div>

        <div
          onWheel={(e) => {
            if (!isImage) return;
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.15 : -0.15;
            setZoom((z) => Math.min(4, Math.max(0.5, Number((z + delta).toFixed(2)))));
          }}
          style={{ flex: 1, background: '#020718', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'auto', padding: '12px' }}
        >
          {isImage ? (
            <img
              src={doc.url}
              alt={doc.name || 'Preview'}
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                transform: `scale(${zoom})`,
                transformOrigin: 'center center',
                transition: 'transform 0.12s ease-out',
              }}
            />
          ) : (
            <iframe
              src={doc.url}
              title={doc.name || 'Document Preview'}
              style={{ width: '100%', height: '100%', border: 'none', background: '#fff' }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
