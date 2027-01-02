// rider-app/src/screens/business/stock/ItemFormScreen.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d: add an item, or open one to READ what was captured about it. Edit is for the Owner, and for a Sales/Service Person on items they added.
// Stock comes in through Business Purchases; write-off and stock count have their own cards under Items & Stock.
import React, { useEffect, useState } from 'react';
import { Alert, Text, Image } from 'react-native';
import { takePhoto, canTakePhoto } from '../../../utils/itemPhoto';
import useItemPhotos from '../../../hooks/useItemPhotos';
import { Screen, BackLink, Title, Card, Row, Field, Tabs, Btn, Hint, Banner, s } from '../BizUI';
import SupplierPicker from './SupplierPicker';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { ITEM_KINDS, stockLabel } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';
import { useBizData, useBusinessProfile } from '../../../hooks/useBusiness';
import { hasAccess, mayEditItem, seesCosts } from '../../../utils/saleModes';
import { kes } from '../../../utils/businessFormat';

import CategorySelect from './CategorySelect';
import { categoriesFor, kindsFor, offeringOf } from '../../../utils/categories';
const EMPTY = { name: '', category: '', kind: 'GOODS', price: '', reorder: '', expiry: '', photo: null, supplier_id: null };
const say = (e) => Alert.alert('Items & Stock', e instanceof BusinessRuleError ? e.message : 'We could not save this. Please try again.');

export default function ItemFormScreen({ navigation, route, onDone }) {
  const itemId = route && route.params ? route.params.itemId : undefined;
  const { profile } = useBusinessProfile();
  const { data: items, reload } = useBizData(() => store.listItems({ includeRemoved: true }), [itemId, profile && profile.business_id], { pollMs: 0 });
  const { data: suppliers } = useBizData(() => store.listSuppliers({ includeRemoved: true }), [profile && profile.business_id], { pollMs: 0 });
  const item = itemId ? (items || []).find((i) => i.id === itemId) : null;
  const [f, setF] = useState(EMPTY), [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);                        // an item already added is read-only until Edit is pressed
  useEffect(() => {
    if (item) setF({ ...EMPTY, name: item.name, category: item.category, kind: item.kind, price: String(item.price), reorder: item.reorder === null ? '' : String(item.reorder), expiry: item.expiry || '', photo: item.photo || null, supplier_id: item.supplier_id || null });
    else setF({ ...EMPTY, kind: offeringOf(profile) === 'SERVICES' ? 'SERVICE' : 'GOODS' });
  }, [item && item.id, offeringOf(profile)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const canteen = !!profile && profile.business_type_code === 'school_canteen';
  const owner = !!profile && profile.role === 'OWNER';
  const canAdd = hasAccess(profile, 'add_item') && !canteen;
  const canEdit = mayEditItem(profile, item) && !canteen;
  const goods = f.kind !== 'SERVICE';
  const shownPhoto = item ? item.photo : f.photo;
  const photos = useItemPhotos([{ photo: shownPhoto }]);

  const run = async (fn, done) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); if (done) done(); await reload(); } catch (e) { say(e); } finally { setBusy(false); }
  };
  const details = () => ({ name: f.name, category: f.category, kind: f.kind, price: f.price, reorder: goods ? f.reorder : '', expiry: goods ? f.expiry : '', photo: f.photo, supplier_id: f.supplier_id });
  const save = () => run(() => (item ? store.updateItem(item.id, details()) : store.addItem(details())), () => (item ? setEditing(false) : onDone ? onDone() : navigation.navigate('BusinessItems')));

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
      {item && !item.active ? <Banner tone="amber" text="This item has been removed from the list." /> : null}
      {item && !editing ? (
        <Card>
          {photos[shownPhoto] ? <Image testID="item-photo" source={{ uri: photos[shownPhoto] }} style={{ width: 160, height: 160, borderRadius: 12, alignSelf: 'center', marginBottom: 10 }} /> : null}
          <Row k="Stock" v={stockLabel(item, eatDateString(Date.now())).text} bold />
          <Row k="Item name" v={item.name} />
          <Row k="Category" v={item.category} />
          <Row k="Kind" v={(ITEM_KINDS.find((k) => k.key === item.kind) || {}).label || item.kind} />
          <Row k="Selling price" v={kes(item.price)} />
          {seesCosts(profile) ? <Row k="Average buying price" v={item.avg_cost === null || item.avg_cost === undefined ? 'Not bought yet' : kes(item.avg_cost)} /> : null}
          {item.kind !== 'SERVICE' ? <Row k="Reorder level" v={item.reorder === null || item.reorder === undefined ? 'Not set' : String(item.reorder)} /> : null}
          {item.kind !== 'SERVICE' ? <Row k="Expiry date" v={item.expiry || 'Not set'} /> : null}
          <Row k="Supplier" v={((suppliers || []).find((x) => x.id === item.supplier_id) || {}).name || 'Not chosen'} />
          {canEdit ? <Btn label="Edit" onPress={() => setEditing(true)} style={{ marginTop: 10 }} /> : null}
        </Card>
      ) : null}

      {(item ? canEdit && editing : canAdd) ? (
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
          <SupplierPicker profile={profile} value={f.supplier_id} onChange={set('supplier_id')} />
          {!item && goods ? <Hint>Stock comes in when you record a Business Purchase.</Hint> : null}
          <Btn label={item ? 'Save changes' : 'Save item'} onPress={save} disabled={busy} />
          {item && owner ? <Btn label={item.active ? 'Remove from the list' : 'Put back on the list'} kind="ghost" onPress={() => run(() => store.updateItem(item.id, { active: !item.active }))} disabled={busy} /> : null}
          {item ? <Btn label="Cancel" kind="ghost" small onPress={() => setEditing(false)} /> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
