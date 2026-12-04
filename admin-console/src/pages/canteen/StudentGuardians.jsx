// admin-console/src/pages/canteen/StudentGuardians.jsx
// Guardians of one student (maximum two). The server's 409 messages (PHONE_ALREADY_IN_SMART_BIZNA, TWO_GUARDIANS_MAX) are shown as written.
import React, { useState } from 'react';
import { addGuardian, removeGuardian } from '../../api/canteen';
import { errMsg } from './useCanteenResource';
import { Notice, Field } from './ui';

const BLANK = { full_name: '', mobile_number: '', email: '', relationship: '', whatsapp_opt_in: false };

export default function StudentGuardians({ businessId, student, onChanged }) {
  const guardians = student.guardians || [];
  const [form, setForm] = useState(BLANK);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function add(e) {
    e.preventDefault();
    if (!form.full_name.trim() || !form.mobile_number.trim()) { setMsg({ ok: false, text: 'The guardian needs a name and a mobile number.' }); return; }
    const used = new Set(guardians.map((g) => Number(g.position)));
    const position = used.has(1) ? 2 : 1;
    setBusy(true); setMsg(null);
    try {
      await addGuardian(businessId, student.id, { full_name: form.full_name.trim(), mobile_number: form.mobile_number.trim(), email: form.email.trim() || null, relationship: form.relationship.trim() || null, position, whatsapp_opt_in: form.whatsapp_opt_in });
      setForm(BLANK); setMsg({ ok: true, text: 'Guardian added.' }); onChanged();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The guardian was not added.') }); }
    finally { setBusy(false); }
  }

  async function remove(g) {
    if (!window.confirm(`Remove ${g.full_name} as a guardian of ${student.full_name}?`)) return;
    setBusy(true); setMsg(null);
    try { await removeGuardian(businessId, student.id, g.id); setMsg({ ok: true, text: 'Guardian removed.' }); onChanged(); }
    catch (err) { setMsg({ ok: false, text: errMsg(err, 'The guardian was not removed.') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="cn-card">
      <h3 style={{ marginTop: 0 }}>Guardians ({guardians.length} of 2)</h3>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      {guardians.length === 0 ? <p className="muted">No guardian yet. Parents see only the children linked to their number.</p> : (
        <div className="cn-table"><table>
          <thead><tr><th>Name</th><th>Mobile</th><th>Relationship</th><th>WhatsApp</th><th /></tr></thead>
          <tbody>{guardians.map((g) => (
            <tr key={g.id}><td>{g.full_name}</td><td>{g.mobile_number}</td><td>{g.relationship || '-'}</td><td>{g.whatsapp_opt_in ? 'Opted in' : 'No'}</td>
              <td><button className="secondary" disabled={busy} onClick={() => remove(g)}>Remove</button></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {guardians.length < 2 ? (
        <form onSubmit={add} style={{ marginTop: 12 }}>
          <div className="cn-row">
            <Field label="Full name"><input value={form.full_name} onChange={set('full_name')} /></Field>
            <Field label="Mobile number"><input value={form.mobile_number} onChange={set('mobile_number')} inputMode="tel" placeholder="07.." /></Field>
            <Field label="Email (optional)"><input type="email" value={form.email} onChange={set('email')} /></Field>
            <Field label="Relationship"><input value={form.relationship} onChange={set('relationship')} placeholder="Mother, Father…" /></Field>
            <label className="cn-field"><span>Guardian agrees to WhatsApp</span><input type="checkbox" checked={form.whatsapp_opt_in} onChange={(e) => setForm({ ...form, whatsapp_opt_in: e.target.checked })} /></label>
          </div>
          <button className="cn-btn" disabled={busy}>Add guardian</button>
        </form>
      ) : <p className="muted">Two guardians is the maximum. Remove one to add another.</p>}
    </div>
  );
}
