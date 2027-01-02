// rider-app/src/screens/canteen/CanteenItemFormScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: a NEW item is made with or without internet (kept on the phone, then sent). An item already added is read-only until Edit is pressed.
// SMART BIZNA RELEASE 5.5: ONE picture per product (no DEFAULT / SCHOOL / UNIVERSITY choice). The picture shows at once after "Picture saved. 600x676" (the new picture address comes back with the answer and is shown
//   from the same moment); a product whose picture is kept by Smart Bizna says so instead of failing. The server accepts the old `segment` field and ignores it.
// SMART BIZNA RELEASE 5.0 (Owner only): add or edit an ITEM (name, SKU, category, unit, audience, reorder level and quantity, expiry date, active) and its PICTURES.
// Pictures follow the contract: POST /canteen/items/{id}/image {segment: DEFAULT|SCHOOL|UNIVERSITY, data_base64} answers {ok,width,height,white_pct} or 422 IMAGE_NOT_WHITE /
// IMAGE_TOO_SMALL; DELETE /canteen/items/{id}/image?segment= removes one. Choosing a file works in the web app; elsewhere the screen says so.
import React, { useState } from 'react';
import { View, Image, Text } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Row, Section, Hint } from '../business/BizUI';
import SupplierPicker from '../business/stock/SupplierPicker';
import canteenNewItemsFor from '../../offline/canteenNewItemsFor';
import { newItemId } from '../../offline/canteenNewItems';
import store from '../../offline/businessRepository';
import { useCanteenStock } from '../../hooks/useCanteenStock';
import { stockLabel } from '../../offline/stockEngine';
import { eatDateString } from '../../offline/businessReportUtils';
import { mayEditItem, seesCosts } from '../../utils/saleModes';
import { kes } from '../../utils/businessFormat';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { OfflineNote, ChoiceChips } from '../../components/canteen/CanteenUI';
import CanteenImage from '../../components/canteen/CanteenImage';
import { takePhoto, canTakePhoto } from '../../utils/itemPhoto';
import canteenPicturesFor from '../../offline/canteenPicturesFor';
import { parseQty } from '../../utils/canteenRules';
import { toCanteenError } from '../../offline/canteenClient';

const MEASURES = ['kg', 'kgs', 'kilogram', 'g', 'gram', 'grams', 'l', 'ltr', 'litre', 'litres', 'liter', 'ml'];
const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? n : null; };

