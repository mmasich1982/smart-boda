// rider-app/src/screens/admin/AdminCanteenScreens.js
// SMART BIZNA RELEASE 5.5, ADMIN APP: the console's "School Canteen" menu and its sub menu as tiles.
//   Admin Home  >  School Canteen (menu)  >  School Canteen / Tuck Shop (sub tile)  >  choose a canteen  >  its section tiles  >  Items and pictures  >  one item (upload / remove its ONE picture)
//                                                                                    >  Catalogue Pictures (sub tile): the shared products and their pictures, coverage, upload / remove
// The same /admin/canteen/... and /admin/catalogue/... routes the console calls, so what is saved here shows in the console and on the sales screen of the phone app. A picture shows on this screen
// at once after "Picture saved. 600x676" (the answer carries the picture's public address). Categories, units, suppliers, stock (as reported), students and outlets are read-only lists here;
// changing them is done in the console (the screen says so).
import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { AdminScreen, Card, Btn, Banner, Hint, Section, Field, SearchBox, Notice, useNotice, useClientList, useAdminList, Pager, ListState, s, C } from './AdminUI';
import { MenuTile, tileGrid } from './AdminHomeScreen';
import CanteenImage from '../../components/canteen/CanteenImage';
import { pickImageBase64, canPickImage } from '../../utils/canteenImagePick';
import { tr } from '../../i18n/canteenStrings';
import * as api from '../../admin/adminApi';

const t = (k, v) => tr('en', k, v);
const MENU = ['AdminMenu', { menuKey: 'canteen' }];

/** The server's own words for a refusal ({detail:{code,message}} or a plain string), else the fallback. */
export function msgOf(e, fallback) {
  const d = e && e.response && e.response.data && e.response.data.detail;
  if (d && typeof d === 'object' && !Array.isArray(d) && d.message) return d.message + (d.white_pct !== undefined ? ` White background: ${d.white_pct}%.` : '');
  if (typeof d === 'string') return d;
  if (!e || (e.response == null && e.message)) return 'No connection. Check your internet and try again.';
  return fallback;
}

/** "Picture saved. 600×676" */
export const savedText = (r) => `${t('ac.pic_ok')}${r && r.width ? ` ${r.width}×${r.height}` : ''}`;

