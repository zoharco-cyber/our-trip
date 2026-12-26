import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Photo } from '../lib/types';
import { usePhotoUrls, deletePhoto } from '../lib/photos';
import { useAuth } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { Who } from './Avatar';

export default function PhotoGrid({ photos, onChange, placeName }: { photos: Photo[]; onChange: () => void; placeName?: (id: string | null) => string | undefined }) {
  const { guest } = useAuth();
  const urls = usePhotoUrls(photos);
  const [idx, setIdx] = useState<number | null>(null);
  // שינוי מיידי במסך, לפני שהשרת עונה
  const [pub, setPub] = useState<Record<string, boolean>>({});
  const isPub = (p: Photo) => pub[p.id] ?? p.is_public;

  async function togglePublic(p: Photo) {
    const v = !isPub(p);
    setPub((x) => ({ ...x, [p.id]: v }));
    await supabase.from('photos').update({ is_public: v }).eq('id', p.id); onChange();
  }

  return (
    <>
      <div className="photo-grid">
        {photos.map((p, i) => (
          <div key={p.id} className="photo-cell">
            <button className="photo" onClick={() => setIdx(i)} aria-label="פתיחת התמונה">
              {urls[p.path] ? <img src={urls[p.path]} alt={p.caption || ''} loading="lazy" /> : <span className="ph" />}
            </button>
            {!guest && (
              <button className={'photo-eye' + (isPub(p) ? ' on' : '')} onClick={() => togglePublic(p)}
                aria-pressed={isPub(p)} title={isPub(p) ? 'גלוי לאורחים. לחיצה מסתירה' : 'מוסתר מאורחים. לחיצה מציגה'}>
                {isPub(p) ? '👁 גלוי' : '🙈'}
              </button>
            )}
          </div>
        ))}
      </div>
      {idx !== null && photos[idx] && (
        <Viewer photos={photos} idx={idx} setIdx={setIdx} urls={urls} guest={guest} isPub={isPub} togglePublic={togglePublic}
          placeName={placeName} onDeleted={() => { setIdx(null); onChange(); }} />
      )}
    </>
  );
}

/** צפייה במסך מלא: מעל כל האפליקציה (portal), סגירה למעלה, החלקה בין תמונות, פעולות בפס קבוע למטה */
function Viewer({ photos, idx, setIdx, urls, guest, isPub, togglePublic, placeName, onDeleted }: {
  photos: Photo[]; idx: number; setIdx: (i: number | null) => void; urls: Record<string, string>; guest: boolean;
  isPub: (p: Photo) => boolean; togglePublic: (p: Photo) => void; placeName?: (id: string | null) => string | undefined; onDeleted: () => void;
}) {
  const cur = photos[idx];
  const n = photos.length;
  const [confirmDel, setConfirmDel] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const go = (d: number) => { setConfirmDel(false); setIdx((idx + d + n) % n); };
  const close = () => setIdx(null);

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', k);
    // כפתור "חזרה" של הטלפון סוגר את התמונה במקום לצאת מהעמוד
    history.pushState({ viewer: true }, '');
    const pop = () => setIdx(null);
    window.addEventListener('popstate', pop);
    document.documentElement.classList.add('viewer-open');
    return () => {
      window.removeEventListener('keydown', k); window.removeEventListener('popstate', pop);
      document.documentElement.classList.remove('viewer-open');
      if (history.state?.viewer) history.back();
    };
  }, []);
  useEffect(() => {
    // ימין-לשמאל: חץ שמאלה = הבאה
    const k = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft') go(1); if (e.key === 'ArrowRight') go(-1); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [idx]);

  async function del() {
    await deletePhoto(cur); onDeleted();
  }

  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label="תמונה"
      onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const t = touch.current; touch.current = null; if (!t || n < 2) return;
        const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
        else if (dy > 90 && Math.abs(dy) > Math.abs(dx) * 1.5) close(); // החלקה למטה סוגרת
      }}>
      <div className="viewer-top">
        <button className="viewer-close" onClick={close} aria-label="סגירה">✕</button>
        <span className="viewer-count tnum">{idx + 1} / {n}</span>
        <span className="viewer-meta small">{placeName?.(cur.place_id) && <b>{placeName(cur.place_id)}</b>}{!guest && <Who id={cur.created_by} />}</span>
      </div>
      <div className="viewer-stage" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        {urls[cur.path] ? <img key={cur.id} src={urls[cur.path]} alt={cur.caption || ''} /> : <span className="viewer-loading">טוען…</span>}
        {n > 1 && <>
          <button className="viewer-nav next" onClick={() => go(1)} aria-label="הבאה">‹</button>
          <button className="viewer-nav prev" onClick={() => go(-1)} aria-label="הקודמת">›</button>
        </>}
      </div>
      {cur.caption && <p className="viewer-caption">{cur.caption}</p>}
      {!guest && (
        <div className="viewer-bar">
          <button className={'viewer-pub' + (isPub(cur) ? ' on' : '')} onClick={() => togglePublic(cur)} aria-pressed={isPub(cur)}>
            <span className="viewer-switch" aria-hidden="true"><i /></span>
            {isPub(cur) ? '👁 גלוי לאורחים' : '🙈 מוסתר מאורחים'}
          </button>
          {confirmDel
            ? <span className="row gap"><button className="btn btn-small btn-danger" onClick={del}>למחוק</button><button className="btn btn-small" onClick={() => setConfirmDel(false)}>ביטול</button></span>
            : <button className="viewer-del" onClick={() => setConfirmDel(true)} aria-label="מחיקה">🗑️</button>}
        </div>
      )}
    </div>,
    document.body,
  );
}
