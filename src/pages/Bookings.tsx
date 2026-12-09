import { FormEvent, useEffect, useState } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { useAuth } from '../lib/auth';
import { dbWrite, newId } from '../lib/offline';
import { IMG, shrinkImage, shrunkName } from '../lib/image';
import { useTable } from '../lib/useTable';
import { supabase } from '../lib/supabase';
import type { Booking } from '../lib/types';
import { fmtDateTime, safeFileName } from '../lib/util';
import { Empty } from '../components/Avatar';

export const BOOKING_KINDS: Record<string, string> = { 'טיסה': '✈️', 'אוטובוס': '🚌', 'לינה': '🛏️', 'סיור': '🧭', 'אחר': '📌' };

type Field = { k: string; label: string; ltr?: boolean; tel?: boolean; map?: boolean; ph?: string; wide?: boolean };
/** שדות לפי סוג ההזמנה. אף אחד לא חובה */
export const KIND_FIELDS: Record<string, { when: [string, string]; fields: Field[] }> = {
  'טיסה': { when: ['המראה', 'נחיתה'], fields: [
    { k: 'airline', label: 'חברה', ph: 'LATAM' }, { k: 'flight', label: 'מספר טיסה', ltr: true, ph: 'LA 2045' }, { k: 'terminal', label: 'טרמינל', ltr: true },
    { k: 'gate', label: 'שער', ltr: true }, { k: 'seats', label: 'מושבים', ltr: true, ph: '14A, 14B' }, { k: 'bag', label: 'מזוודה', ph: '23 ק״ג' }] },
  'אוטובוס': { when: ['יציאה', 'הגעה'], fields: [
    { k: 'company', label: 'חברה', ph: 'Cruz del Sur' }, { k: 'station', label: 'תחנת יציאה', map: true, wide: true }, { k: 'platform', label: 'רציף', ltr: true },
    { k: 'seats', label: 'מושבים', ltr: true }, { k: 'class', label: 'סוג', ph: 'cama / semi-cama' }] },
  'לינה': { when: ['צ׳ק־אין', 'צ׳ק־אאוט'], fields: [
    { k: 'address', label: 'כתובת', map: true, wide: true }, { k: 'room', label: 'חדר', ph: '8 מיטות' }, { k: 'phone', label: 'טלפון', ltr: true, tel: true },
    { k: 'paid', label: 'תשלום', ph: 'שולם / נשאר $40' }] },
  'סיור': { when: ['התחלה', 'סיום'], fields: [
    { k: 'company', label: 'חברה' }, { k: 'meet', label: 'נקודת מפגש', map: true, wide: true }, { k: 'pickup', label: 'שעת איסוף', ltr: true, ph: '04:30' },
    { k: 'bring', label: 'מה להביא', wide: true }, { k: 'phone', label: 'טלפון', ltr: true, tel: true }] },
  'אחר': { when: ['מתי', 'עד'], fields: [] },
};
const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60e3).toISOString().slice(0, 16) : '');
const mapLink = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const fileKey = (b: Booking) => `bk:${b.id}:${b.file_path}`;

/** פתיחת הקובץ המצורף: מהטלפון אם נשמר, אחרת מהשרת (ונשמר לפעם הבאה) */
async function openFile(b: Booking) {
  if (!b.file_path) return;
  const w = window.open('', '_blank');
  let blob: Blob | undefined = await idbGet(fileKey(b)).catch(() => undefined);
  if (!blob) { const { data } = await supabase.storage.from('photos').download(b.file_path); if (data) { blob = data; idbSet(fileKey(b), data).catch(() => {}); } }
  if (!blob) { w?.close(); alert('הקובץ לא זמין כרגע. צריך קליטה פעם אחת כדי לשמור אותו בטלפון.'); return; }
  const url = URL.createObjectURL(blob);
  if (w) w.location.href = url; else location.href = url;
}

