// admin-console/src/pages/canteen/SimpleCatalogue.jsx
// Shared list + add + rename + switch off/on page used by Units and Categories (nothing is deleted: active:false instead).
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Field } from './ui';

export default function SimpleCatalogue({ title, noun, intro, fetchAll, create, update, extraField }) {
  const { businessId } = useParams();
  const res = useCanteenResource(() => fetchAll(businessId), [businessId]);
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [editId, setEditId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editExtra, setEditExtra] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function run(fn, okText) {
    setBusy(true);
    try { await fn(); setMsg({ ok: true, text: okText }); res.refresh(); return true; }
    catch (e) { setMsg({ ok: false, text: errMsg(e, 'That did not save.') }); return false; }
    finally { setBusy(false); }
  }

  async function add(e) {
    e.preventDefault();
    if (!name.trim()) { setMsg({ ok: false, text: `Type the ${noun} name.` }); return; }
    const body = { name: name.trim() };
    if (extraField) body[extraField.key] = extra.trim();
    if (await run(() => create(businessId, body), `${noun} added.`)) { setName(''); setExtra(''); }
  }

  async function saveEdit(row) {
    const body = { name: editName.trim() };
    if (extraField) body[extraField.key] = editExtra.trim();
    if (!body.name) { setMsg({ ok: false, text: 'The name cannot be empty.' }); return; }
    if (await run(() => update(businessId, row.id, body), `${noun} saved.`)) setEditId(null);
  }

  return (
    <div>
      <h2>{title}</h2>
      <p className="muted">{intro}</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <form className="cn-card cn-row" onSubmit={add}>
        <Field label={`New ${noun} name`}><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Field>
        {extraField && <Field label={extraField.label}><input value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={20} /></Field>}
        <button className="cn-btn" disabled={busy}>Add {noun}</button>
      </form>
      <Resource res={res} isEmpty={(d) => asList(d).length === 0} empty={`No ${noun}s yet. Add the first one above.`}>
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Name</th>{extraField && <th>{extraField.label}</th>}<th>Status</th><th /></tr></thead>
              <tbody>
                {asList(d).map((r) => (
                  <tr key={r.id}>
                    {editId === r.id ? (
                      <>
                        <td><input aria-label="Name" value={editName} onChange={(e) => setEditName(e.target.value)} /></td>
                        {extraField && <td><input aria-label={extraField.label} value={editExtra} onChange={(e) => setEditExtra(e.target.value)} /></td>}
                        <td />
                        <td><button className="cn-btn" disabled={busy} onClick={() => saveEdit(r)}>Save</button> <button className="secondary" onClick={() => setEditId(null)}>Cancel</button></td>
                      </>
                    ) : (
                      <>
                        <td>{r.name}</td>
                        {extraField && <td>{r[extraField.key] || '-'}</td>}
                        <td><span className={`cn-badge ${r.active === false ? 'red' : 'green'}`}>{r.active === false ? 'Off' : 'On'}</span></td>
                        <td>
                          <button className="secondary" onClick={() => { setEditId(r.id); setEditName(r.name || ''); setEditExtra(extraField ? (r[extraField.key] || '') : ''); }}>Edit</button>{' '}
                          <button className="secondary" disabled={busy} onClick={() => run(() => update(businessId, r.id, { active: r.active === false }), r.active === false ? `${noun} switched on.` : `${noun} switched off.`)}>
                            {r.active === false ? 'Switch on' : 'Switch off'}
                          </button>
                        </td>
                      </>
                    )}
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
