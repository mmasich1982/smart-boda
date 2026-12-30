// rider-app/src/components/canteen/SimpleCrud.js
// SMART BIZNA RELEASE 5.0: a small list + add/edit form for a flat catalogue table (Units, Categories, Suppliers). Owner only (the screens are guarded).
// POST body has no id, PATCH is partial, and "remove" sets active:false (nothing is ever deleted). fields: [{key,label,keyboard?,required?}]
import React, { useState } from 'react';
import { View } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Hint, Badge, Chips } from '../../screens/business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { LoadState, ListRow, OfflineNote } from './CanteenUI';
import { asList } from '../../utils/canteenRules';

export default function SimpleCrud({ navigation, titleKey, path, fields, subOf, backRoute = 'CanteenItemsHub', suggestions = [] }) {
  const { t } = useCT();
  const c = useCanteen();
  const blank = Object.fromEntries(fields.map((f) => [f.key, '']));
  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(blank);
  const [msg, setMsg] = useState(null);
  const save = useSubmit('catalogue');
  const list = useLoad(async () => (c.client && c.online ? asList(await c.client.get(path)) : null), [c.client, c.online, path]);

  const submit = async () => {
    setMsg(null);
    const body = Object.fromEntries(fields.map((x) => [x.key, String(f[x.key] == null ? '' : f[x.key]).trim() || null]));
    const r = await save.run(() => (editing ? c.client.patch(`${path}/${editing}`, body) : c.client.post(path, body)));
    if (r) { setMsg(t('common.saved')); setEditing(null); setF(blank); list.reload(); c.reload(); }
  };
  const toggle = async (row) => { try { await c.client.patch(`${path}/${row.id}`, { active: row.active === false }); list.reload(); c.reload(); } catch (e) { save.setError(e); } };
  // common names not added yet: one tap fills the name in; anything else can still be typed
  const have = new Set((list.data || []).map((r) => String(r.name).toLowerCase()));
  const offered = list.data && !editing ? suggestions.filter((n) => !have.has(n.toLowerCase())) : [];
  const missing = fields.some((x) => x.required && !String(f[x.key] || '').trim());

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate(backRoute)} label={`← ${t('common.back')}`} />
      <Title>{t(titleKey)}</Title>
      <OfflineNote online={c.online} t={t} onlineOnly />
      {offered.length ? <Chips tabs={offered.map((n) => ({ key: n, label: `＋ ${n}` }))} value={f.name} onChange={(n) => setF({ ...f, name: n })} /> : null}
      <Card>
        {fields.map((x) => <Field key={x.key} label={x.label ? t(x.label) : ''} value={String(f[x.key] == null ? '' : f[x.key])} onChangeText={(v) => setF({ ...f, [x.key]: v })} keyboardType={x.keyboard} autoCapitalize={x.keyboard === 'email-address' ? 'none' : undefined} />)}
        {save.error ? <Banner tone="red" text={errMsg(t, save.error)} /> : null}
        {msg ? <Banner tone="green" text={msg} /> : null}
        <Btn label={save.busy ? t('common.wait') : editing ? t('common.save') : t('common.add')} onPress={submit} disabled={save.busy || !c.online || missing} />
        {editing ? <Btn label={t('common.cancel')} kind="ghost" onPress={() => { setEditing(null); setF(blank); }} /> : null}
      </Card>
      <LoadState loading={list.loading && c.online} error={list.error} t={t} onRetry={list.reload} hasData={!!list.data} empty={list.data && !list.data.length}>
        <Card>
          {(list.data || []).map((row) => (
            <View key={row.id}>
              <ListRow title={row.name} sub={subOf ? subOf(row) : null} right={row.active === false ? t('common.inactive') : null} tone="red"
                onPress={() => { setEditing(row.id); setF(Object.fromEntries(fields.map((x) => [x.key, row[x.key] == null ? '' : row[x.key]]))); }} />
              <Btn label={row.active === false ? t('common.activate') : t('common.deactivate')} kind="ghost" small onPress={() => toggle(row)} />
            </View>
          ))}
        </Card>
      </LoadState>
    </Screen>
  );
}
