// rider-app/src/screens/canteen/CanteenItemFormScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): add or edit an ITEM (name, SKU, category, unit, audience, reorder level and quantity, expiry date, active) and its PICTURES.
// Pictures follow the contract: POST /canteen/items/{id}/image {segment: DEFAULT|SCHOOL|UNIVERSITY, data_base64} answers {ok,width,height,white_pct} or 422 IMAGE_NOT_WHITE /
// IMAGE_TOO_SMALL; DELETE /canteen/items/{id}/image?segment= removes one. Choosing a file works in the web app; elsewhere the screen says so.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Section, Hint, s } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { OfflineNote, ChoiceChips } from '../../components/canteen/CanteenUI';
import CanteenImage from '../../components/canteen/CanteenImage';
import { pickImageBase64, canPickImage } from '../../utils/canteenImagePick';
import { parseQty } from '../../utils/canteenRules';
import { toCanteenError } from '../../offline/canteenClient';

const SEGMENTS = ['DEFAULT', 'SCHOOL', 'UNIVERSITY'];
const num = (v) => { const n = parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? n : null; };

export default function CanteenItemFormScreen({ navigation, route }) {
  const { t } = useCT();
  const c = useCanteen();
  const given = route && route.params && route.params.item;
  const [id, setId] = useState(given ? given.id : null);
  const [f, setF] = useState({ name: '', sku: '', category_id: null, unit_id: null, audience: 'ALL', reorder_level: '', reorder_qty: '', expiry_date: '', active: true, ...(given || {}),
    reorder_level: given && given.reorder_level != null ? String(given.reorder_level) : '', reorder_qty: given && given.reorder_qty != null ? String(given.reorder_qty) : '', expiry_date: (given && given.expiry_date) || '' });
  const [image, setImage] = useState(given ? given.image : null);
  const [segment, setSegment] = useState('DEFAULT');
  const [msg, setMsg] = useState(null);
  const [imgMsg, setImgMsg] = useState(null);
  const [imgBusy, setImgBusy] = useState(false);
  const save = useSubmit('item');
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const submit = async () => {
    setMsg(null);
    const body = { name: f.name.trim(), sku: f.sku.trim() || null, category_id: f.category_id, unit_id: f.unit_id, audience: f.audience, active: !!f.active,
      reorder_level: f.reorder_level === '' ? null : num(f.reorder_level), reorder_qty: f.reorder_qty === '' ? null : num(f.reorder_qty), expiry_date: f.expiry_date.trim() || null };
    const r = await save.run(async () => (id ? c.client.patch(`/items/${id}`, body) : c.client.post('/items', body)));
    if (r) { if (r.id) setId(r.id); setMsg(t('common.saved')); c.reload(); }
  };
  const upload = async () => {
    setImgMsg(null);
    const pick = await pickImageBase64();
    if (pick.unsupported) return setImgMsg({ tone: 'amber', text: t('item.img_web_only') });
    if (pick.tooBig) return setImgMsg({ tone: 'red', text: t('item.img_big') });
    if (!pick.data_base64) return undefined;
    setImgBusy(true);
    try {
      const r = await c.client.post(`/items/${id}/image`, { segment, data_base64: pick.data_base64 });
      setImgMsg({ tone: 'green', text: `${t('item.img_ok')} ${r && r.width ? `${r.width}×${r.height}` : ''}` });
      c.reload();
    } catch (e) { const ce = toCanteenError(e); setImgMsg({ tone: 'red', text: errMsg(t, ce) }); } finally { setImgBusy(false); }
    return undefined;
  };
  const remove = async () => {
    setImgBusy(true);
    try { await c.client.del(`/items/${id}/image`, { segment }); setImgMsg({ tone: 'green', text: t('item.img_removed') }); c.reload(); } catch (e) { setImgMsg({ tone: 'red', text: errMsg(t, toCanteenError(e)) }); } finally { setImgBusy(false); }
  };
  const cats = ((c.boot && c.boot.categories) || []).filter((x) => x.active !== false).map((x) => ({ key: x.id, label: x.name }));
  const units = ((c.boot && c.boot.units) || []).filter((x) => x.active !== false).map((x) => ({ key: x.id, label: x.name }));

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenItems')} label={`← ${t('common.back')}`} />
      <Title>{id ? t('item.edit') : t('item.add')}</Title>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Field label={t('common.name')} value={f.name} onChangeText={set('name')} maxLength={80} />
      <Field label="SKU" value={f.sku || ''} onChangeText={set('sku')} maxLength={40} autoCapitalize="characters" />
      <ChoiceChips label={t('hub.categories')} value={f.category_id} onChange={set('category_id')} options={cats} />
      <ChoiceChips label={t('hub.units')} value={f.unit_id} onChange={set('unit_id')} options={units} />
      <ChoiceChips label={t('item.audience')} value={f.audience} onChange={set('audience')} options={[{ key: 'ALL', label: t('common.all') }, { key: 'SCHOOL', label: t('outlet.school') }, { key: 'UNIVERSITY', label: t('outlet.university') }]} />
      <Field label={t('item.reorder_level')} value={f.reorder_level} onChangeText={set('reorder_level')} keyboardType="decimal-pad" />
      <Field label={t('item.reorder_qty')} value={f.reorder_qty} onChangeText={set('reorder_qty')} keyboardType="decimal-pad" />
      <Field label={t('stock.expiry')} value={f.expiry_date} onChangeText={set('expiry_date')} placeholder="YYYY-MM-DD" maxLength={10} />
      <ChoiceChips label={t('common.active')} value={!!f.active} onChange={set('active')} options={[{ key: true, label: t('common.yes') }, { key: false, label: t('common.no') }]} />
      {save.error ? <Banner tone="red" text={errMsg(t, save.error)} /> : null}
      {msg ? <Banner tone="green" text={msg} /> : null}
      <Btn label={save.busy ? t('common.wait') : t('common.save')} onPress={submit} disabled={save.busy || !c.online || !f.name.trim()} />

      <Section>{t('item.pictures')}</Section>
      {id ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
            <CanteenImage image={image} item={f} categories={c.boot && c.boot.categories} client={c.client} box={72} />
            <Hint style={{ marginLeft: 10, flex: 1 }}>{t('item.img_rule')}</Hint>
          </View>
          <ChoiceChips label={t('item.segment')} value={segment} onChange={setSegment} options={SEGMENTS.map((x) => ({ key: x, label: x === 'DEFAULT' ? t('item.seg_default') : x === 'SCHOOL' ? t('outlet.school') : t('outlet.university') }))} />
          {imgMsg ? <Banner tone={imgMsg.tone} text={imgMsg.text} /> : null}
          <Btn label={imgBusy ? t('common.wait') : t('item.img_choose')} onPress={upload} disabled={imgBusy || !c.online || !canPickImage()} />
          <Btn label={t('item.img_remove')} kind="ghost" onPress={remove} disabled={imgBusy || !c.online} />
          {!canPickImage() ? <Hint>{t('item.img_web_only')}</Hint> : null}
        </Card>
      ) : <Hint>{t('students.save_first')}</Hint>}
    </Screen>
  );
}
