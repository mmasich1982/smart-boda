// admin-console/src/pages/canteen/StudentForm.jsx
// Add / edit a student. Limits and blocked items are edited here because the school / Smart Bizna Admin controls them (not the till staff).
import React, { useState } from 'react';
import { createStudent, updateStudent } from '../../api/canteen';
import { errMsg } from './useCanteenResource';
import { Notice, Field, LEVELS, numOrNull } from './ui';
import StudentGuardians from './StudentGuardians';

const ids = (a) => (a || []).map(String);

export default function StudentForm({ businessId, student, items, categories, onSaved, onClose }) {
  const s = student || {};
  const [form, setForm] = useState({
    admission_no: s.admission_no || '', full_name: s.full_name || '', class_name: s.class_name || '', level: s.level || 'SCHOOL',
    student_app_enabled: !!s.student_app_enabled, student_mobile: s.student_mobile || '', whatsapp_consent: !!s.whatsapp_consent,
    allergy_note: s.allergy_note || '', daily_limit: s.daily_limit ?? '', per_txn_limit: s.per_txn_limit ?? '',
  });
  const [blockedItems, setBlockedItems] = useState(ids(s.blocked_item_ids));
  const [blockedCats, setBlockedCats] = useState(ids(s.blocked_category_ids));
  const [itemFilter, setItemFilter] = useState('');
  const [saved, setSaved] = useState(student || null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const toggle = (list, setList, id) => setList(list.includes(String(id)) ? list.filter((x) => x !== String(id)) : [...list, String(id)]);

  async function submit(e) {
    e.preventDefault();
    if (!form.admission_no.trim() || !form.full_name.trim()) { setMsg({ ok: false, text: 'The admission number and full name are needed.' }); return; }
    if (form.student_app_enabled && !form.student_mobile.trim()) { setMsg({ ok: false, text: 'Turn the Student app on only with the student mobile number the school registered.' }); return; }
    const daily = numOrNull(form.daily_limit); const txn = numOrNull(form.per_txn_limit);
    if ((form.daily_limit !== '' && (daily === null || daily < 0)) || (form.per_txn_limit !== '' && (txn === null || txn < 0))) { setMsg({ ok: false, text: 'A limit must be an amount of 0 or more (leave empty for no limit).' }); return; }
    const body = {
      admission_no: form.admission_no.trim(), full_name: form.full_name.trim(), class_name: form.class_name.trim() || null, level: form.level,
      student_app_enabled: form.student_app_enabled, student_mobile: form.student_mobile.trim() || null, whatsapp_consent: form.whatsapp_consent,
      allergy_note: form.allergy_note.trim() || null, daily_limit: daily, per_txn_limit: txn, blocked_item_ids: blockedItems, blocked_category_ids: blockedCats,
    };
    setBusy(true); setMsg(null);
    try {
      const r = saved?.id ? await updateStudent(businessId, saved.id, body) : await createStudent(businessId, body);
      setSaved({ ...(saved || {}), ...body, ...(r && typeof r === 'object' ? r : {}) });
      setMsg({ ok: true, text: saved?.id ? 'Student saved.' : 'Student added. You can now add the guardians below.' });
      onSaved();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The student did not save.') }); }
    finally { setBusy(false); }
  }

  const needle = itemFilter.trim().toLowerCase();
  const shownItems = items.filter((i) => !needle || (i.name || '').toLowerCase().includes(needle) || blockedItems.includes(String(i.id)));
  return (
    <div>
      <form className="cn-card" onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>{saved?.id ? `Edit ${saved.full_name}` : 'New student'}</h3>
        <Notice msg={msg} onClose={() => setMsg(null)} />
        <div className="cn-row">
          <Field label="Admission number"><input value={form.admission_no} onChange={set('admission_no')} maxLength={30} /></Field>
          <Field label="Full name"><input value={form.full_name} onChange={set('full_name')} maxLength={120} /></Field>
          <Field label="Class"><input value={form.class_name} onChange={set('class_name')} maxLength={30} /></Field>
          <Field label="Level"><select value={form.level} onChange={set('level')}>{LEVELS.map((l) => <option key={l} value={l}>{l === 'SCHOOL' ? 'School' : 'University'}</option>)}</select></Field>
        </div>
        <div className="cn-row">
          <label className="cn-field"><span>Student app</span><select value={form.student_app_enabled ? 'on' : 'off'} onChange={(e) => setForm({ ...form, student_app_enabled: e.target.value === 'on' })}><option value="off">Off</option><option value="on">On</option></select></label>
          <Field label="Student mobile (registered by the school)"><input value={form.student_mobile} onChange={set('student_mobile')} inputMode="tel" /></Field>
          <label className="cn-field"><span>WhatsApp consent (student)</span><input type="checkbox" checked={form.whatsapp_consent} onChange={(e) => setForm({ ...form, whatsapp_consent: e.target.checked })} /><small>WhatsApp messages go only with this consent and the guardian's opt-in.</small></label>
        </div>
        <Field label="Allergy note"><textarea rows={2} value={form.allergy_note} onChange={set('allergy_note')} maxLength={300} /></Field>
        <h4>Spending limits (KSh)</h4>
        <p className="muted">Set by the school or Smart Bizna Admin only. Parents and till staff cannot change them. Empty means no limit.</p>
        <div className="cn-row">
          <Field label="Daily limit"><input type="number" min="0" step="0.01" value={form.daily_limit} onChange={set('daily_limit')} /></Field>
          <Field label="Per-transaction limit"><input type="number" min="0" step="0.01" value={form.per_txn_limit} onChange={set('per_txn_limit')} /></Field>
        </div>
        <h4>Blocked categories</h4>
        <div>{categories.length === 0 ? <span className="muted">No categories.</span> : categories.map((c) => (
          <label key={c.id} style={{ marginRight: 16, display: 'inline-block' }}><input type="checkbox" checked={blockedCats.includes(String(c.id))} onChange={() => toggle(blockedCats, setBlockedCats, c.id)} /> {c.name}</label>
        ))}</div>
        <h4>Blocked items ({blockedItems.length})</h4>
        <input className="cn-in" placeholder="Filter items…" aria-label="Filter blocked items" value={itemFilter} onChange={(e) => setItemFilter(e.target.value)} style={{ marginBottom: 8 }} />
        <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 8, padding: 8, marginBottom: 12 }}>
          {shownItems.length === 0 ? <span className="muted">No items.</span> : shownItems.map((i) => (
            <label key={i.id} style={{ display: 'block' }}><input type="checkbox" checked={blockedItems.includes(String(i.id))} onChange={() => toggle(blockedItems, setBlockedItems, i.id)} /> {i.name}</label>
          ))}
        </div>
        <button className="cn-btn" disabled={busy}>{busy ? 'Saving…' : 'Save student'}</button>{' '}
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </form>
      {saved?.id && <StudentGuardians businessId={businessId} student={saved} onChanged={onSaved} />}
    </div>
  );
}
