// admin-console/src/pages/canteen/StockCount.jsx
// Stock counts: list, start a new one, enter counted quantities and save. Only an OPENING-STOCK count can be posted here;
// an ordinary count is approved (variance posted) by the Owner.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { listStockCounts, getStockCount, createStockCount, saveStockCountLines, postStockCount, listOutlets, getStockLevels, newClientId } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Field, Loading, ErrorBox, fmtDate } from './ui';

const isOpening = (c) => !!(c && (c.is_opening || c.opening || c.kind === 'OPENING' || c.type === 'OPENING'));
const isPosted = (c) => !!(c && (c.posted || c.status === 'POSTED' || c.status === 'posted'));

function CountEditor({ businessId, countId, onBack, onChanged }) {
  const res = useCanteenResource(() => getStockCount(businessId, countId), [businessId, countId]);
  const count = res.data;
  const outletId = count && count.outlet_id;
  const levels = useCanteenResource(() => (outletId ? getStockLevels(businessId, outletId) : Promise.resolve([])), [businessId, outletId]);
  const [counted, setCounted] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  if (res.loading && !count) return <Loading />;
  if (res.error) return <ErrorBox message={res.error} onRetry={res.refresh} />;
  const posted = isPosted(count);
  const saved = {};
  (count.lines || []).forEach((l) => { saved[l.item_id] = l.counted_qty; });
  const stock = asList(levels.data, 'levels');
  const rowsById = {};
  stock.forEach((s) => { rowsById[s.item_id] = { item_id: s.item_id, name: s.name || s.item_name, system_qty: s.qty ?? s.system_qty }; });
  (count.lines || []).forEach((l) => { rowsById[l.item_id] = { ...(rowsById[l.item_id] || {}), item_id: l.item_id, name: l.name || l.item_name || (rowsById[l.item_id] || {}).name, system_qty: l.system_qty ?? (rowsById[l.item_id] || {}).system_qty }; });
  const rows = Object.values(rowsById);
  const val = (r) => (counted[r.item_id] !== undefined ? counted[r.item_id] : (saved[r.item_id] ?? ''));

  async function save() {
    const lines = rows.filter((r) => val(r) !== '').map((r) => ({ item_id: r.item_id, counted_qty: Number(val(r)) }));
    if (lines.some((l) => !(l.counted_qty >= 0))) { setMsg({ ok: false, text: 'A counted quantity is not valid.' }); return false; }
    setBusy(true); setMsg(null);
    try { await saveStockCountLines(businessId, countId, lines); setMsg({ ok: true, text: `${lines.length} counted line${lines.length === 1 ? '' : 's'} saved.` }); setCounted({}); res.refresh(); onChanged(); return true; }
    catch (e) { setMsg({ ok: false, text: errMsg(e, 'The counts did not save.') }); return false; }
    finally { setBusy(false); }
  }

  async function post() {
    if (!window.confirm('Post this opening stock? The counted quantities become the opening stock and cannot be edited afterwards.')) return;
    if (Object.keys(counted).length && !(await save())) return;
    setBusy(true);
    try { await postStockCount(businessId, countId); setMsg({ ok: true, text: 'Opening stock posted.' }); res.refresh(); onChanged(); }
    catch (e) { setMsg({ ok: false, text: errMsg(e, 'The opening stock was not posted.') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="cn-card">
      <button className="secondary" onClick={onBack}>Back to counts</button>
      <h3>Count {count.id} {isOpening(count) ? <span className="cn-badge gold">Opening stock</span> : <span className="cn-badge">Ordinary count</span>} {posted && <span className="cn-badge green">Posted</span>}</h3>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      {!isOpening(count) && <div className="cn-msg info">Owner approves: the variance of an ordinary count is posted by the Owner, not from this console.</div>}
      {levels.error && <ErrorBox message={levels.error} onRetry={levels.refresh} />}
      {rows.length === 0 ? <div className="cn-empty">No items to count at this outlet yet.</div> : (
        <div className="cn-table">
          <table>
            <thead><tr><th>Item</th><th>In system</th><th>Counted</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.item_id}>
                  <td>{r.name || `Item ${r.item_id}`}</td>
                  <td>{r.system_qty ?? '-'}</td>
                  <td><input className="cn-grid-in" type="number" min="0" step="any" aria-label={`Counted ${r.name || r.item_id}`} disabled={posted} value={val(r)} onChange={(e) => setCounted({ ...counted, [r.item_id]: e.target.value })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="cn-row" style={{ marginTop: 12 }}>
        <button className="cn-btn" disabled={busy || posted} onClick={save}>Save counts</button>
        {isOpening(count) && !posted && <button className="cn-btn purple" disabled={busy} onClick={post}>Post opening stock</button>}
      </div>
    </div>
  );
}

export default function StockCount() {
  const { businessId } = useParams();
  const list = useCanteenResource(() => listStockCounts(businessId), [businessId]);
  const outlets = useCanteenResource(() => listOutlets(businessId), [businessId]);
  const [openId, setOpenId] = useState(null);
  const [outletId, setOutletId] = useState('');
  const [opening, setOpening] = useState(false);
  const [clientId, setClientId] = useState(newClientId());
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function create(e) {
    e.preventDefault();
    if (!outletId) { setMsg({ ok: false, text: 'Choose the outlet to count.' }); return; }
    setBusy(true);
    try {
      const r = await createStockCount(businessId, { client_id: clientId, outlet_id: outletId, is_opening: opening });
      setClientId(newClientId()); list.refresh();
      if (r && r.id) setOpenId(r.id);
      setMsg({ ok: true, text: 'Count started.' });
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The count could not be started.') }); }
    finally { setBusy(false); }
  }

  if (openId) return <CountEditor businessId={businessId} countId={openId} onBack={() => { setOpenId(null); list.refresh(); }} onChanged={list.refresh} />;
  const outletList = asList(outlets.data);
  return (
    <div>
      <h2>Stock Count</h2>
      <p className="muted">Count what is on the shelf. Use <b>Opening stock</b> when the canteen starts on Smart Bizna: that count can be posted here. An ordinary count is approved by the Owner.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <form className="cn-card cn-row" onSubmit={create}>
        <Field label="Outlet"><select value={outletId} onChange={(e) => setOutletId(e.target.value)}><option value="">Choose…</option>{outletList.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <label className="cn-field"><span>Opening stock count</span><input type="checkbox" checked={opening} onChange={(e) => setOpening(e.target.checked)} /></label>
        <button className="cn-btn" disabled={busy}>Start a count</button>
      </form>
      <Resource res={list} isEmpty={(d) => asList(d, 'counts').length === 0} empty="No stock counts yet.">
        {(d) => (
          <div className="cn-card cn-table">
            <table>
              <thead><tr><th>Count</th><th>Outlet</th><th>Type</th><th>Started</th><th>Status</th><th /></tr></thead>
              <tbody>
                {asList(d, 'counts').map((c) => (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td>{(outletList.find((o) => String(o.id) === String(c.outlet_id)) || {}).name || c.outlet_name || c.outlet_id}</td>
                    <td>{isOpening(c) ? 'Opening stock' : 'Ordinary'}</td>
                    <td>{fmtDate(c.created_at)}</td>
                    <td><span className={`cn-badge ${isPosted(c) ? 'green' : 'gold'}`}>{isPosted(c) ? 'Posted' : (c.status || 'Open')}</span></td>
                    <td><button className="secondary" onClick={() => setOpenId(c.id)}>Open</button></td>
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
