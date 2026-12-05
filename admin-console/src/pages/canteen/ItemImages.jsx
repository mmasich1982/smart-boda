// admin-console/src/pages/canteen/ItemImages.jsx
// SMART BIZNA RELEASE 5.5: ONE picture per product (the DEFAULT / SCHOOL / UNIVERSITY choice is gone; the same product has the same picture in every school).
// Client-side checks first (is an image, at least 600 px wide); the server then checks the white background (IMAGE_NOT_WHITE) and size (IMAGE_TOO_SMALL) and its message is shown as is.
// The picture is shown AT ONCE after "Picture saved. 600×676": from the file just chosen, and then from the picture's own public address (/catalogue/pictures/<fingerprint>.webp) that the server
// returns, which is also what the item shows when it is opened again and what the phone's sales screen shows. (5.0 looked for an address the server never sent, so a saved picture vanished on reopening.)
import React, { useEffect, useRef, useState } from 'react';
import client from '../../api/client';
import { uploadItemImage, removeItemImage } from '../../api/canteen';
import { errMsg, errCode } from './useCanteenResource';
import { Notice } from './ui';

export const MIN_WIDTH = 600;

export function absUrl(u) {
  if (!u) return '';
  if (/^(https?:|data:|blob:)/.test(u)) return u;
  return `${(client.defaults.baseURL || '').replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`;
}

export function readFile(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('The file could not be read.'));
    r.readAsDataURL(file);
  });
}

export function measure(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('That file is not a picture the browser can open.'));
    img.src = dataUrl;
  });
}

/** The line shown after a save: "Picture saved. 600×676". */
export const savedLine = (r, width, height) => `Picture saved. ${r?.width ?? width}×${r?.height ?? height}`;

/** The picture panel for one thing that has ONE picture. `current` is its public address (picture_url) or ''. `onUpload(base64)` and `onRemove()` call the server; onUpload returns the server's answer. */
export function PicturePanel({ name, current, onUpload, onRemove, onChanged, title = 'Pictures' }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [broken, setBroken] = useState(false);
  const [shown, setShown] = useState(current ? absUrl(current) : '');
  const fileRef = useRef(null);
  useEffect(() => { if (current) { setShown(absUrl(current)); setBroken(false); } else if (!busy) setShown(''); }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setMsg(null);
    if (!file.type || !file.type.startsWith('image/')) { setMsg({ ok: false, text: 'That file is not an image. Choose a JPG, PNG or WebP picture.' }); e.target.value = ''; return; }
    setBusy(true);
    try {
      const dataUrl = await readFile(file);
      const { width, height } = await measure(dataUrl);
      if (width < MIN_WIDTH) { setMsg({ ok: false, text: `The picture is ${width}px wide. It must be at least ${MIN_WIDTH}px wide.` }); return; }
      const r = await onUpload(dataUrl.slice(dataUrl.indexOf(',') + 1));
      setShown(dataUrl);                                  // visible this instant, from the chosen file ...
      setBroken(false);
      if (r && r.picture_url) {                           // ... and from the server's own address as soon as it is ready (the address changes with the picture, so there is no stale copy)
        const img = new Image();
        img.onload = () => setShown(absUrl(r.picture_url));
        img.src = absUrl(r.picture_url);
      }
      const pct = r && r.white_pct !== undefined && r.white_pct !== null ? ` White background ${r.white_pct}%.` : '';
      setMsg({ ok: true, text: `${savedLine(r, width, height)}${pct}` });
      if (onChanged) onChanged(r);
    } catch (err) {
      const code = errCode(err);
      const d = err?.response?.data?.detail;
      const pct = d && typeof d === 'object' && d.white_pct !== undefined ? ` White background: ${d.white_pct}%.` : '';
      const prefix = ['IMAGE_NOT_WHITE', 'IMAGE_TOO_SMALL', 'PICTURE_MANAGED_BY_ADMIN'].includes(code) ? '' : 'Upload failed. ';
      setMsg({ ok: false, text: `${prefix}${errMsg(err, 'The picture was not accepted.')}${pct}` });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function remove() {
    if (!window.confirm(`Remove the picture of ${name}?`)) return;
    setBusy(true); setMsg(null);
    try {
      await onRemove();
      setShown('');
      setMsg({ ok: true, text: 'Picture removed.' });
      if (onChanged) onChanged(null);
    } catch (err) { setMsg({ ok: false, text: errMsg(err, 'The picture could not be removed.') }); }
    finally { setBusy(false); }
  }

  return (
    <div className="cn-card">
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      <p className="muted">Use a clear photo on a white background, at least {MIN_WIDTH}px wide. One picture is used everywhere this product is sold: on the sales screen of every phone, with its price and the stock left.</p>
      <Notice msg={msg} onClose={() => setMsg(null)} />
      <div className="cn-row">
        {shown && !broken
          ? <img className="cn-thumb" style={{ width: 160, height: 160, objectFit: 'contain', background: '#fff', border: '1px solid var(--line)' }} src={shown} alt={`Picture of ${name}`} onError={() => setBroken(true)} />
          : <span className="muted">No picture yet.</span>}
        <label className="cn-field">
          <span>Choose a picture</span>
          <input ref={fileRef} type="file" accept="image/*" onChange={onFile} disabled={busy} />
        </label>
        <button type="button" className="cn-btn danger" disabled={busy || !shown} onClick={remove}>Remove picture</button>
      </div>
      {busy && <p className="muted" role="status">Working…</p>}
    </div>
  );
}

/** The picture of one school item (what ItemForm shows). */
export default function ItemImages({ businessId, item, onChanged }) {
  return (
    <PicturePanel name={item.name} current={item.picture_url}
      onUpload={(b64) => uploadItemImage(businessId, item.id, 'DEFAULT', b64)}
      onRemove={() => removeItemImage(businessId, item.id, 'DEFAULT')}
      onChanged={onChanged} />
  );
}
