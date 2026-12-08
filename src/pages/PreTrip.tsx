import { FormEvent, useState } from 'react';
import { useAuth } from '../lib/auth';
import { useTable } from '../lib/useTable';
import { dbWrite, newId } from '../lib/offline';
import { confetti } from '../lib/fx';
import type { PretripDone, PretripTask, TripEvent } from '../lib/types';
import { FIRST_FLIGHT } from '../config';
import { todayISO } from '../lib/util';
import Reminder from '../components/Reminder';

const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
const daysTo = (d: string) => Math.round((new Date(d + 'T12:00:00').getTime() - new Date(todayISO() + 'T12:00:00').getTime()) / 864e5);

export function usePretrip() {
  const { me } = useAuth();
  const tasks = useTable<PretripTask>('pretrip_tasks', { order: 'due_date' });
  const done = useTable<PretripDone>('pretrip_done');
  const row = (t: string, u = me?.id) => done.rows.find((d) => d.task_id === t && d.user_id === u);
  const isDone = (t: string, u = me?.id) => { const r = row(t, u); return !!r && !r.skipped; };
  const isSkipped = (t: string, u = me?.id) => !!row(t, u)?.skipped;
  // לכל אחת: רק המשימות שרלוונטיות לה
  const relevant = (u = me?.id) => tasks.rows.filter((t) => !isSkipped(t.id, u));
  const open = relevant().filter((t) => !isDone(t.id));
  return { tasks, done, isDone, isSkipped, relevant, open };
}

