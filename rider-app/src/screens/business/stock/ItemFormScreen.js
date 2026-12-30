// rider-app/src/screens/business/stock/ItemFormScreen.js
// SMART BIZNA RELEASE 5.5 build 2: add an item, or open one: change its details and price, receive stock, write off, count, see what happened. Each part shows only
// to a person who has that permission; the store checks again.
import React, { useEffect, useState } from 'react';
import { Alert, Text, Image } from 'react-native';
import { takePhoto, canTakePhoto } from '../../../utils/itemPhoto';
import useItemPhotos from '../../../hooks/useItemPhotos';
import { Screen, BackLink, Title, Card, Row, Field, Tabs, Btn, Hint, Section, Banner, s } from '../BizUI';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { ITEM_KINDS, WRITEOFF_REASONS, qtyText, stockLabel } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { mayDo, seesCosts } from '../../../utils/saleModes';
import { kes } from '../../../utils/businessFormat';

import CategorySelect from './CategorySelect';
import { categoriesFor, kindsFor, offeringOf } from '../../../utils/categories';
const EMPTY = { name: '', category: '', kind: 'GOODS', price: '', reorder: '', expiry: '', qty: '', cost: '', photo: null };
const MOVE = { COUNT_REQUEST: 'Count sent for approval', COUNT_REJECTED: 'Count refused', ITEM_ADDED: 'Added', ITEM_CHANGED: 'Changed', OPENING: 'Opening count', RECEIVE: 'Received', PURCHASE: 'Bought', SALE: 'Sold', WRITEOFF: 'Written off', COUNT: 'Counted', VOID: 'Voided' };
const say = (e) => Alert.alert('Items & Stock', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.');

export default function ItemFormScreen({ navigation, route }) {
  const itemId = route && route.params ? route.params.itemId : undefined;
  const { profile } = useBusinessProfile();
  const { data: items, reload } = useBizData(() => store.listItems({ includeRemoved: true }), [itemId, profile && profile.business_id], { pollMs: 0 });
  const { data: moves, reload: reloadMoves } = useBizData(() => (itemId ? store.itemHistory(itemId) : Promise.resolve([])), [itemId], { pollMs: 0 });
  const item = itemId ? (items || []).find((i) => i.id === itemId) : null;
  const [f, setF] = useState(EMPTY), [busy, setBusy] = useState(false);
  const [rec, setRec] = useState({ qty: '', cost: '', expiry: '' }), [off, setOff] = useState({ qty: '', reason: 'DAMAGED' }), [counted, setCounted] = useState('');
  useEffect(() => {
    if (item) setF({ ...EMPTY, name: item.name, category: item.category, kind: item.kind, price: String(item.price), reorder: item.reorder === null ? '' : String(item.reorder), expiry: item.expiry || '', photo: item.photo || null });
    else setF({ ...EMPTY, kind: offeringOf(profile) === 'SERVICES' ? 'SERVICE' : 'GOODS' });
  }, [item && item.id, offeringOf(profile)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const canEdit = mayDo(profile, 'items_prices') && !(profile && profile.business_type_code === 'school_canteen');
  const goods = f.kind !== 'SERVICE';
  const shownPhoto = item ? item.photo : f.photo;
  const photos = useItemPhotos([{ photo: shownPhoto }]);

  const run = async (fn, done) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (done) done(); await reload(); await reloadMoves(); } catch (e) { say(e); } finally { setBusy(false); }
  };
  const details = () => ({ name: f.name, category: f.category, kind: f.kind, price: f.price, reorder: goods ? f.reorder : '', expiry: goods ? f.expiry : '', photo: f.photo });
  const save = () => run(() => (item ? store.updateItem(item.id, details()) : store.addItem(details(), goods ? { qty: f.qty, cost: f.cost } : null)), () => navigation.navigate('BusinessItems'));

  // the picture goes straight onto the item; for an item being added it is attached when the item is saved
  const addPhoto = async (camera) => {
    const pic = await takePhoto({ camera });
    if (pic.failed) Alert.alert('Items & Stock', 'That picture could not be read. Please try again.');
    if (!pic.data_base64) return;
    await run(async () => {
      const id = await store.savePhoto(pic.data_base64);
      set('photo')(id);
      if (item) await store.updateItem(item.id, { photo: id });
    });
  };

  return (
    <Screen>
      <BackLink label="← Items" onPress={() => navigation.navigate('BusinessItems')} />
      <Title>{item ? item.name : 'Add item'}</Title>
      {item ? (
        <Card>
          <Row k="Stock" v={stockLabel(item, eatDateString(Date.now())).text} bold />
          <Row k="Selling price" v={kes(item.price)} />
          {seesCosts(profile) && item.avg_cost !== null && item.avg_cost !== undefined ? <Row k="Average buying price" v={kes(item.avg_cost)} /> : null}
          {!item.active ? <Banner tone="amber" text="This item has been removed from the list." /> : null}
        </Card>
      ) : null}

      {canEdit ? (
        <Card>
          {photos[shownPhoto] ? <Image testID="item-photo" source={{ uri: photos[shownPhoto] }} style={{ width: 140, height: 140, borderRadius: 10, alignSelf: 'center', marginBottom: 8 }} /> : null}
          {canTakePhoto() ? (
            <>
              <Btn label={shownPhoto ? '📷 Take a new photo' : '📷 Take photo'} kind="dark" small onPress={() => addPhoto(true)} disabled={busy} />
              <Btn label="Choose from gallery" kind="ghost" small onPress={() => addPhoto(false)} disabled={busy} />
            </>
          ) : null}
          <Field label="Item name" value={f.name} onChangeText={set('name')} maxLength={60} />
          <CategorySelect key={item ? item.id : 'new'} value={f.category} options={categoriesFor(profile, f.kind, items || [])} onChange={set('category')} />
          <Text style={s.label}>Kind</Text>
          <Tabs tabs={kindsFor(profile, ITEM_KINDS)} value={f.kind} onChange={set('kind')} />
          <Field label="Selling price" value={f.price} onChangeText={set('price')} keyboardType="decimal-pad" />
          {goods ? <Field label="Reorder level (optional)" value={f.reorder} onChangeText={set('reorder')} keyboardType="decimal-pad" hint="The item shows Running down at this quantity." /> : null}
          {goods ? <Field label="Expiry date (optional)" value={f.expiry} onChangeText={set('expiry')} placeholder="YYYY-MM-DD" /> : null}
          {!item && goods && mayDo(profile, 'receive_stock') ? (
            <>
              <Field label="How many you have now" value={f.qty} onChangeText={set('qty')} keyboardType="decimal-pad" />
              <Field label="Buying price of one (optional)" value={f.cost} onChangeText={set('cost')} keyboardType="decimal-pad" />
            </>
          ) : null}
          <Btn label={item ? 'Save changes' : 'Save item'} onPress={save} disabled={busy} />
          {item ? <Btn label={item.active ? 'Remove from the list' : 'Put back on the list'} kind="ghost" onPress={() => run(() => store.updateItem(item.id, { active: !item.active }))} disabled={busy} /> : null}
        </Card>
      ) : null}

      {item && item.active && item.kind !== 'SERVICE' && mayDo(profile, 'receive_stock') ? (
        <Card>
          <Text style={s.label}>Receive stock</Text>
          <Field label="Quantity received" value={rec.qty} onChangeText={(v) => setRec((x) => ({ ...x, qty: v }))} keyboardType="decimal-pad" />
          <Field label="Buying price of one received (optional)" value={rec.cost} onChangeText={(v) => setRec((x) => ({ ...x, cost: v }))} keyboardType="decimal-pad" />
          <Field label="Expiry date of these (optional)" value={rec.expiry} onChangeText={(v) => setRec((x) => ({ ...x, expiry: v }))} placeholder="YYYY-MM-DD" />
          <Hint>This records no payment. To record money paid, use Business Purchases.</Hint>
          <Btn label="Receive" disabled={busy || !rec.qty} onPress={() => run(() => store.receiveStock(item.id, rec), () => setRec({ qty: '', cost: '', expiry: '' }))} />
        </Card>
      ) : null}
      {item && item.active && item.kind !== 'SERVICE' && mayDo(profile, 'writeoff') ? (
        <Card>
          <Text style={s.label}>Write off</Text>
          <Field label="Quantity to write off" value={off.qty} onChangeText={(v) => setOff((x) => ({ ...x, qty: v }))} keyboardType="decimal-pad" />
          <Tabs tabs={WRITEOFF_REASONS} value={off.reason} onChange={(reason) => setOff((x) => ({ ...x, reason }))} />
          <Btn label="Write off" kind="danger" disabled={busy || !off.qty} onPress={() => run(() => store.writeOffStock(item.id, off), () => setOff({ qty: '', reason: 'DAMAGED' }))} />
        </Card>
      ) : null}
      {item && item.active && item.kind !== 'SERVICE' && mayDo(profile, 'count_stock') ? (
        <Card>
          <Text style={s.label}>Stock count</Text>
          <Field label="Quantity counted on the shelf" value={counted} onChangeText={setCounted} keyboardType="decimal-pad" />
          {profile.role !== 'OWNER' ? <Hint>The stock changes when the Business Owner approves your count.</Hint> : null}
          <Btn label="Save count" disabled={busy || counted === ''} onPress={() => run(() => store.countStock(item.id, { qty: counted }), () => setCounted(''))} />
        </Card>
      ) : null}

      {moves && moves.length ? (
        <>
          <Section>What happened</Section>
          <Card>
            {moves.slice(0, 20).map((m) => (
              <Row key={m.id} k={`${eatDateString(Date.parse(m.at))} · ${MOVE[m.type] || m.type}${m.by ? ` · ${m.by.name}` : ''}`}
                v={m.qty_m ? `${m.qty_m > 0 ? '+' : ''}${qtyText(m.qty_m)}` : ''} />
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