/** The picture block shared by the item screen and the catalogue list: shows the picture, chooses one, uploads, removes. `current` is the picture_url already known. */
export function PicturePanel({ name, current, onUpload, onRemove, disabled }) {
  const [pic, setPic] = useState({ url: current || null, key: 0 });
  const [busy, setBusy] = useState(false);
  const n = useNotice();
  useEffect(() => { setPic((p) => (current && current !== p.url ? { url: current, key: p.key + 1 } : p)); }, [current]);
  const choose = async () => {
    n.clear();
    const pick = await pickImageBase64();
    if (pick.unsupported) return n.fail('Choosing a picture works in the web app. Open Smart Bizna in your browser to add pictures.');
    if (pick.tooBig) return n.fail('That picture file is too big. Please choose a smaller one.');
    if (!pick.data_base64) return undefined;
    setBusy(true);
    try {
      const r = await onUpload(pick.data_base64);
      setPic((p) => ({ url: r && r.picture_url ? r.picture_url : p.url, key: p.key + 1 }));      // visible immediately
      n.ok(savedText(r));
    } catch (e) { n.fail(msgOf(e, 'The picture was not accepted.')); } finally { setBusy(false); }
    return undefined;
  };
  const remove = async () => {
    setBusy(true); n.clear();
    try { await onRemove(); setPic((p) => ({ url: null, key: p.key + 1 })); n.ok(t('ac.pic_removed')); } catch (e) { n.fail(msgOf(e, 'The picture could not be removed.')); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text style={s.label}>Pictures</Text>
      <Hint>{t('item.img_rule1')}</Hint>
      <View style={{ alignItems: 'center', marginVertical: 10 }}>
        <CanteenImage url={pic.url} item={{ name }} box={160} radius={14} refreshKey={pic.key} />
        {!pic.url ? <Hint>{t('item.img_none')}</Hint> : null}
      </View>
      <Notice notice={n.notice} onClose={n.clear} />
      <Btn label={busy ? 'Working…' : t('ac.choose_pic')} onPress={choose} disabled={busy || disabled || !canPickImage()} />
      <Btn label={t('ac.remove_pic')} kind="ghost" onPress={remove} disabled={busy || disabled || !pic.url} />
      {!canPickImage() ? <Hint>Choosing a picture works in the web app.</Hint> : null}
    </Card>
  );
}

// ------------------------------------------------------------------------------------------------- choose a canteen
export function AdminCanteenPickScreen({ navigation }) {
  const list = useClientList(() => api.listCanteenBusinesses(), []);
  const [q, setQ] = useState('');
  const rows = list.all.filter((b) => (b.name || '').toLowerCase().includes(q.toLowerCase()));
  return (
    <AdminScreen navigation={navigation} title={`🍎 ${t('ac.sub')}`} sub={t('ac.pick')} back="← School Canteen" onBack={() => navigation.navigate(...MENU)}>
      <SearchBox value={q} onChange={setQ} placeholder="Search canteens…" />
      <ListState list={{ ...list, items: rows }} emptyText={t('ac.none')} />
      {rows.map((b) => (
        <TouchableOpacity key={b.id} onPress={() => navigation.navigate('AdminCanteenHome', { businessId: b.id, name: b.name })} accessibilityRole="button" accessibilityLabel={b.name}>
          <Card><Text style={{ fontWeight: '800', color: C.ink, fontSize: 15 }}>{b.name}</Text><Hint>{b.outlets_count || 0} outlet{b.outlets_count === 1 ? '' : 's'}</Hint></Card>
        </TouchableOpacity>
      ))}
    </AdminScreen>
  );
}

// ------------------------------------------------------------------------------------------------- one canteen: section tiles (the console's tabs)
export function AdminCanteenHomeScreen({ navigation, route }) {
  const { businessId, name } = (route && route.params) || {};
  const n = useNotice();
  const [busy, setBusy] = useState(false);
  const go = (to, params) => navigation.navigate(to, { businessId, name, ...params });
  const starter = async () => {
    setBusy(true); n.clear();
    try { const r = await api.canteenLoadStarter(businessId); n.ok(`Starter catalogue loaded: ${r.created} new product${r.created === 1 ? '' : 's'}. Now set prices and pictures.`); } catch (e) { n.fail(msgOf(e, 'The starter catalogue could not be loaded.')); } finally { setBusy(false); }
  };
  const sections = [['AdminCanteenItems', '🏷️', t('ac.items')], ['AdminCanteenList:categories', '🗂️', t('ac.categories')], ['AdminCanteenList:units', '📏', t('ac.units')], ['AdminCanteenList:suppliers', '🚚', t('ac.suppliers')],
    ['AdminCanteenList:stock', '📦', t('ac.stock')], ['AdminCanteenList:students', '🧒', t('ac.students')], ['AdminCanteenList:outlets', '🏫', t('ac.outlets')]];
  return (
    <AdminScreen navigation={navigation} title={name || t('ac.sub')} sub={t('ac.sub')} back="← Canteens" onBack={() => navigation.navigate('AdminCanteenPick')}>
      <Notice notice={n.notice} onClose={n.clear} />
      <View style={tileGrid}>
        {sections.map(([key, icon, label]) => {
          const [to, what] = key.split(':');
          return <MenuTile key={key} icon={icon} label={label} onPress={() => go(to, what ? { what } : {})} />;
        })}
      </View>
      <Btn label={busy ? 'Loading…' : t('ac.starter')} kind="ghost" onPress={starter} disabled={busy} />
      <Hint>{t('ac.console_only')}</Hint>
    </AdminScreen>
  );
}

// ------------------------------------------------------------------------------------------------- items and their pictures
export function AdminCanteenItemsScreen({ navigation, route }) {
  const { businessId, name } = (route && route.params) || {};
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  const list = useClientList(() => api.canteenItems(businessId), [businessId, tick]);
  useEffect(() => navigation.addListener && navigation.addListener('focus', () => setTick((x) => x + 1)), [navigation]);
  const rows = list.all.filter((i) => (i.name || '').toLowerCase().includes(q.toLowerCase()));
  const cut = { ...list, items: rows, total: rows.length, ...(() => { const size = list.pageSize; const page = Math.min(list.page, Math.max(1, Math.ceil(rows.length / size))); return { page, items: rows.slice((page - 1) * size, page * size) }; })() };
  return (
    <AdminScreen navigation={navigation} title={t('ac.items')} sub={name} back="← Back" onBack={() => navigation.navigate('AdminCanteenHome', { businessId, name })}>
      <SearchBox value={q} onChange={(v) => { setQ(v); list.setPage(1); }} placeholder="Search items…" />
      <ListState list={cut} emptyText="No items yet. Load the starter catalogue first." />
      {cut.items.map((i) => (
        <TouchableOpacity key={i.id} onPress={() => navigation.navigate('AdminCanteenItem', { businessId, name, itemId: i.id })} accessibilityRole="button" accessibilityLabel={i.name}>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <CanteenImage url={i.picture_url} item={i} box={56} />
              <View style={{ marginLeft: 10, flex: 1 }}>
                <Text style={{ fontWeight: '800', color: C.ink }} numberOfLines={2}>{i.name}</Text>
                <Hint>{i.has_image ? 'Picture ✓' : 'No picture yet'}{i.active === false ? ' · Off' : ''}</Hint>
              </View>
            </View>
          </Card>
        </TouchableOpacity>
      ))}
      <Pager list={cut} />
    </AdminScreen>
  );
}

export function AdminCanteenItemScreen({ navigation, route }) {
  const { businessId, name, itemId } = (route && route.params) || {};
  const [item, setItem] = useState(null);
  const [err, setErr] = useState(null);
  const load = useCallback(() => { api.canteenItem(businessId, itemId).then(setItem).catch((e) => setErr(msgOf(e, 'Could not load this item.'))); }, [businessId, itemId]);
  useEffect(() => { load(); }, [load]);
  const back = () => navigation.navigate('AdminCanteenItems', { businessId, name });
  return (
    <AdminScreen navigation={navigation} title={item ? item.name : 'Item'} sub={name} back="← Items" onBack={back}>
      {err ? <Banner tone="red" text={err} onPress={() => { setErr(null); load(); }} /> : null}
      {!item && !err ? <ActivityIndicator color={C.orange} /> : null}
      {item ? (
        <>
          <PicturePanel name={item.name} current={item.picture_url}
            onUpload={async (b64) => { const r = await api.uploadCanteenItemPicture(businessId, itemId, b64); load(); return r; }}
            onRemove={async () => { await api.removeCanteenItemPicture(businessId, itemId); load(); }} />
          <Card>
            <Text style={s.label}>Reorder level</Text><Text style={{ color: C.ink }}>{item.reorder_level}</Text>
            <Hint>Prices, units and categories are set in the console (Items).</Hint>
          </Card>
        </>
      ) : null}
    </AdminScreen>
  );
}

// ------------------------------------------------------------------------------------------------- read-only lists
const LISTS = {
  categories: { title: t('ac.categories'), load: (b) => api.canteenList(b, 'categories'), line: (x) => [x.name, x.active === false ? 'Off' : ''] },
  units: { title: t('ac.units'), load: (b) => api.canteenList(b, 'units'), line: (x) => [x.name, x.active === false ? 'Off' : ''] },
  suppliers: { title: t('ac.suppliers'), load: (b) => api.canteenList(b, 'suppliers'), line: (x) => [x.name, x.phone || x.email || ''] },
  outlets: { title: t('ac.outlets'), load: (b) => api.canteenList(b, 'outlets'), line: (x) => [x.name, `${x.level || ''}${x.active === false ? ' · Off' : ''}`] },
  students: { title: t('ac.students'), load: (b) => api.canteenStudents(b), line: (x) => [x.full_name || x.name, `${x.admission_no || ''} ${x.level || ''}`.trim()] },
  stock: { title: t('ac.stock'), load: async (b) => { const o = await api.canteenList(b, 'outlets'); const first = (Array.isArray(o) ? o : []).find((x) => x.active !== false); const r = await api.canteenStockLevels(b, first && first.id); return (r && r.rows) || []; },
    line: (x) => [x.item || x.name || x.item_name, `${x.qty !== undefined ? x.qty : x.quantity !== undefined ? x.quantity : ''}`] },
};

export function AdminCanteenListScreen({ navigation, route }) {
  const { businessId, name, what } = (route && route.params) || {};
  const def = LISTS[what] || LISTS.categories;
  const list = useClientList(() => def.load(businessId), [businessId, what]);
  return (
    <AdminScreen navigation={navigation} title={def.title} sub={name} back="← Back" onBack={() => navigation.navigate('AdminCanteenHome', { businessId, name })}>
      <ListState list={list} emptyText="Nothing here yet." />
      {list.items.map((x, i) => { const [a, b] = def.line(x); return <Card key={x.id || i}><Text style={{ fontWeight: '700', color: C.ink }}>{a}</Text>{b ? <Hint>{b}</Hint> : null}</Card>; })}
      <Pager list={list} />
      <Hint>{t('ac.console_only')}</Hint>
    </AdminScreen>
  );
}

// ------------------------------------------------------------------------------------------------- the shared catalogue: one picture per product
export function AdminCanteenCatalogueScreen({ navigation }) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(null);       // null = all, false = without a picture
  const [open, setOpen] = useState(null);
  const list = useAdminList((page, size) => api.listCatalogue({ q: q || undefined, has_picture: only === null ? undefined : only, page, page_size: size }), [q, only]);
  const cov = list.data && list.data.coverage;
  return (
    <AdminScreen navigation={navigation} title="Catalogue Pictures" sub="One picture per product, used by every school that sells it." back="← School Canteen" onBack={() => navigation.navigate(...MENU)}>
      {cov ? <Card><Text style={{ fontWeight: '800', color: C.ink }}>{cov.with_picture} of {cov.total} products have a picture</Text></Card> : null}
      <SearchBox value={q} onChange={setQ} placeholder="Search products…" />
      <View style={{ flexDirection: 'row', marginBottom: 8 }}>
        <View style={{ flex: 1, marginRight: 6 }}><Btn small label={only === null ? 'Showing all' : 'Show all'} kind={only === null ? 'primary' : 'ghost'} onPress={() => setOnly(null)} /></View>
        <View style={{ flex: 1 }}><Btn small label="Without a picture" kind={only === false ? 'primary' : 'ghost'} onPress={() => setOnly(false)} /></View>
      </View>
      <ListState list={list} emptyText="No products match." />
      {list.items.map((i) => (
        <View key={i.id}>
          <TouchableOpacity onPress={() => setOpen(open === i.id ? null : i.id)} accessibilityRole="button" accessibilityLabel={i.name}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <CanteenImage url={i.picture_url} item={i} box={48} />
                <View style={{ marginLeft: 10, flex: 1 }}><Text style={{ fontWeight: '800', color: C.ink }} numberOfLines={2}>{i.name}</Text><Hint>{i.category || '—'} · {i.has_picture ? 'Picture ✓' : 'No picture'}{i.used_by ? ` · used by ${i.used_by}` : ''}</Hint></View>
              </View>
            </Card>
          </TouchableOpacity>
          {open === i.id ? <PicturePanel name={i.name} current={i.picture_url} onUpload={async (b64) => { const r = await api.uploadCataloguePicture(i.id, b64); list.refresh(); return r; }} onRemove={async () => { await api.removeCataloguePicture(i.id); list.refresh(); }} /> : null}
        </View>
      ))}
      <Pager list={list} />
    </AdminScreen>
  );
}
