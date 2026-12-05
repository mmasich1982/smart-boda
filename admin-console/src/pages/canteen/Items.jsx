// admin-console/src/pages/canteen/Items.jsx
// SMART BIZNA RELEASE 5.5: the list thumbnail uses picture_url (the one public picture address).
// Catalogue items: search, filter by category and audience (School / University / Both), create / edit, starter catalogue.
import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { listItems, listCategories, listUnits, listOutlets, listSuppliers, loadStarterCatalogue } from '../../api/canteen';
import { useCanteenResource, asList, errMsg } from './useCanteenResource';
import { Resource, Notice, Loading, ErrorBox, AUDIENCES } from './ui';
import ItemForm from './ItemForm';
import { absUrl } from './ItemImages';

function thumb(it) {
  if (it.picture_url) return absUrl(it.picture_url);          // RELEASE 5.5: the one public picture address
  const u = it.image && (it.image[96] || it.image['96'] || it.image[256] || it.image['256']);
  return u ? absUrl(u) : '';
}

export default function Items() {
  const { businessId } = useParams();
  const items = useCanteenResource(() => listItems(businessId), [businessId]);
  const refs = useCanteenResource(() => Promise.all([listCategories(businessId), listUnits(businessId), listOutlets(businessId), listSuppliers(businessId)]), [businessId]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [aud, setAud] = useState('');
  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function starter() {
    if (!window.confirm('Load the 27-product starter list (no prices, no pictures) into this canteen?')) return;
    setBusy(true);
    try {
      const r = await loadStarterCatalogue(businessId);
      const n = r && (r.created ?? r.count ?? r.items_created);
      setMsg({ ok: true, text: n !== undefined ? `Starter catalogue loaded (${n} added). Now set prices and pictures.` : 'Starter catalogue loaded. Now set prices and pictures.' });
      items.refresh(); refs.refresh();
    } catch (e) { setMsg({ ok: false, text: errMsg(e, 'The starter catalogue could not be loaded.') }); }
    finally { setBusy(false); }
  }

  if (refs.loading && !refs.data) return <Loading />;
  if (refs.error) return <ErrorBox message={refs.error} onRetry={refs.refresh} />;
  const [categories, units, outlets, suppliers] = (refs.data || []).map((d) => asList(d));
  const catName = (id) => (categories.find((c) => String(c.id) === String(id)) || {}).name || '-';

  return (
    <div>
      <h2>Items</h2>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="cn-row">
        <button className="cn-btn" onClick={() => setEditing(null)}>Add an item</button>
        <button className="cn-btn purple" disabled={busy} onClick={starter}>{busy ? 'Loading…' : 'Load starter catalogue'}</button>
      </div>
      {editing !== undefined && (
        <ItemForm key={editing ? editing.id : 'new'} businessId={businessId} item={editing} categories={categories} units={units} outlets={outlets} suppliers={suppliers}
          onSaved={() => items.refresh()} onClose={() => setEditing(undefined)} />
      )}
      <div className="cn-card cn-row">
        <label className="cn-field"><span>Search</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name or code" /></label>
        <label className="cn-field"><span>Category</span><select value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="cn-field"><span>Audience</span><select value={aud} onChange={(e) => setAud(e.target.value)}><option value="">All</option>{AUDIENCES.map((a) => <option key={a} value={a}>{a === 'BOTH' ? 'Both' : a === 'SCHOOL' ? 'School' : 'University'}</option>)}</select></label>
      </div>
      <Resource res={items} isEmpty={(d) => asList(d).length === 0} empty="No items yet. Add one, or load the starter catalogue.">
        {(d) => {
          const needle = q.trim().toLowerCase();
          const rows = asList(d).filter((it) => (!needle || `${it.name || ''} ${it.sku || ''}`.toLowerCase().includes(needle))
            && (!cat || String(it.category_id) === String(cat)) && (!aud || (it.audience || 'BOTH') === aud));
          if (!rows.length) return <div className="cn-empty">No item matches these filters.</div>;
          return (
            <div className="cn-card cn-table">
              <table>
                <thead><tr><th /><th>Name</th><th>Category</th><th>Audience</th><th>Reorder</th><th>Expiry</th><th>Status</th><th /></tr></thead>
                <tbody>
                  {rows.map((it) => (
                    <tr key={it.id}>
                      <td>{thumb(it) ? <img className="cn-thumb" src={thumb(it)} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="muted">-</span>}</td>
                      <td>{it.name}{it.sku ? <div className="muted" style={{ fontSize: 12 }}>{it.sku}</div> : null}</td>
                      <td>{catName(it.category_id)}</td>
                      <td><span className={`cn-badge ${it.audience === 'UNIVERSITY' ? 'green' : ''}`}>{it.audience || 'BOTH'}</span></td>
                      <td>{it.reorder_level ?? '-'} / {it.reorder_qty ?? '-'}</td>
                      <td>{it.expiry_date ? String(it.expiry_date).slice(0, 10) : '-'}</td>
                      <td><span className={`cn-badge ${it.active === false ? 'red' : 'green'}`}>{it.active === false ? 'Off' : 'On'}</span></td>
                      <td><button className="secondary" onClick={() => { setEditing(it); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Resource>
    </div>
  );
}
