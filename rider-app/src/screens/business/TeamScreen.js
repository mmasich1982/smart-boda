// rider-app/src/screens/business/TeamScreen.js
// SMART BIZNA RELEASE 5.5 build 2 (Owner only): TEAM. What each Sales/Service Person may do. The Smart Bizna Administrator can set the same ticks; the latest
// change wins. Needs the internet. Each tick is saved by itself, and only that tick is sent, so it never undoes a change made elsewhere.
// A Sales/Service Person sees buying prices only with one of the four stock permissions (the server enforces this).
import React, { useCallback, useEffect, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Screen, BackLink, Title, Sub, Card, Hint, Banner, Btn, Empty, C } from './BizUI';
import { useBusinessProfile } from '../../hooks/useBusiness';
import { businessTeam, businessTeamUpdate } from '../../api/businessClient';
import { TEAM_ROLES } from '../../utils/saleModes';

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
    try {
      const saved = await businessTeamUpdate(bid, m.business_user_id, { [key]: !m.permissions[key] });
      setMembers((list) => list.map((x) => (x.business_user_id === saved.business_user_id ? saved : x)));
    } catch (e) { setError('That change was not saved. Check your internet connection and try again.'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} />
      <Title>My Team</Title>
      <Sub>Everyone can Sell. Tick Business Purchases or Business Expenses for those who need them. Items, stock and reports are yours alone.</Sub>
      {error ? <Banner tone="red" text={error} /> : null}
      {error && !members ? <Btn label="Try again" kind="ghost" onPress={load} /> : null}
      {members && !members.length ? <Empty>No Sales/Service Persons yet. Smart Bizna support can add them.</Empty> : null}
      {!members && !error ? <Hint>Loading…</Hint> : null}
      {(members || []).map((m) => (
        <Card key={m.business_user_id}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: C.ink, marginBottom: 4 }}>{m.full_name}</Text>
          {TEAM_ROLES.map(([key, label]) => {
            const on = key === 'sell' || !!m.permissions[key];
            return (
              <TouchableOpacity key={key} onPress={() => toggle(m, key)} disabled={busy || key === 'sell'} accessibilityRole="switch" accessibilityState={{ checked: on }}
                accessibilityLabel={`${label} for ${m.full_name}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: on ? C.green : C.line, backgroundColor: on ? C.green : C.white, alignItems: 'center', justifyContent: 'center', marginRight: 10 }}>
                  {on ? <Text style={{ color: C.white, fontWeight: '800' }}>✓</Text> : null}
                </View>
                <Text style={{ color: C.ink }}>{label}{key === 'sell' ? ' (always on)' : ''}</Text>
              </TouchableOpacity>
            );
          })}
        </Card>
      ))}
    </Screen>
  );
}
