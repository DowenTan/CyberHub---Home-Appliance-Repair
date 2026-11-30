import { useRef, useState } from 'react';
import { apiFetch } from '../lib/api.js';
import { useAuthStore } from '../store/useAuthStore.js';

const COMMON_EMOJIS = [
  '😀', '😂', '😊', '😍', '👍', '👏', '🙏', '🔥',
  '✅', '⚠️', '❌', '🔧', '🛠️', '📦', '🚚', '📍',
  '🕒', '💬', '📞', '📄', '💡', '🎉', '❤️', '👌',
];

const GIF_CATEGORIES = ['All', 'Greetings', 'Status & ETA', 'Work & Repair', 'Reactions'];

const FALLBACK_GIFS = [
  { id: 'hello', title: 'Hello', category: 'Greetings', url: 'https://media.giphy.com/media/3o7abB06u9bNzA8lu8/giphy.gif' },
  { id: 'thank-you', title: 'Thank You', category: 'Greetings', url: 'https://media.giphy.com/media/3oz8xIsloV7zOmt81G/giphy.gif' },
  { id: 'on-my-way', title: 'On My Way', category: 'Status & ETA', url: 'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif' },
  { id: 'thinking', title: 'Checking', category: 'Status & ETA', url: 'https://media.giphy.com/media/a5viI92PAF89q/giphy.gif' },
  { id: 'fixing', title: 'Fixing It', category: 'Work & Repair', url: 'https://media.giphy.com/media/3oKIPnAiaMCws8nOsE/giphy.gif' },
  { id: 'celebrate', title: 'Job Done', category: 'Work & Repair', url: 'https://media.giphy.com/media/26u4cqiYI30juCOGY/giphy.gif' },
  { id: 'thumbs-up', title: 'Thumbs Up', category: 'Reactions', url: 'https://media.giphy.com/media/111ebonMs90YLu/giphy.gif' },
  { id: 'perfect', title: 'Perfect', category: 'Reactions', url: 'https://media.giphy.com/media/3o7abKhOpu0NwenH3O/giphy.gif' },
];

export default function ChatAttachmentMenu({ onAttach, onInsertEmoji, threadId }) {
  const session = useAuthStore((state) => state.session);
  const [panel, setPanel] = useState(null); // null | 'emoji' | 'gif'
  const [gifQuery, setGifQuery] = useState('');
  const [gifCategory, setGifCategory] = useState('All');
  const [gifs, setGifs] = useState(FALLBACK_GIFS);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const photoInputRef = useRef(null);
  const docInputRef = useRef(null);

  async function searchGifs(q, cat = gifCategory) {
    setGifQuery(q);
    setGifCategory(cat);
    try {
      const res = await apiFetch(`/api/chat/giphy?q=${encodeURIComponent(q)}&category=${encodeURIComponent(cat)}`, {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {},
      });
      if (Array.isArray(res?.gifs)) {
        setGifs(res.gifs);
        return;
      }
    } catch {}
    const lower = q.trim().toLowerCase();
    const byCat = cat === 'All' ? FALLBACK_GIFS : FALLBACK_GIFS.filter((g) => g.category === cat);
    setGifs(lower ? byCat.filter((g) => g.title.toLowerCase().includes(lower)) : byCat);
  }

  async function handleFileSelected(file, kind) {
    if (!file || !threadId) return;
    setUploading(true);
    setUploadError('');
    try {
      const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
      const buf = await file.arrayBuffer();
      const res = await fetch(`${base}/api/chat/upload?thread_id=${encodeURIComponent(threadId)}&filename=${encodeURIComponent(file.name)}`, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: buf,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        throw new Error(data.detail || data.message || 'Upload failed.');
      }
      onAttach({ type: kind === 'photo' ? 'photo' : 'document', name: data.name || file.name, url: data.url });
    } catch (err) {
      setUploadError(err.message || 'Could not upload file.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '4px' }}>
      {onInsertEmoji && (
        <button
          type="button"
          className="btn-small outline"
          title="Insert emoji"
          aria-label="Emoji picker"
          onClick={() => setPanel(panel === 'emoji' ? null : 'emoji')}
        >
          😊
        </button>
      )}
      <button
        type="button"
        className="btn-small outline"
        title="Send GIF"
        aria-label="GIF picker"
        onClick={() => {
          const next = panel === 'gif' ? null : 'gif';
          setPanel(next);
          if (next === 'gif') void searchGifs(gifQuery, gifCategory);
        }}
      >
        GIF
      </button>
      {threadId && (
        <>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected(f, 'photo');
            }}
          />
          <button
            type="button"
            className="btn-small outline"
            title="Upload photo"
            aria-label="Upload photo"
            disabled={uploading}
            onClick={() => photoInputRef.current?.click()}
          >
            {uploading ? '...' : '📷'}
          </button>
          <input
            ref={docInputRef}
            type="file"
            accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected(f, 'document');
            }}
          />
          <button
            type="button"
            className="btn-small outline"
            title="Upload document"
            aria-label="Upload document"
            disabled={uploading}
            onClick={() => docInputRef.current?.click()}
          >
            📄
          </button>
        </>
      )}

      {uploadError && (
        <span style={{ color: '#ff4757', fontSize: '11px', marginLeft: '4px' }}>{uploadError}</span>
      )}

      {panel === 'emoji' && (
        <div className="ch-card" style={{ position: 'absolute', bottom: '100%', left: 0, padding: 10, width: 240, zIndex: 10, marginBottom: 6 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 4 }}>
            {COMMON_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  onInsertEmoji?.(em);
                  setPanel(null);
                }}
                style={{ background: 'transparent', border: 'none', fontSize: '18px', cursor: 'pointer', padding: 2 }}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}

      {panel === 'gif' && (
        <div className="ch-card" style={{ position: 'absolute', bottom: '100%', left: 0, padding: 10, width: 300, zIndex: 10, marginBottom: 6 }}>
          <input
            type="search"
            className="ch-input"
            placeholder="Search Giphy..."
            value={gifQuery}
            onChange={(e) => void searchGifs(e.target.value, gifCategory)}
            style={{ width: '100%', marginBottom: 6, fontSize: '12px' }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
            {GIF_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => void searchGifs(gifQuery, cat)}
                style={{
                  fontSize: '10.5px',
                  padding: '2px 7px',
                  borderRadius: '10px',
                  border: '1px solid',
                  borderColor: gifCategory === cat ? '#ff7300' : 'rgba(255,255,255,0.14)',
                  background: gifCategory === cat ? 'rgba(255,115,0,0.22)' : 'rgba(255,255,255,0.04)',
                  color: gifCategory === cat ? '#ff7300' : '#cbd5e1',
                  cursor: 'pointer',
                }}
              >
                {cat}
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
            {gifs.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => {
                  onAttach({ type: 'gif', name: g.title || 'GIF', url: g.url });
                  setPanel(null);
                }}
                style={{ padding: 0, border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, overflow: 'hidden', background: '#040d2d', cursor: 'pointer' }}
              >
                <img src={g.url} alt={g.title} style={{ width: '100%', height: 74, objectFit: 'cover', display: 'block' }} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
