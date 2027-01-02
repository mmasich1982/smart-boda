// rider-app/src/screens/business/TeamScreen.js
// SMART BIZNA RELEASE 5.5 build 2 (Owner only): TEAM. What each Sales/Service Person may do. The Smart Bizna Administrator can set the same ticks; the latest
// change wins. Needs the internet. Each tick is saved by itself, and only that tick is sent, so it never undoes a change made elsewhere.
// Items and Stock: a main switch, then one per menu; all off until switched on. "Add new supplier" and "See buying prices" stand on their own. Reports are never given.
import React, { useCallback, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Screen, BackLink, Title, Sub, Card, Hint, Banner, Btn, Empty, C } from './BizUI';
import { useBusinessProfile } from '../../hooks/useBusiness';
import { businessTeam, businessTeamUpdate } from '../../api/businessClient';
import { TEAM_ROLES, STOCK_MENU_CHOICES, EXTRA_ACCESS_CHOICES, hasItemList } from '../../utils/saleModes';

const OFFLINE = 'We could not reach Smart Bizna. The Team screen needs the internet.';

export default function TeamScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const bid = profile && profile.business_id;
  const [members, setMembers] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!bid) return;
    setError(null);
    try { setMembers((await businessTeam(bid)).members); } catch (e) { setError(OFFLINE); }
  }, [bid]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (m, key) => {
    if (busy || key === 'sell') return;                       // everyone may always sell
    setBusy(true); setError(null);
    const now = key in m.permissions ? m.permissions[key] : !!(m.stock_access || {})[key];
    try {
      const saved = await businessTeamUpdate(bid, m.business_user_id, { [key]: !now });
      setMembers((list) => list.map((x) => (x.business_user_id === saved.business_user_id ? saved : x)));
    } catch (e) { setError('That change was not saved. Check your internet connection and try again.'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>My Team</Title>
      <Sub>Everyone can Sell. Switch on what else each person needs. Reports are yours alone.</Sub>
      {error ? <Banner tone="red" text={error} /> : null}
      {error && !members ? <Btn label="Try again" kind="ghost" onPress={load} /> : null}
      {members && !members.length ? <Empty>No Sales/Service Persons yet. Smart Bizna support can add them.</Empty> : null}
      {!members && !error ? <Hint>Loading…</Hint> : null}
      {(members || []).map((m) => (
        <Card key={m.business_user_id}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: C.ink, marginBottom: 4 }}>{m.full_name}</Text>
          {TEAM_ROLES.map(([key, label]) => (
            <Tick key={key} label={label} who={m.full_name} on={key === 'sell' || !!m.permissions[key]} note={key === 'sell' ? ' (always on)' : ''} disabled={busy || key === 'sell'} onPress={() => toggle(m, key)} />
          ))}
          {hasItemList(profile) ? <Tick label="Items and Stock" who={m.full_name} on={!!(m.stock_access || {}).items_stock} disabled={busy} onPress={() => toggle(m, 'items_stock')} /> : null}
          {hasItemList(profile) && (m.stock_access || {}).items_stock ? (
            <View style={{ marginLeft: 30 }}>
              {STOCK_MENU_CHOICES.map(([key, label]) => <Tick key={key} label={label} who={m.full_name} on={!!m.stock_access[key]} disabled={busy} onPress={() => toggle(m, key)} />)}
            </View>
          ) : null}
          {EXTRA_ACCESS_CHOICES.map(([key, label]) => <Tick key={key} label={label} who={m.full_name} on={!!(m.stock_access || {})[key]} disabled={busy} onPress={() => toggle(m, key)} />)}
        </Card>
      ))}
    </Screen>
  );
}

const Tick = ({ label, who, on, note = '', disabled, onPress }) => (
  <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={`${label} for ${who}`}
    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
    <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? C.green : C.line, backgroundColor: on ? C.green : C.white, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
      {on ? <Text style={{ color: C.white, fontWeight: '800' }}>✓</Text> : null}
    </View>
    <Text style={{ color: C.ink }}>{label}{note}</Text>
  </TouchableOpacity>
);