export default function Bookings() {
  const { travelers, me } = useAuth();
  const { rows, reload } = useTable<Booking>('bookings', { order: 'starts_at' });
  const [edit, setEdit] = useState<Booking | 'new' | null>(null);
  const [showPast, setShowPast] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  // שומרים בטלפון את הקבצים של ההזמנות הקרובות, כדי שיהיו זמינים בלי קליטה
  useEffect(() => {
    if (!navigator.onLine) return;
    rows.filter((b) => b.file_path && new Date(b.ends_at || b.starts_at).getTime() >= Date.now()).forEach(async (b) => {
      if (await idbGet(fileKey(b)).catch(() => undefined)) return;
      const { data } = await supabase.storage.from('photos').download(b.file_path!); if (data) idbSet(fileKey(b), data).catch(() => {});
    });
  }, [rows]);

  async function copy(t: string) { try { await navigator.clipboard.writeText(t); setCopied(t); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ } }

  const now = Date.now();
  const upcoming = rows.filter((b) => new Date(b.ends_at || b.starts_at).getTime() >= now);
  const past = rows.filter((b) => new Date(b.ends_at || b.starts_at).getTime() < now);

  const Card = (b: Booking) => {
    const conf = KIND_FIELDS[b.kind] || KIND_FIELDS['אחר'];
    const det = b.details || {};
    const filled = conf.fields.filter((f) => (det[f.k] || '').trim());
    const ppl = b.people && b.people.length && b.people.length < travelers.length ? travelers.filter((t) => b.people!.includes(t.id)) : null;
    return (
      <li key={b.id} className={'card booking bk-card' + ((b as any).__pending ? ' is-pending' : '')}>
        <div className="bk-top">
          <span className="b-icon">{BOOKING_KINDS[b.kind] || '📌'}</span>
          <div className="grow">
            <b className="bk-title">{b.title}</b>
            <span className="small bk-when">{fmtDateTime(b.starts_at)}{b.ends_at && <> ← {fmtDateTime(b.ends_at)}</>}</span>
          </div>
          {me?.is_traveler || me?.is_admin ? <button className="bk-edit" onClick={() => setEdit(b)}>✏️ עריכה</button> : null}
        </div>
        {filled.length > 0 && (
          <div className="bk-grid">
            {filled.map((f) => {
              const v = det[f.k];
              const inner = <><small>{f.label}</small><b dir={f.ltr ? 'ltr' : undefined}>{f.tel ? '☎ ' : f.map ? '📍 ' : ''}{v}</b></>;
              return f.tel ? <a key={f.k} className={'bk-f' + (f.wide ? ' wide' : '')} href={`tel:${v.replace(/[^\d+]/g, '')}`}>{inner}</a>
                : f.map ? <a key={f.k} className={'bk-f' + (f.wide ? ' wide' : '')} href={mapLink(v)} target="_blank" rel="noopener noreferrer">{inner}</a>
                : <div key={f.k} className={'bk-f' + (f.wide ? ' wide' : '')}>{inner}</div>;
            })}
          </div>
        )}
        {b.ref_code && (
          <button className="bk-ref" onClick={() => copy(b.ref_code!)} title="העתקה">
            <span><small>מספר הזמנה</small><b dir="ltr">{b.ref_code}</b></span>
            <span className="bk-copy">{copied === b.ref_code ? '✓ הועתק' : '⧉ העתקה'}</span>
          </button>
        )}
        {(b.file_path || b.notes) && (
          <div className="bk-extra">
            {b.file_path && <button className="bk-file" onClick={() => openFile(b)}>📎 {b.file_name || 'קובץ מצורף'}</button>}
            {b.notes && <span className="muted small">{b.notes}</span>}
          </div>
        )}
        {ppl && <div className="bk-ppl small">מי בהזמנה: {ppl.map((t) => <span key={t.id} style={{ ['--c' as any]: t.color }}><i className="dot" />{t.display_name.split(' ')[0]}</span>)}</div>}
      </li>
    );
  };

  return (
    <div className="stack-lg narrow">
      <div className="row-between">
        <div><h1>כרטיסים והזמנות</h1><p className="muted">טיסות, אוטובוסים, לינות וסיורים. זמין גם בלי אינטרנט.</p></div>
        <button className="btn btn-primary" onClick={() => setEdit('new')}>הזמנה חדשה</button>
      </div>
      {upcoming.length === 0 ? <Empty title="אין הזמנות קרובות">הוסיפי טיסה, אוטובוס או הוסטל.</Empty> : <ul className="bookings">{upcoming.map(Card)}</ul>}
      {past.length > 0 && <button className="link-btn muted" onClick={() => setShowPast((v) => !v)}>{showPast ? 'הסתרת' : 'הצגת'} הזמנות שעברו ({past.length})</button>}
      {showPast && <ul className="bookings past">{past.map(Card)}</ul>}
      {edit && <BookingEditor booking={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function BookingEditor({ booking, onClose, onSaved }: { booking: Booking | null; onClose: () => void; onSaved: () => void }) {
  const { travelers } = useAuth();
  const [kind, setKind] = useState(booking?.kind || 'טיסה');
  const [title, setTitle] = useState(booking?.title || '');
  const [when, setWhen] = useState(toLocal(booking?.starts_at));
  const [until, setUntil] = useState(toLocal(booking?.ends_at));
  const [ref, setRef] = useState(booking?.ref_code || '');
  const [notes, setNotes] = useState(booking?.notes || '');
  const [det, setDet] = useState<Record<string, string>>(booking?.details || {});
  const [people, setPeople] = useState<string[]>(booking?.people?.length ? booking.people : travelers.map((t) => t.id));
  const [file, setFile] = useState<File | null>(null);
  const [dropFile, setDropFile] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const conf = KIND_FIELDS[kind] || KIND_FIELDS['אחר'];
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !when) return;
    setBusy(true); setErr(null);
    const id = booking?.id || newId();
    const clean: Record<string, string> = {};
    Object.entries(det).forEach(([k, v]) => { if ((v || '').trim()) clean[k] = v.trim(); });
    const values: Record<string, any> = {
      kind, title: title.trim(), starts_at: new Date(when).toISOString(), ends_at: until ? new Date(until).toISOString() : null,
      ref_code: ref.trim() || null, notes: notes.trim() || null, details: clean,
      people: people.length === travelers.length ? null : people, updated_at: new Date().toISOString(),
    };
    // קובץ מצורף: עולה רק כשיש קליטה
    if (file) {
      if (!navigator.onLine) { setBusy(false); setErr('בלי קליטה אי אפשר לצרף קובץ. שמרי בלי, ותצרפי כשתחזור קליטה.'); return; }
      const blob = await shrinkImage(file, IMG.doc);
      const name = shrunkName(file.name, blob, file);
      const path = `bookings/${id}/${Date.now()}-${safeFileName(name)}`;
      const up = await supabase.storage.from('photos').upload(path, blob, { contentType: blob.type || file.type || undefined });
      if (up.error) { setBusy(false); setErr('הקובץ לא עלה. נסי שוב.'); return; }
      Object.assign(values, { file_path: path, file_name: file.name, file_mime: blob.type || file.type || null });
      idbSet(`bk:${id}:${path}`, blob).catch(() => {});
      if (booking?.file_path) supabase.storage.from('photos').remove([booking.file_path]).then(() => {}, () => {});
    } else if (dropFile && booking?.file_path) {
      Object.assign(values, { file_path: null, file_name: null, file_mime: null });
      supabase.storage.from('photos').remove([booking.file_path]).then(() => {}, () => {});
    }
    const r = booking
      ? await dbWrite({ table: 'bookings', kind: 'update', values, match: { id } })
      : await dbWrite({ table: 'bookings', kind: 'insert', values: { id, ...values, created_at: new Date().toISOString() } });
    setBusy(false);
    if (r === 'error') { setErr('לא נשמר. נסי שוב.'); return; }
    onSaved();
  }
  async function remove() {
    if (!booking) return;
    setBusy(true);
    if (booking.file_path) supabase.storage.from('photos').remove([booking.file_path]).then(() => {}, () => {});
    await dbWrite({ table: 'bookings', kind: 'delete', match: { id: booking.id } });
    setBusy(false); onSaved();
  }

  return (
    <div className="bk-sheet-wrap" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="bk-sheet stack" onSubmit={save} role="dialog" aria-label={booking ? 'עריכת הזמנה' : 'הזמנה חדשה'}>
        <div className="row-between"><h2>{booking ? '✏️ עריכת הזמנה' : '✨ הזמנה חדשה'}</h2><button type="button" className="icon-btn" aria-label="סגירה" onClick={onClose}>✕</button></div>
        <div className="chips">{Object.keys(BOOKING_KINDS).map((k) => <button type="button" key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{BOOKING_KINDS[k]} {k}</button>)}</div>
        <label className="field"><span>מה?</span><input id="bk-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'לינה' ? 'שם ההוסטל' : 'למשל: לימה ← קוסקו'} /></label>
        <div className="form-grid">
          <label className="field"><span>{conf.when[0]}</span><input id="bk-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
          <label className="field"><span>{conf.when[1]} (לא חובה)</span><input id="bk-until" type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        </div>
        {conf.fields.length > 0 && <>
          <p className="bk-sec">{BOOKING_KINDS[kind]} פרטי {kind} <span className="muted">(מה שיודעות, השאר אפשר אחר כך)</span></p>
          <div className="bk-fields">
            {conf.fields.map((f) => (
              <label key={f.k} className={'field' + (f.wide ? ' wide' : '')}><span>{f.label}</span>
                <input id={`bk-${f.k}`} dir={f.ltr ? 'ltr' : undefined} inputMode={f.tel ? 'tel' : undefined} placeholder={f.ph} value={det[f.k] || ''} onChange={(e) => setDet((d) => ({ ...d, [f.k]: e.target.value }))} /></label>
            ))}
          </div>
        </>}
        <label className="field"><span>מספר הזמנה</span><input id="bk-ref" dir="ltr" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="XK72QP" /></label>
        <label className="field"><span>הערות</span><input id="bk-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="צ׳ק־אין אונליין נפתח 24 שעות לפני…" /></label>
        <div className="field"><span>📎 כרטיס / אישור (PDF או צילום)</span>
          {booking?.file_path && !file && !dropFile
            ? <div className="row gap wrap"><span className="small">📎 {booking.file_name}</span><button type="button" className="link-btn" onClick={() => setDropFile(true)}>הסרה</button><label className="link-btn">החלפה<input type="file" hidden accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label></div>
            : <div className="row gap wrap"><input type="file" accept="image/*,application/pdf" onChange={(e) => { setFile(e.target.files?.[0] || null); setDropFile(false); }} />{file && <span className="small muted">{file.name}</span>}</div>}
        </div>
        {travelers.length > 1 && (
          <div className="field"><span>מי בהזמנה</span>
            <div className="chips">{travelers.map((t) => { const on = people.includes(t.id); return (
              <button type="button" key={t.id} className={'chip' + (on ? ' on' : '')} style={{ ['--c' as any]: t.color }} onClick={() => setPeople((p) => (on ? p.filter((x) => x !== t.id) : [...p, t.id]))}>{on ? '✓ ' : ''}{t.display_name.split(' ')[0]}</button>); })}</div>
          </div>
        )}
        {err && <p className="bad small"><b>{err}</b></p>}
        <div className="row gap bk-actions">
          {booking && (confirmDel
            ? <><button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>כן, למחוק</button><button type="button" className="btn" onClick={() => setConfirmDel(false)}>ביטול</button></>
            : <button type="button" className="link-btn bad" onClick={() => setConfirmDel(true)}>🗑️ מחיקה</button>)}
          <button className="btn btn-primary grow" disabled={busy || !title.trim() || !when || !people.length}>{busy ? 'שומרת…' : 'שמירה'}</button>
        </div>
      </form>
    </div>
  );
}

/** ההזמנה הבאה, לדף הבית */
export function NextBooking() {
  const { rows } = useTable<Booking>('bookings', { order: 'starts_at' });
  const next = rows.find((b) => new Date(b.starts_at).getTime() >= Date.now());
  if (!next) return null;
  return (
    <a href="#/bookings" className="card next-booking">
      <span className="b-icon">{BOOKING_KINDS[next.kind] || '📌'}</span>
      <div className="grow"><span className="muted small">הדבר הבא</span><b>{next.title}</b><span className="small">{fmtDateTime(next.starts_at)}{next.ref_code && <> · {next.ref_code}</>}</span></div>
    </a>
  );
}
