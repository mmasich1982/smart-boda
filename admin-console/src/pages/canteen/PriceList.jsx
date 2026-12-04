// admin-console/src/pages/canteen/PriceList.jsx
// Price list grid: items down, outlets across. Edit cells inline, then Save (only changed items are sent).
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { listItems, listOutlets, saveItemPrices } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice } from './ui';

const priceOf = (it) => {
  const m = {};
  (it.prices || it.outlet_prices || []).forEach((p) => { m[p.outlet_id] = p.selling_price; });
  return m;
};

function Grid({ items, outlets, onSaved, businessId }) {
  const [edits, setEdits] = useState({});
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { setEdits({}); }, [items]);

  const key = (iid, oid) => `${iid}:${oid}`;
  const dirtyItems = items.filter((it) => outlets.some((o) => edits[key(it.id, o.id)] !== undefined));

  async function save() {
    for (const it of dirtyItems) {
      for (const o of outlets) {
        const v = edits[key(it.id, o.id)];
        if (v !== undefined && v !== '' && !(Number(v) >= 0)) { setMsg({ ok: false, text: `${it.name} at ${o.name}: not a valid price.` }); return; }
      }
    }
    setBusy(true); setMsg(null);
    const failed = [];
    for (const it of dirtyItems) {
      const current = priceOf(it);
      const prices = outlets.map((o) => {
        const e = edits[key(it.id, o.id)];
        const v = e !== undefined ? e : current[o.id];
        return v === undefined || v === null || v === '' ? null : { outlet_id: o.id, selling_price: Number(v) };
      }).filter(Boolean);
      try { await saveItemPrices(businessId, it.id, { prices }); }
      catch (err) { failed.push(`${it.name}: ${errMsg(err, 'not saved')}`); }
    }
    setBusy(false);
    if (failed.length) setMsg({ ok: false, text: `${dirtyItems.length - failed.length} saved, ${failed.length} failed. ${failed.join(' | ')}` });
    else setMsg({ ok: true, text: `${dirtyItems.length} item price${dirtyItems.length === 1 ? '' : 's'} saved.` });
    onSaved();
  }

  const needle = q.trim().toLowerCase();
  const rows = items.filter((it) => !needle || (it.name || '').toLowerCase().includes(needle));
  return (
    <div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="cn-row">
        <label className="cn-field"><span>Search items</span><input value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <button className="cn-btn" disabled={busy || dirtyItems.length === 0} onClick={save}>{busy ? 'Saving…' : `Save ${dirtyItems.length || ''} changed`}</button>
        <button className="secondary" disabled={busy || dirtyItems.length === 0} onClick={() => setEdits({})}>Discard changes</button>
      </div>
      <div className="cn-card cn-table">
        <table>
          <thead><tr><th>Item</th>{outlets.map((o) => <th key={o.id}>{o.name}<div><span className="cn-badge">{o.level}</span></div></th>)}</tr></thead>
          <tbody>
            {rows.map((it) => {
              const cur = priceOf(it);
              return (
                <tr key={it.id}>
                  <td>{it.name} {it.active === false && <span className="cn-badge red">Off</span>}</td>
                  {outlets.map((o) => {
                    const k = key(it.id, o.id);
                    const dirty = edits[k] !== undefined;
                    return (
                      <td key={o.id}>
                        <input className={`cn-grid-in${dirty ? ' dirty' : ''}`} type="number" min="0" step="0.01" inputMode="decimal" aria-label={`${it.name} price at ${o.name}`}
                          value={dirty ? edits[k] : (cur[o.id] ?? '')} placeholder="-" onChange={(e) => setEdits({ ...edits, [k]: e.target.value })} />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="muted">No item matches that search.</p>}
      </div>
    </div>
  );
}

export default function PriceList() {
  const { businessId } = useParams();
  const res = useCanteenResource(() => Promise.all([listItems(businessId), listOutlets(businessId)]), [businessId]);
  return (
    <div>
      <h2>Price List</h2>
      <p className="muted">Selling prices per item and outlet (KSh). The till always uses these prices. Leave a cell empty for no price (the item cannot be sold there until a price is set).</p>
      <Resource res={res} isEmpty={(d) => asList(d[0]).length === 0 || asList(d[1]).length === 0} empty="Add outlets (Outlets & Settings) and items (Items) first; the grid needs both.">
        {(d) => <Grid items={asList(d[0])} outlets={asList(d[1])} businessId={businessId} onSaved={res.refresh} />}
      </Resource>
    </div>
  );
}
