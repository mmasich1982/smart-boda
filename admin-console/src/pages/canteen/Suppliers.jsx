// admin-console/src/pages/canteen/Suppliers.jsx
// Suppliers (name, contact, email). Switch off instead of delete.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { listSuppliers, createSupplier, updateSupplier } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Field } from './ui';

const EMPTY = { name: '', contact_name: '', phone: '', email: '' };

export default function Suppliers() {
  const { businessId } = useParams();
  const res = useCanteenResource(() => listSuppliers(businessId), [businessId]);
  const [form, setForm] = useState(EMPTY);
  const [editId, setEditId] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setMsg({ ok: false, text: 'Type the supplier name.' }); return; }
    setBusy(true);
    try {
      const body = { name: form.name.trim(), contact_name: form.contact_name.trim(), phone: form.phone.trim(), email: form.email.trim() };
      if (editId) await updateSupplier(businessId, editId, body); else await createSupplier(businessId, body);
      setMsg({ ok: true, text: editId ? 'Supplier saved.' : 'Supplier added.' });
      setForm(EMPTY); setEditId(null); res.refresh();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'That did not save.') }); }
    finally { setBusy(false); }
  }

  async function toggle(s) {
    setBusy(true);
    try { await updateSupplier(businessId, s.id, { active: s.active === false }); res.refresh(); }
    catch (err) { setMsg({ ok: false, text: errMsg(err, 'That did not save.') }); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <h2>Suppliers</h2>
      <p className="muted">Who the canteen buys from. Supplier buying prices are set on each item. The email is used only when the Owner taps to send a purchase order.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <form className="cn-card" onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>{editId ? 'Edit supplier' : 'Add a supplier'}</h3>
        <div className="cn-row">
          <Field label="Name"><input value={form.name} onChange={set('name')} maxLength={120} /></Field>
          <Field label="Contact person"><input value={form.contact_name} onChange={set('contact_name')} maxLength={120} /></Field>
          <Field label="Phone"><input value={form.phone} onChange={set('phone')} inputMode="tel" maxLength={20} /></Field>
          <Field label="Email"><input type="email" value={form.email} onChange={set('email')} maxLength={120} /></Field>
        </div>
        <button className="cn-btn" disabled={busy}>{editId ? 'Save supplier' : 'Add supplier'}</button>{' '}
        {editId && <button type="button" className="secondary" onClick={() => { setEditId(null); setForm(EMPTY); }}>Cancel</button>}
      </form>
      <Resource res={res} isEmpty={(d) => asList(d).length === 0} empty="No suppliers yet.">
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Name</th><th>Contact</th><th>Phone</th><th>Email</th><th>Status</th><th /></tr></thead>
              <tbody>
                {asList(d).map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td><td>{s.contact_name || '-'}</td><td>{s.phone || '-'}</td><td>{s.email || '-'}</td>
                    <td><span className={`cn-badge ${s.active === false ? 'red' : 'green'}`}>{s.active === false ? 'Off' : 'On'}</span></td>
                    <td>
                      <button className="secondary" onClick={() => { setEditId(s.id); setForm({ name: s.name || '', contact_name: s.contact_name || '', phone: s.phone || '', email: s.email || '' }); }}>Edit</button>{' '}
                      <button className="secondary" disabled={busy} onClick={() => toggle(s)}>{s.active === false ? 'Switch on' : 'Switch off'}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Resource>
    </div>
  );
}