export default function PreTrip() {
  const { me, travelers, colorOf, nameOf, isAdmin } = useAuth();
  const { tasks, done, isDone, isSkipped, relevant, open } = usePretrip();
  const [showSkipped, setShowSkipped] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const events = useTable<TripEvent>('events', { order: 'starts_at' });
  const flight = (events.rows[0]?.starts_at || FIRST_FLIGHT);
  const daysLeft = Math.max(0, Math.ceil((new Date(flight).getTime() - Date.now()) / 864e5));
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');

  async function toggle(t: PretripTask, e: React.MouseEvent) {
    if (!me?.is_traveler) return;
    if (isDone(t.id)) {
      done.setRows((r) => r.filter((d) => !(d.task_id === t.id && d.user_id === me.id)));
      await dbWrite({ table: 'pretrip_done', kind: 'delete', match: { task_id: t.id, user_id: me.id } });
    } else {
      done.setRows((r) => [...r, { task_id: t.id, user_id: me.id }]);
      await dbWrite({ table: 'pretrip_done', kind: 'upsert', values: { task_id: t.id, user_id: me.id }, onConflict: 'task_id,user_id' });
      if (open.length === 1) confetti(e.clientX, e.clientY, 200, ['✈️', '✨', '💖', '🎒']);
    }
  }
  /** "לא רלוונטי לי": נעלמת מהרשימה ומהספירה שלה בלבד. אפשר להחזיר */
  async function setSkip(t: PretripTask, skip: boolean) {
    if (!me?.is_traveler) return;
    setMenu(null);
    done.setRows((r) => [...r.filter((d) => !(d.task_id === t.id && d.user_id === me.id)), ...(skip ? [{ task_id: t.id, user_id: me.id, skipped: true }] : [])]);
    await dbWrite({ table: 'pretrip_done', kind: 'delete', match: { task_id: t.id, user_id: me.id } });
    if (skip) await dbWrite({ table: 'pretrip_done', kind: 'insert', values: { task_id: t.id, user_id: me.id, skipped: true } });
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !due) return;
    await dbWrite({ table: 'pretrip_tasks', kind: 'insert', values: { id: newId(), title: title.trim(), due_date: due, note: null, created_by: me?.id, created_at: new Date().toISOString() } });
    setTitle(''); setDue(''); tasks.reload();
  }
  async function remove(id: string) { await dbWrite({ table: 'pretrip_tasks', kind: 'delete', match: { id } }); tasks.reload(); }

  const mineList = me?.is_traveler ? relevant() : tasks.rows;
  const total = mineList.length;
  const mine = total - open.length;
  const skippedList = me?.is_traveler ? tasks.rows.filter((t) => isSkipped(t.id)) : [];
  return (
    <div className="stack-lg narrow">
      <div>
        <h1>לפני הטיסה</h1>
        <p className="muted">כל מה שצריך לסגור לפני שעולות על המטוס. כל אחת מסמנת לעצמה.</p>
      </div>
      <section className="card pretrip-head">
        <div className="pt-days"><b className="tnum">{daysLeft}</b><span>ימים לטיסה ✈️</span></div>
        {me?.is_traveler && <div className="pt-me"><span className="small muted">סגרת</span><b className="tnum">{mine}/{total}</b><div className="bar"><i style={{ width: total ? (mine / total) * 100 + '%' : 0 }} /></div></div>}
        <div className="pt-all">
          {travelers.map((t) => {
            const rel = relevant(t.id); const n = rel.filter((x) => isDone(x.id, t.id)).length;
            return <span key={t.id} className="small" style={{ ['--c' as any]: t.color }}><i className="dot" /> {t.display_name.split(' ')[0]} {n}/{rel.length}</span>;
          })}
        </div>
      </section>
      {me?.is_traveler && open.length === 0 && total > 0 && <p className="ok pt-done">✨ הכול סגור! אפשר רק לחכות לטיסה</p>}
      <ul className="pt-list">
        {mineList.map((t) => {
          const d = isDone(t.id), left = daysTo(t.due_date);
          const status = d ? 'done' : left < 0 ? 'late' : left <= 3 ? 'soon' : '';
          return (
            <li key={t.id} className={'card pt-item ' + status}>
              <label className="check">
                <input type="checkbox" checked={d} onChange={() => {}} onClick={(e) => toggle(t, e)} disabled={!me?.is_traveler} />
                <span className="grow">
                  <b>{t.title}</b>
                  {t.note && <span className="small muted pt-note">{t.note}</span>}
                </span>
              </label>
              <div className="pt-side">
                <span className={'pt-due small ' + status}>{d ? '✓ סגור' : left < 0 ? `⚠️ איחור ${-left} ימים` : left === 0 ? '⏰ היום!' : `עד ${fmt(t.due_date)}`}</span>
                <span className="dots">{travelers.map((x) => isSkipped(t.id, x.id)
                  ? <i key={x.id} title={`${nameOf(x.id)}: לא רלוונטי`} className="dot skip" style={{ ['--c' as any]: colorOf(x.id) }} />
                  : <i key={x.id} title={nameOf(x.id)} className={'dot' + (isDone(t.id, x.id) ? '' : ' off')} style={{ ['--c' as any]: colorOf(x.id) }} />)}</span>
                {me?.is_traveler && !d && (
                  <span className="pt-more">
                    <button className="icon-btn" aria-label="אפשרויות" aria-expanded={menu === t.id} onClick={() => setMenu(menu === t.id ? null : t.id)}>⋯</button>
                    {menu === t.id && <span className="pt-menu"><button onClick={() => setSkip(t, true)}>🚫 לא רלוונטי לי</button>
                      {(t.created_by === me?.id || isAdmin) && <button onClick={() => { setMenu(null); if (confirm('למחוק את המשימה לכולן?')) remove(t.id); }}>🗑️ מחיקה לכולן</button>}</span>}
                  </span>
                )}
                {!me?.is_traveler && isAdmin && <button className="icon-btn" aria-label="מחיקה לכולן" onClick={() => { if (confirm('למחוק את המשימה לכולן?')) remove(t.id); }}>×</button>}
              </div>
            </li>
          );
        })}
      </ul>
      {skippedList.length > 0 && (
        <section className="pt-skipped">
          <button className="link-btn" onClick={() => setShowSkipped((v) => !v)}>{showSkipped ? '▲' : '▼'} לא רלוונטי לי ({skippedList.length})</button>
          {showSkipped && <ul className="pt-skip-list">{skippedList.map((t) => (
            <li key={t.id}><span className="grow">{t.title}</span><button className="btn btn-small" onClick={() => setSkip(t, false)}>↩ להחזיר</button></li>
          ))}</ul>}
        </section>
      )}
      <form className="card form-row" onSubmit={add}>
        <input id="pt-title" className="grow" placeholder="משימה נוספת" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input id="pt-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="עד מתי" />
        <button className="btn btn-primary" disabled={!title.trim() || !due}>הוספה</button>
      </form>
      <Reminder />
      <p className="muted small">עם התראות מופעלות: כל בוקר ב-10:00 תגיע תזכורת על משימות שהדדליין שלהן עבר או מתקרב.</p>
    </div>
  );
}

/** באנר בדף הבית: כמה משימות פתוחות לפני הטיסה */
export function PretripBanner() {
  const { me } = useAuth();
  const { open, tasks } = usePretrip();
  if (!me?.is_traveler || !tasks.rows.length || !open.length) return null;
  const late = open.filter((t) => daysTo(t.due_date) < 0).length;
  return (
    <a href="#/pretrip" className={'card pt-banner' + (late ? ' late' : '')}>
      <span className="pt-b-icon">✈️</span>
      <span className="grow"><b>{open.length} משימות פתוחות לפני הטיסה</b><span className="small">{late ? `⚠️ ${late} באיחור · ` : ''}הבאה: {open[0].title}</span></span>
      <span aria-hidden="true">←</span>
    </a>
  );
}
