// admin-console/src/pages/canteen/ItemForm.jsx
// Create / edit one item: details, audience, reorder level and quantity, ONE expiry date, pinned outlets,
// price list per outlet, supplier buying prices, and (once the item exists) pictures.
import React, { useEffect, useState } from 'react';
import { createItem, updateItem, getItem, saveItemPrices } from '../../api/canteen';
import { errMsg, } from './useCanteenResource';
import { Notice, Field, AUDIENCES, numOrNull } from './ui';
import ItemPrices from './ItemPrices';
import ItemImages from './ItemImages';

const BLANK = { name: '', sku: '', category_id: '', unit_id: '', family: '', audience: 'BOTH', active: true, reorder_level: '', reorder_qty: '', expiry_date: '' };

function priceMap(item) {
  const m = {};
  (item?.prices || item?.outlet_prices || []).forEach((p) => { m[p.outlet_id] = p.selling_price ?? ''; });
  return m;
}

function supplierRows(item) {
  return (item?.supplier_prices || []).map((r) => ({ supplier_id: r.supplier_id, buy_price: r.buy_price ?? '', preferred: !!r.preferred }));
}

export default function ItemForm({ businessId, item: initial, categories, units, outlets, suppliers, onSaved, onClose }) {
  const [item, setItem] = useState(initial);
  const [form, setForm] = useState(BLANK);
  const [pinned, setPinned] = useState([]);
  const [prices, setPrices] = useState({});
  const [supp, setSupp] = useState([]);
  const [loading, setLoading] = useState(!!initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  function load(it) {
    setForm({
      name: it.name || '', sku: it.sku || '', category_id: it.category_id ?? '', unit_id: it.unit_id ?? '', family: it.family || '',
      audience: it.audience || 'BOTH', active: it.active !== false, reorder_level: it.reorder_level ?? '', reorder_qty: it.reorder_qty ?? '',
      expiry_date: it.expiry_date ? String(it.expiry_date).slice(0, 10) : '',
    });
    setPinned((it.pinned_outlet_ids || []).map(String));
    setPrices(priceMap(it));
    setSupp(supplierRows(it));
  }

  useEffect(() => {
    let cancelled = false;
    if (!initial) { load({}); setLoading(false); return undefined; }
    load(initial);
    getItem(businessId, initial.id)
      .then((full) => { if (!cancelled && full && typeof full === 'object') { setItem(full); load(full); } })
      .catch(() => { /* the list row is enough to edit with */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [initial?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const togglePinned = (id) => setPinned((p) => (p.includes(String(id)) ? p.filter((x) => x !== String(id)) : [...p, String(id)]));

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim()) { setMsg({ ok: false, text: 'Type the item name.' }); return; }
    if (!form.category_id) { setMsg({ ok: false, text: 'Choose a category.' }); return; }
    if (!form.unit_id) { setMsg({ ok: false, text: 'Choose a unit.' }); return; }
    const badPrice = Object.values(prices).some((v) => v !== '' && (!(Number(v) >= 0)));
    const badBuy = supp.some((r) => r.buy_price === '' || !(Number(r.buy_price) >= 0));
    if (badPrice) { setMsg({ ok: false, text: 'A selling price is not a valid amount.' }); return; }
    if (badBuy) { setMsg({ ok: false, text: 'Every supplier needs a valid buying price (or remove the supplier).' }); return; }
    const body = {
      name: form.name.trim(), sku: form.sku.trim() || null, category_id: form.category_id, unit_id: form.unit_id, family: form.family.trim() || null,
      audience: form.audience, active: form.active, reorder_level: numOrNull(form.reorder_level), reorder_qty: numOrNull(form.reorder_qty),
      expiry_date: form.expiry_date || null, pinned_outlet_ids: pinned,
    };
    setBusy(true); setMsg(null);
    try {
      const saved = item?.id ? await updateItem(businessId, item.id, body) : await createItem(businessId, body);
      const id = (saved && saved.id) || item?.id;
      if (!id) throw new Error('The server did not return the item id.');
      await saveItemPrices(businessId, id, {
        prices: outlets.filter((o) => prices[o.id] !== undefined && prices[o.id] !== '').map((o) => ({ outlet_id: o.id, selling_price: Number(prices[o.id]) })),
        supplier_prices: supp.map((r) => ({ supplier_id: r.supplier_id, buy_price: Number(r.buy_price), preferred: !!r.preferred })),
      });
      const wasNew = !item?.id;
      setItem({ ...(item || {}), ...(saved || {}), id });
      setMsg({ ok: true, text: wasNew ? 'Item created. You can now add its pictures below.' : 'Item saved.' });
      onSaved();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The item did not save.') }); }
    finally { setBusy(false); }
  }

  if (loading) return <p className="muted" role="status">Loading item…</p>;

  return (
    <div>
      <form className="cn-card" onSubmit={submit}>
        <h3 style={{ marginTop: 0 }}>{item?.id ? `Edit ${item.name}` : 'New item'}</h3>
        <Notice msg={msg} onClose={() => setMsg(null)} />
        <div className="cn-row">
          <Field label="Name"><input value={form.name} onChange={set('name')} maxLength={120} /></Field>
          <Field label="SKU / code (optional)"><input value={form.sku} onChange={set('sku')} maxLength={40} /></Field>
          <Field label="Family (optional)" hint="Groups look-alike items, for example sizes of one drink."><input value={form.family} onChange={set('family')} maxLength={60} /></Field>
        </div>
        <div className="cn-row">
          <Field label="Category"><select value={form.category_id} onChange={set('category_id')}><option value="">Choose…</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Unit"><select value={form.unit_id} onChange={set('unit_id')}><option value="">Choose…</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
          <Field label="Audience" hint="School outlets show School and Both; University outlets show University and Both."><select value={form.audience} onChange={set('audience')}>{AUDIENCES.map((a) => <option key={a} value={a}>{a === 'BOTH' ? 'Both' : a === 'SCHOOL' ? 'School' : 'University'}</option>)}</select></Field>
          <Field label="Status"><select value={form.active ? 'on' : 'off'} onChange={(e) => setForm({ ...form, active: e.target.value === 'on' })}><option value="on">On</option><option value="off">Off</option></select></Field>
        </div>
        <div className="cn-row">
          <Field label="Reorder level" hint="Low-stock warning at or below this quantity."><input type="number" min="0" step="any" value={form.reorder_level} onChange={set('reorder_level')} /></Field>
          <Field label="Reorder quantity" hint="How much to order when low."><input type="number" min="0" step="any" value={form.reorder_qty} onChange={set('reorder_qty')} /></Field>
          <Field label="Expiry date (one date)" hint="One expiry date per item."><input type="date" value={form.expiry_date} onChange={set('expiry_date')} /></Field>
        </div>
        <fieldset style={{ border: '1px solid var(--line)', borderRadius: 8, marginBottom: 12 }}>
          <legend>Pinned at outlets (shown first on the sales grid)</legend>
          {outlets.length === 0 ? <span className="muted">No outlets yet.</span> : outlets.map((o) => (
            <label key={o.id} style={{ marginRight: 16, display: 'inline-block' }}>
              <input type="checkbox" checked={pinned.includes(String(o.id))} onChange={() => togglePinned(o.id)} /> {o.name}
            </label>
          ))}
        </fieldset>
        <ItemPrices outlets={outlets} suppliers={suppliers} prices={prices} onPrices={setPrices} supplierPrices={supp} onSupplierPrices={setSupp} />
        <button className="cn-btn" disabled={busy}>{busy ? 'Saving…' : 'Save item'}</button>{' '}
        <button type="button" className="secondary" onClick={onClose}>Close</button>
      </form>
      {item?.id
        ? <ItemImages businessId={businessId} item={item} onChanged={onSaved} />
        : <p className="muted">Pictures can be added after the item is saved for the first time.</p>}
    </div>
  );
}
