// admin-console/src/pages/canteen/OutletsSettings.jsx
// Outlets (add, rename, level, switch off/on) and Canteen Settings (GET/PUT).
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getSettings, saveSettings, listOutlets, createOutlet, updateOutlet } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Field, LEVELS } from './ui';

// Known settings (docs/CANTEEN_API.md section 1). Any loyalty_* key the server returns is shown too.
const KNOWN = [
  ['low_balance_alert', 'Low balance alert (KSh)', 'number', 'A parent is told when the wallet falls below this.'],
  ['topup_approval_limit', 'Top-up approval limit (KSh)', 'number', 'Top-ups above this wait for the Owner to approve.'],
  ['student_app_default', 'Student app on by default', 'boolean', 'Whether a new student gets the Student app switched on.'],
  ['pickup_window_end', 'Pre-order pickup window ends', 'time', 'For example 10:30. Pre-orders not collected by then are released.'],
  ['default_level', 'Default level', 'level', 'Level used for a new student or outlet when none is chosen.'],
];

function kindOf(v) {
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return 'number';
  return 'text';
}

function Settings({ businessId }) {
  const res = useCanteenResource(() => getSettings(businessId), [businessId]);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (res.data && typeof res.data === 'object') setForm({ ...res.data }); }, [res.data]);

  const fields = [...KNOWN];
  if (res.data && typeof res.data === 'object') {
    Object.keys(res.data).filter((k) => k.startsWith('loyalty_')).forEach((k) => fields.push([k, k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), kindOf(res.data[k]), '']));
  }

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function save(e) {
    e.preventDefault();
    const body = {};
    for (const [k, , kind] of fields) {
      const v = form[k];
      if (v === undefined) continue;
      if (kind === 'number') {
        if (v === '' || v === null) { body[k] = null; continue; }
        if (!Number.isFinite(Number(v)) || Number(v) < 0) { setMsg({ ok: false, text: `Check the number in "${k.replace(/_/g, ' ')}".` }); return; }
        body[k] = Number(v);
      } else body[k] = v;
    }
    setBusy(true); setMsg(null);
    try { await saveSettings(businessId, body); setMsg({ ok: true, text: 'Settings saved.' }); res.refresh(); }
    catch (err) { setMsg({ ok: false, text: errMsg(err, 'The settings did not save.') }); }
    finally { setBusy(false); }
  }

  return (
    <Resource res={res}>
      {() => !form ? null : (
        <form className="cn-card" onSubmit={save}>
          <h3>Canteen Settings</h3>
          <Notice msg={msg} onClose={() => setMsg(null)} />
          <div className="cn-row">
            {fields.map(([k, label, kind, hint]) => (
              <Field key={k} label={label} hint={hint}>
                {kind === 'boolean' && <input type="checkbox" checked={!!form[k]} onChange={(e) => set(k, e.target.checked)} />}
                {kind === 'number' && <input type="number" min="0" step="any" value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}
                {kind === 'time' && <input type="time" value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}
                {kind === 'level' && (
                  <select value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)}>
                    <option value="">Not set</option>
                    {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                )}
                {kind === 'text' && <input value={form[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}
              </Field>
            ))}
          </div>
          <button className="cn-btn" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
        </form>
      )}
    </Resource>
  );
}

function Outlets({ businessId }) {
  const res = useCanteenResource(() => listOutlets(businessId), [businessId]);
  const [name, setName] = useState('');
  const [level, setLevel] = useState('SCHOOL');
  const [editId, setEditId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editLevel, setEditLevel] = useState('SCHOOL');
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
    if (!name.trim()) { setMsg({ ok: false, text: 'Type the outlet name.' }); return; }
    if (await run(() => createOutlet(businessId, { name: name.trim(), level }), 'Outlet added.')) setName('');
  }

  async function saveEdit(o) {
    if (!editName.trim()) { setMsg({ ok: false, text: 'The outlet name cannot be empty.' }); return; }
    if (await run(() => updateOutlet(businessId, o.id, { name: editName.trim(), level: editLevel }), 'Outlet saved.')) setEditId(null);
  }

  return (
    <div>
      <h3>Outlets</h3>
      <p className="muted">An outlet is a selling point, for example the Primary tuck shop. Its level (School or University) decides which items, prices and pictures it uses.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <form className="cn-card cn-row" onSubmit={add}>
        <Field label="New outlet name"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Level"><select value={level} onChange={(e) => setLevel(e.target.value)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>
        <button className="cn-btn" disabled={busy}>Add outlet</button>
      </form>
      <Resource res={res} isEmpty={(d) => asList(d, 'outlets').length === 0} empty="No outlets yet. Add the first one above.">
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Name</th><th>Level</th><th>Status</th><th /></tr></thead>
              <tbody>
                {asList(d, 'outlets').map((o) => (
                  <tr key={o.id}>
                    {editId === o.id ? (
                      <>
                        <td><input aria-label="Outlet name" value={editName} onChange={(e) => setEditName(e.target.value)} /></td>
                        <td><select aria-label="Outlet level" value={editLevel} onChange={(e) => setEditLevel(e.target.value)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></td>
                        <td />
                        <td><button className="cn-btn" disabled={busy} onClick={() => saveEdit(o)}>Save</button> <button className="secondary" onClick={() => setEditId(null)}>Cancel</button></td>
                      </>
                    ) : (
                      <>
                        <td>{o.name}</td>
                        <td><span className={`cn-badge ${o.level === 'UNIVERSITY' ? 'green' : ''}`}>{o.level}</span></td>
                        <td><span className={`cn-badge ${o.active === false ? 'red' : 'green'}`}>{o.active === false ? 'Off' : 'On'}</span></td>
                        <td>
                          <button className="secondary" onClick={() => { setEditId(o.id); setEditName(o.name || ''); setEditLevel(o.level || 'SCHOOL'); }}>Edit</button>{' '}
                          <button className="secondary" disabled={busy} onClick={() => run(() => updateOutlet(businessId, o.id, { active: o.active === false }), o.active === false ? 'Outlet switched on.' : 'Outlet switched off.')}>
                            {o.active === false ? 'Switch on' : 'Switch off'}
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

export default function OutletsSettings() {
  const { businessId } = useParams();
  return (
    <div>
      <h2>Outlets &amp; Canteen Settings</h2>
      <Settings businessId={businessId} />
      <Outlets businessId={businessId} />
    </div>
  );
}
