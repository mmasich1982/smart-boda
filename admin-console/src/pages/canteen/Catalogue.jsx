// admin-console/src/pages/canteen/Catalogue.jsx
// SMART BIZNA RELEASE 5.5: Catalogue and Pictures. The shared products (the 27 school starter products and any you add), ONE picture each, coverage ("4 of 27 have a picture"), a search, a
// "without a picture" filter, add a product, bulk zip (pictures named like the products), and the 5.0 picture conversion. A picture saved here shows on the sales screen of every school that sells the product.
import React, { useState } from 'react';
import { listCatalogue, createCatalogueItem, uploadCataloguePicture, removeCataloguePicture, bulkCataloguePictures, seedCatalogueStarter, convertLegacyPictures } from '../../api/canteen';
import { useCanteenResource, errMsg } from './useCanteenResource';
import { Resource, Notice, Field } from './ui';
import { PicturePanel, readFile, absUrl } from './ItemImages';
import './canteen.css';

export default function Catalogue() {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const res = useCanteenResource(() => listCatalogue({ q: q || undefined, has_picture: only === '' ? undefined : only === 'yes', page, page_size: 25 }), [q, only, page]);

  async function add(e) {
    e.preventDefault();
    try { await createCatalogueItem({ name: name.trim(), category: category.trim() || null }); setName(''); setMsg({ ok: true, text: 'Product added. Open it to add its picture.' }); res.refresh(); }
    catch (err) { setMsg({ ok: false, text: errMsg(err, 'The product was not added.') }); }
  }
  async function zip(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const data = await readFile(f);
      const r = await bulkCataloguePictures(data.slice(data.indexOf(',') + 1));
      const bad = (r.results || []).filter((x) => !x.ok).slice(0, 5).map((x) => `${x.file}: ${x.message}`).join(' · ');
      setMsg({ ok: r.refused === 0, text: `${r.saved} picture${r.saved === 1 ? '' : 's'} saved, ${r.refused} not accepted.${bad ? ` ${bad}` : ''}` });
      res.refresh();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The zip was not accepted.') }); }
    e.target.value = '';
  }
  async function starter() {
    try { const r = await seedCatalogueStarter(); setMsg({ ok: true, text: `${r.created} starter product${r.created === 1 ? '' : 's'} added; ${r.linked} school items linked.` }); res.refresh(); } catch (err) { setMsg({ ok: false, text: errMsg(err, 'Could not add the starter products.') }); }
  }
  async function convert() {
    try { const r = await convertLegacyPictures(200); setMsg({ ok: true, text: `${r.converted} older picture${r.converted === 1 ? '' : 's'} converted${r.remaining ? `; ${r.remaining} more: press again.` : '.'}` }); res.refresh(); } catch (err) { setMsg({ ok: false, text: errMsg(err, 'Conversion failed.') }); }
  }

  return (
    <div className="page cn">
      <h1>Catalogue and Pictures</h1>
      <p className="muted">One picture per product, shared by every school that sells it. The phone shows it on the sales screen with the price and the stock left.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <Resource res={res} isEmpty={() => false}>
        {(d) => (
          <>
            <div className="cn-card">
              <b>{d.coverage.with_picture} of {d.coverage.total} products have a picture</b>
              <div className="cn-row" style={{ marginTop: 10 }}>
                <input className="cn-in" placeholder="Search products…" aria-label="Search products" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
                <select aria-label="Picture filter" value={only} onChange={(e) => { setOnly(e.target.value); setPage(1); }}>
                  <option value="">All products</option><option value="no">Without a picture</option><option value="yes">With a picture</option>
                </select>
                <button type="button" className="secondary" onClick={starter}>Add the 27 starter products</button>
                <button type="button" className="secondary" onClick={convert}>Convert older pictures</button>
                <label className="cn-field"><span>Bulk zip (pictures named like the products)</span><input type="file" accept=".zip,application/zip" onChange={zip} /></label>
              </div>
              <form className="cn-row" onSubmit={add}>
                <Field label="New product"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Field>
                <Field label="Category (optional)"><input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} /></Field>
                <button className="cn-btn" disabled={name.trim().length < 2}>Add product</button>
              </form>
            </div>
            <table className="cn-table">
              <thead><tr><th>Picture</th><th>Product</th><th>Category</th><th>Used by</th><th /></tr></thead>
              <tbody>
                {d.items.map((i) => (
                  <React.Fragment key={i.id}>
                    <tr>
                      <td>{i.picture_url ? <img className="cn-thumb" src={absUrl(i.picture_url)} alt="" style={{ objectFit: 'contain', background: '#fff' }} /> : <span className="muted">-</span>}</td>
                      <td>{i.name}</td><td>{i.category || '-'}</td><td>{i.used_by || 0}</td>
                      <td><button type="button" className="secondary" onClick={() => setOpen(open === i.id ? null : i.id)}>{open === i.id ? 'Close' : (i.has_picture ? 'Change picture' : 'Add picture')}</button></td>
                    </tr>
                    {open === i.id && (
                      <tr><td colSpan={5}>
                        <PicturePanel name={i.name} current={i.picture_url} onUpload={(b64) => uploadCataloguePicture(i.id, b64)} onRemove={() => removeCataloguePicture(i.id)} onChanged={() => res.refresh()} />
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            {d.items.length === 0 && <p className="muted">No products match.</p>}
            <div className="cn-row">
              <button type="button" className="secondary" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>Previous</button>
              <span>Page {d.page} of {d.pages}</span>
              <button type="button" className="secondary" disabled={d.page >= d.pages} onClick={() => setPage(d.page + 1)}>Next</button>
            </div>
          </>
        )}
      </Resource>
    </div>
  );
}
