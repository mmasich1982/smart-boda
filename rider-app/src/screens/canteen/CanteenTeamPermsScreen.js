// rider-app/src/screens/canteen/CanteenTeamPermsScreen.js
// SMART BIZNA RELEASE 5.0 (Owner only): TEAM PERMISSIONS. Each Sales/Service Person gets canteen permissions and the outlets they may work in.
// GET /canteen/user-perms lists every person with their canteen flags; PUT /canteen/user-perms/{business_user_id} saves one person. Needs the internet.
// The Owner can never be switched off here (the Owner always has every permission).
import React, { useState } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Screen, BackLink, Title, Sub, Btn, Banner, Card, Hint } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { LoadState, OfflineNote, ChoiceChips, C } from '../../components/canteen/CanteenUI';
import { asList } from '../../utils/canteenRules';

export const PERM_FLAGS = [
  ['can_sell', 'perm.can_sell'], ['can_manage_students', 'perm.can_manage_students'], ['can_topup', 'perm.can_topup'], ['can_receive_stock', 'perm.can_receive_stock'],
  ['can_writeoff', 'perm.can_writeoff'], ['can_count', 'perm.can_count'], ['can_preorder', 'perm.can_preorder'], ['can_view_reports', 'perm.can_view_reports'],
];

function Switch({ on, label, onPress }) {
  return (
    <TouchableOpacity onPress={onPress} accessibilityRole="switch" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
      <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? C.green : C.line, backgroundColor: on ? C.green : C.white, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
        {on ? <Text style={{ color: C.white, fontWeight: '800' }}>✓</Text> : null}
      </View>
      <Text style={{ flex: 1, color: C.ink }}>{label}</Text>
    </TouchableOpacity>
  );
}

function PersonCard({ p, outlets, c, t, onSaved }) {
  const id = p.business_user_id || p.id;
  const [flags, setFlags] = useState(() => Object.fromEntries(PERM_FLAGS.map(([k]) => [k, k === 'can_sell' ? p[k] !== false : !!p[k]])));
  const [outletIds, setOutletIds] = useState(Array.isArray(p.outlet_ids) ? p.outlet_ids : []);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [saved, setSaved] = useState(false);
  const toggleOutlet = (oid) => setOutletIds((l) => (l.includes(oid) ? l.filter((x) => x !== oid) : l.concat(oid)));
  const save = async () => {
    setBusy(true); setErr(null); setSaved(false);
    try { await c.client.put(`/user-perms/${id}`, { ...flags, outlet_ids: outletIds }); setSaved(true); onSaved(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Card>
      <TouchableOpacity onPress={() => setOpen(!open)} accessibilityRole="button">
        <Text style={{ fontWeight: '800', fontSize: 16 }}>{p.full_name || p.name || id} {open ? '▴' : '▾'}</Text>
        <Hint>{[p.mobile_number, p.role].filter(Boolean).join(' · ')}</Hint>
      </TouchableOpacity>
      {open ? (
        <View style={{ marginTop: 8 }}>
          {PERM_FLAGS.map(([k, label]) => <Switch key={k} on={!!flags[k]} label={t(label)} onPress={() => setFlags((f) => ({ ...f, [k]: !f[k] }))} />)}
          <Text style={{ fontWeight: '700', marginTop: 8 }}>{t('perm.outlets')}</Text>
          <ChoiceChips options={outlets.filter((o) => o.active !== false).map((o) => ({ key: o.id, label: `${outletIds.includes(o.id) ? '✓ ' : ''}${o.name}` }))} value={null} onChange={toggleOutlet} />
          {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
          {saved ? <Banner tone="green" text={t('common.saved')} /> : null}
          <Btn label={busy ? t('common.wait') : t('common.save')} onPress={save} disabled={busy || !c.online} />
        </View>
      ) : null}
    </Card>
  );
}

export default function CanteenTeamPermsScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const res = useLoad(async () => (c.client && c.online ? asList(await c.client.get('/user-perms')) : null), [c.client, c.online]);
  const people = (res.data || []).filter((p) => String(p.role || '').toUpperCase() !== 'OWNER');
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('home.perms')}</Title>
      <Sub>{t('perm.sub')}</Sub>
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Btn label="Items and prices, and other business permissions" kind="ghost" onPress={() => navigation.navigate('BusinessTeam')} />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !people.length} emptyText={t('perm.none')}>
        {people.map((p) => <PersonCard key={p.business_user_id || p.id} p={p} outlets={c.outlets} c={c} t={t} onSaved={res.reload} />)}
      </LoadState>
    </Screen>
  );
}