export default function CanteenItemFormScreen({ navigation, route }) {
  const { t } = useCT();
  const c = useCanteen();
  const given = route && route.params && route.params.item;
  const [id, setId] = useState(given ? given.id : null);
  const [f, setF] = useState({ name: '', sku: '', category_id: null, unit_id: null, audience: 'BOTH', reorder_level: '', reorder_qty: '', expiry_date: '', active: true, ...(given || {}),
    reorder_level: given && given.reorder_level != null ? String(given.reorder_level) : '', reorder_qty: given && given.reorder_qty != null ? String(given.reorder_qty) : '', expiry_date: (given && given.expiry_date) || '' });
  const [image] = useState(given ? given.image : null);
  const [pic, setPic] = useState({ url: given ? (given.picture_url || null) : null });
  const [held, setHeld] = useState(null);                 // a picture taken for an item that is not saved yet
  const [msg, setMsg] = useState(null);
  const [failed, setFailed] = useState(null);
  const [imgMsg, setImgMsg] = useState(null);
  const [imgBusy, setImgBusy] = useState(false);
  const save = useSubmit('item');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const [editing, setEditing] = useState(!given);
  const [isNew, setIsNew] = useState(!given || !!given.pending);          // not yet in the server's list: everything works with no internet
  const [prices, setPrices] = useState(() => Object.fromEntries(((given && given.new_prices) || []).map((p) => [p.outlet_id, String(p.selling_price)])));
  const [supplier, setSupplier] = useState(given ? given.supplier_id || null : null);
  const stock = useCanteenStock(c);
  const owner = !!c.profile && c.profile.role === 'OWNER';
  // the Owner, or the Sales/Service Person who added this item
  const canEdit = owner || (!!given && mayEditItem(c.profile, given.pending ? { created_by: c.profile && c.profile.business_user_id } : given));
  const [newPrice, setNewPrice] = useState(given && given.price != null ? String(given.price) : '');   // a Sales/Service Person reprices their own item here
  const mine = (c.perm && c.perm.outlet_ids) || [];
  const outlets = (c.outlets || []).filter((o) => o.active !== false && (!mine.length || mine.includes(o.id)));

  const submit = async () => {
    setMsg(null); setFailed(null);
    const body = { name: f.name.trim(), sku: (f.sku || '').trim() || null, category_id: f.category_id, unit_id: f.unit_id, audience: f.audience || 'BOTH', active: !!f.active,
      reorder_level: f.reorder_level === '' ? 0 : num(f.reorder_level), reorder_qty: f.reorder_qty === '' ? 0 : num(f.reorder_qty), expiry_date: (f.expiry_date || '').trim() || null };
    if (!isNew) {
      const repriced = !owner && c.outlet && String(newPrice).trim() !== '' && num(newPrice) !== (given && given.price);
      if (repriced && !num(newPrice)) return setFailed(t('topup.need_amount'));
      const r = await save.run(async () => {
        const out = await c.client.patch(`/items/${id}`, body);
        if (repriced) await c.client.put(`/items/${id}/prices`, { prices: [{ outlet_id: c.outlet.id, selling_price: num(newPrice) }] });
        return out;
      });
      if (r) { setMsg(t('common.saved')); setEditing(false); c.reload(); }
      return;
    }
    const itemId = id || newItemId();
    const sell = [];
    for (const o of outlets) {
      const v = String(prices[o.id] || '').trim();
      if (!v) continue;
      const n = num(v);
      if (!n) return setFailed(`${o.name}: ${t('topup.need_amount')}`);
      sell.push({ outlet_id: o.id, selling_price: n });
    }
    const same = ((c.boot && c.boot.items) || []).some((i) => i.id !== itemId && String(i.name).toLowerCase() === body.name.toLowerCase());
    if (same) return setFailed(t('item.duplicate'));
    if (body.expiry_date && !/^\d{4}-\d{2}-\d{2}$/.test(body.expiry_date)) return setFailed(t('stock.expiry'));
    try {
      const newItems = canteenNewItemsFor(c.businessId);
      await newItems.save(itemId, { ...body, supplier_id: supplier, prices: sell });
      const cat = ((c.boot && c.boot.categories) || []).find((x) => x.id === body.category_id);
      const unit = ((c.boot && c.boot.units) || []).find((x) => x.id === body.unit_id);
      if (sell.length) {                                  // on the shelf list at once, so it can be bought in and sold
        await store.putCanteenItem({ id: itemId, name: body.name, category: cat ? cat.name : 'Other', kind: unit && MEASURES.includes(String(unit.short || unit.name).trim().toLowerCase()) ? 'BY_MEASURE' : 'GOODS',
          reorder: body.reorder_level || null, expiry: body.expiry_date, supplier_id: supplier, active: body.active }, sell);
      }
      setId(itemId);
      if (held && pictures) { await keepPicture(itemId, held); setHeld(null); }
      setMsg(c.online ? t('common.saved') : t('item.kept'));
      if (c.online) newItems.send().then((n) => { if (n) { setIsNew(false); setEditing(false); c.reload(); } }).catch(() => {});
    } catch (e) { setFailed(e.message); }
    return undefined;
  };
  const pictures = c.businessId ? canteenPicturesFor(c.businessId) : null;
  // kept on the phone first, then sent: with no internet it goes later, like other item photos
  const keepPicture = async (itemId, data) => {
    await pictures.queue(itemId, data);
    setImgMsg({ tone: 'green', text: data ? t('item.img_kept') : t('item.img_removed') });
    pictures.send().then(async () => {
      const why = await pictures.refusal(itemId);
      if (why) setImgMsg({ tone: 'red', text: why === 'PICTURE_MANAGED_BY_ADMIN' ? t('item.img_managed') : t('item.img_refused') });
    }).catch(() => {});
  };
  const upload = async (camera) => {
    setImgMsg(null);
    const pick = await takePhoto({ camera });             // shrunk on the phone
    if (pick.unsupported) return setImgMsg({ tone: 'amber', text: t('item.img_web_only') });
    if (!pick.data_base64) return undefined;
    setImgBusy(true);
    try {
      if (id) await keepPicture(id, pick.data_base64);
      else { setHeld(pick.data_base64); setImgMsg({ tone: 'green', text: t('item.img_with_save') }); }
    } catch { setImgMsg({ tone: 'red', text: t('item.img_refused') }); } finally { setImgBusy(false); }
    return undefined;
  };
  const remove = async () => {
    if (!id) { setHeld(null); return setImgMsg(null); }
    setImgBusy(true);
    try { await keepPicture(id, null); setPic({ url: null }); } finally { setImgBusy(false); }
    return undefined;
  };
  const cats = ((c.boot && c.boot.categories) || []).filter((x) => x.active !== false).map((x) => ({ key: x.id, label: x.name }));
  const units = ((c.boot && c.boot.units) || []).filter((x) => x.active !== false).map((x) => ({ key: x.id, label: x.name }));
  const labelOf = (list, key) => (list.find((x) => x.key === key) || {}).label || '-';
  const onShelf = id && c.outlet ? stock.items.find((i) => i.id === stock.stockId(id)) : null;

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessItems', { menu: 'items' })} label={`← ${t('common.back')}`} />
      <Title>{!id ? t('item.add') : editing ? t('item.edit') : f.name}</Title>
      {!isNew && editing ? <OfflineNote online={c.online} t={t} onlineOnly /> : null}
      {given && given.refused ? <Banner tone="red" text={given.refused} /> : null}
      {!editing ? (
        <Card>
          <View style={{ alignItems: 'center', marginBottom: 8 }}><CanteenImage url={pic.url} image={pic.url ? null : image} item={{ ...f, id }} categories={c.boot && c.boot.categories} client={c.client} box={140} /></View>
          {onShelf ? <Row k={t('item.stock')} v={stockLabel(onShelf, eatDateString(Date.now())).text} bold /> : null}
          <Row k={t('common.name')} v={f.name} />
          <Row k={t('hub.categories')} v={labelOf(cats, f.category_id)} />
          <Row k={t('hub.units')} v={labelOf(units, f.unit_id)} />
          <Row k={t('price.selling_one')} v={given && given.price != null ? kes(given.price) : t('item.no_price')} />
          {seesCosts(c.profile) ? <Row k={t('item.avg_cost')} v={onShelf && onShelf.avg_cost != null ? kes(onShelf.avg_cost) : '-'} /> : null}
          <Row k={t('item.reorder_level')} v={f.reorder_level || '-'} />
          <Row k={t('stock.expiry')} v={f.expiry_date || '-'} />
          {canEdit ? <Btn label={t('item.edit_btn')} onPress={() => setEditing(true)} style={{ marginTop: 10 }} /> : null}
        </Card>
      ) : (
      <View>
      <Field label={t('common.name')} value={f.name} onChangeText={set('name')} maxLength={80} />
      <Field label="SKU" value={f.sku || ''} onChangeText={set('sku')} maxLength={40} autoCapitalize="characters" />
      <ChoiceChips label={t('hub.categories')} value={f.category_id} onChange={set('category_id')} options={cats} />
      <ChoiceChips label={t('hub.units')} value={f.unit_id} onChange={set('unit_id')} options={units} />
      <ChoiceChips label={t('item.audience')} value={f.audience} onChange={set('audience')} options={[{ key: 'BOTH', label: t('common.all') }, { key: 'SCHOOL', label: t('outlet.school') }, { key: 'UNIVERSITY', label: t('outlet.university') }]} />
      <Field label={t('item.reorder_level')} value={f.reorder_level} onChangeText={set('reorder_level')} keyboardType="decimal-pad" />
      <Field label={t('item.reorder_qty')} value={f.reorder_qty} onChangeText={set('reorder_qty')} keyboardType="decimal-pad" />
      <Field label={t('stock.expiry')} value={f.expiry_date} onChangeText={set('expiry_date')} placeholder="YYYY-MM-DD" maxLength={10} />
      {owner ? <ChoiceChips label={t('common.active')} value={!!f.active} onChange={set('active')} options={[{ key: true, label: t('common.yes') }, { key: false, label: t('common.no') }]} /> : null}
      {!owner && !isNew ? <Field label={t('price.selling_one')} value={newPrice} onChangeText={setNewPrice} keyboardType="decimal-pad" /> : null}
      {isNew ? outlets.map((o) => <Field key={o.id} label={`${t('price.selling_one')}${outlets.length > 1 ? ` · ${o.name}` : ''}`} value={prices[o.id] || ''} onChangeText={(v) => setPrices((p) => ({ ...p, [o.id]: v }))} keyboardType="decimal-pad" placeholder="0.00" />) : null}
      {isNew ? <SupplierPicker profile={c.profile} value={supplier} onChange={setSupplier} /> : null}
      {failed ? <Banner tone="red" text={failed} /> : null}
      {save.error ? <Banner tone="red" text={errMsg(t, save.error)} /> : null}
      {msg ? <Banner tone="green" text={msg} /> : null}
      <Btn label={save.busy ? t('common.wait') : t('common.save')} onPress={submit} disabled={save.busy || (!isNew && !c.online) || !f.name.trim()} />

      <Section>{t('item.pictures')}</Section>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
          {held ? <Image source={{ uri: `data:image/jpeg;base64,${held}` }} style={{ width: 96, height: 96, borderRadius: 14 }} accessibilityLabel={f.name} />
            : <CanteenImage url={pic.url} image={pic.url ? null : image} item={{ ...f, id }} categories={c.boot && c.boot.categories} client={c.client} box={96} />}
          <Hint style={{ marginLeft: 10, flex: 1 }}>{pic.url || held ? '' : t('item.img_none')}</Hint>
        </View>
        {imgMsg ? <Banner tone={imgMsg.tone} text={imgMsg.text} /> : null}
        <Btn label={imgBusy ? t('common.wait') : `📷 ${t('item.img_take')}`} onPress={() => upload(true)} disabled={imgBusy || !canTakePhoto()} />
        <Btn label={t('item.img_choose')} kind="ghost" onPress={() => upload(false)} disabled={imgBusy || !canTakePhoto()} />
        <Btn label={t('item.img_remove')} kind="ghost" onPress={remove} disabled={imgBusy} />
        {!canTakePhoto() ? <Hint>{t('item.img_web_only')}</Hint> : null}
      </Card>
      </View>
      )}
    </Screen>
  );
}
