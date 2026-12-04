// admin-console/src/pages/canteen/ItemImages.jsx
// Item pictures per segment (DEFAULT / SCHOOL / UNIVERSITY). Client-side checks first (is an image, at least 600 px wide);
// the server then checks the white background (IMAGE_NOT_WHITE) and size (IMAGE_TOO_SMALL) and its message is shown as is.
import React, { useRef, useState } from 'react';
import client from '../../api/client';
import { uploadItemImage, removeItemImage } from '../../api/canteen';
import { errMsg, errCode } from './useCanteenResource';
import { Notice } from './ui';

const SEGMENTS = ['DEFAULT', 'SCHOOL', 'UNIVERSITY'];
const MIN_WIDTH = 600;

export function absUrl(u) {
  if (!u) return '';
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return `${(client.defaults.baseURL || '').replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}

function measure(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('That file is not a picture the browser can open.'));
    img.src = dataUrl;
  });
}

function currentImage(item, segment) {
  const seg = item?.images && item.images[segment];
  if (seg) return seg[256] || seg['256'] || seg[96] || (typeof seg === 'string' ? seg : '');
  if (segment === 'DEFAULT' && item?.image) return item.image[256] || item.image['256'] || '';
  return '';
}

export default function ItemImages({ businessId, item, onChanged }) {
  const [segment, setSegment] = useState('DEFAULT');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState({});
  const [fresh, setFresh] = useState({});
  const fileRef = useRef(null);
  const shown = fresh[segment] ?? currentImage(item, segment);

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setMsg(null);
    if (!file.type || !file.type.startsWith('image/')) { setMsg({ ok: false, text: 'That file is not an image. Choose a JPG, PNG or WebP picture.' }); e.target.value = ''; return; }
    setBusy(true);
    try {
      const dataUrl = await readFile(file);
      const { width } = await measure(dataUrl);
      if (width < MIN_WIDTH) { setMsg({ ok: false, text: `The picture is ${width}px wide. It must be at least ${MIN_WIDTH}px wide.` }); return; }
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const r = await uploadItemImage(businessId, item.id, segment, base64);
      setFresh((f) => ({ ...f, [segment]: dataUrl }));
      setBroken((b) => ({ ...b, [segment]: false }));
      const pct = r && r.white_pct !== undefined ? `, white background ${r.white_pct}%` : '';
      setMsg({ ok: true, text: `${segment} picture saved (${r?.width ?? width} x ${r?.height ?? '?'} px${pct}).` });
      if (onChanged) onChanged();
    } catch (err) {
      const code = errCode(err);
      const d = err?.response?.data?.detail;
      const pct = d && typeof d === 'object' && d.white_pct !== undefined ? ` White background: ${d.white_pct}%.` : '';
      const prefix = code === 'IMAGE_NOT_WHITE' || code === 'IMAGE_TOO_SMALL' ? '' : 'Upload failed. ';
      setMsg({ ok: false, text: `${prefix}${errMsg(err, 'The picture was not accepted.')}${pct}` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove() {
    if (!window.confirm(`Remove the ${segment} picture?`)) return;
    setBusy(true); setMsg(null);
    try {
      await removeItemImage(businessId, item.id, segment);
      setFresh((f) => ({ ...f, [segment]: '' }));
      setMsg({ ok: true, text: `${segment} picture removed.` });
      if (onChanged) onChanged();
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The picture could not be removed.') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="cn-card">
      <h3 style={{ marginTop: 0 }}>Pictures</h3>
      <p className="muted">Use a clear photo on a white background, at least {MIN_WIDTH}px wide. An outlet shows the SCHOOL or UNIVERSITY picture for its level, otherwise the DEFAULT one, otherwise the category placeholder.</p>
      <div className="cn-seg" role="tablist" aria-label="Picture segment">
        {SEGMENTS.map((s) => (
          <button key={s} type="button" role="tab" aria-selected={segment === s} className={segment === s ? 'on' : ''} onClick={() => { setSegment(s); setMsg(null); }}>{s}</button>
        ))}
      </div>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="cn-row">
        {shown && !broken[segment]
          ? <img className="cn-thumb" style={{ width: 96, height: 96 }} src={fresh[segment] ? shown : absUrl(shown)} alt={`${segment} picture of ${item.name}`} onError={() => setBroken((b) => ({ ...b, [segment]: true }))} />
          : <span className="muted">No {segment} picture.</span>}
        <label className="cn-field">
          <span>Choose a picture for {segment}</span>
          <input ref={fileRef} type="file" accept="image/*" onChange={onFile} disabled={busy} />
        </label>
        <button type="button" className="cn-btn danger" disabled={busy || !shown} onClick={remove}>Remove picture</button>
      </div>
      {busy && <p className="muted" role="status">Working…</p>}
    </div>
  );
}
