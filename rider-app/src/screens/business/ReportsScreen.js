// rider-app/src/screens/business/ReportsScreen.js
// SMART BIZNA RELEASE 5.5 build 2: REPORTS, for the Business Owner only, for every type of business. Every report is worked out on this phone (offline/reports.js),
// so it opens without internet and puts no work on the server. It covers the months the phone keeps. A school canteen's records are brought up to date when online.
import React, { useEffect, useMemo, useState } from 'react';
import { Text, TouchableOpacity } from 'react-native';
import { Screen, BackLink, Title, Sub, Hint, Card, Tabs, Section, Field, Btn, Empty, C } from './BizUI';
import DataTable from '../../components/canteen/DataTable';
import store from '../../offline/businessRepository';
import { useBizData, useBusinessProfile } from '../../hooks/useBusiness';
import { reportsFor, buildReport, searchReport } from '../../offline/reports';
import { createCanteenRecords } from '../../offline/canteenRecords';
import { makeStaffClient } from '../../offline/canteenClient';
import indexedDbAdapter from '../../offline/adapters/indexedDbAdapter';
import { eatDateString } from '../../offline/businessReportUtils';
import { hasItemList } from '../../utils/saleModes';

const kv = { get: (k) => indexedDbAdapter.kvGet(k), set: (k, v) => indexedDbAdapter.kvSet(k, v) };
const DAY = 86400000;
const Row = ({ k, v, onPress }) => (
  <TouchableOpacity onPress={onPress} accessibilityRole="button" style={{ flexDirection: 'row', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: C.line }}>
    <Text style={{ flex: 1, fontSize: 15, fontWeight: '700', color: C.ink }}>{k}</Text><Text style={{ color: C.soft }}>{v}</Text>
  </TouchableOpacity>
);

export const PERIODS = [{ key: 'today', label: 'Today' }, { key: 'week', label: '7 days' }, { key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' }, { key: 'all', label: 'All kept' }];
export function periodRange(key, nowMs = Date.now()) {
  const today = eatDateString(nowMs);
  if (key === 'today') return [today, today];
  if (key === 'week') return [eatDateString(nowMs - 6 * DAY), today];
  if (key === 'month') return [`${today.slice(0, 7)}-01`, today];
  if (key === 'last') {
    const end = new Date(Date.parse(`${today.slice(0, 7)}-01`) - DAY).toISOString().slice(0, 10);
    return [`${end.slice(0, 7)}-01`, end];
  }
  return ['2000-01-01', today];                       // the store cuts this to what the phone keeps
}

export default function ReportsScreen({ navigation }) {
  const { profile } = useBusinessProfile();
  const bid = profile && profile.business_id;
  const isOwner = !!profile && profile.role === 'OWNER';
  const canteen = !!profile && profile.business_type_code === 'school_canteen';
  const [open, setOpen] = useState(null);
  const [period, setPeriod] = useState('month');
  const [search, setSearch] = useState('');
  const [records, setRecords] = useState(null);
  const [note, setNote] = useState('');

  const keeper = useMemo(() => (canteen && isOwner && bid ? createCanteenRecords({ kv, client: makeStaffClient(bid), businessId: bid }) : null), [canteen, isOwner, bid]);
  const update = async () => {
    if (!keeper) return;
    setNote('Updating canteen records…');
    try { setRecords(await keeper.refresh()); setNote(''); }
    catch { setNote('No internet: showing the canteen records this phone already holds.'); }
  };
  useEffect(() => {
    let on = true;
    if (keeper) keeper.load().then((r) => { if (on) setRecords(r); }).then(update);
    return () => { on = false; };
  }, [keeper]);                                                                        // eslint-disable-line react-hooks/exhaustive-deps

  const [from, to] = periodRange(period);
  const { data } = useBizData(() => (isOwner ? store.reportData(from, to) : Promise.resolve(null)), [bid, from, to, isOwner]);

  if (profile && !isOwner) {
    return (<Screen><BackLink onPress={() => navigation.navigate('BusinessHome')} /><Title>Reports</Title><Empty>Reports are for the Business Owner only.</Empty></Screen>);
  }
  const list = reportsFor({ canteen, items: hasItemList(profile) });
  const def = list.find((x) => x.id === open);

  if (!def) {
    const groups = [...new Set(list.map((x) => x.group))];
    return (
      <Screen>
        <BackLink onPress={() => navigation.navigate('BusinessHome')} />
        <Title>Reports</Title>
        <Sub>Worked out on this phone. They open without internet.</Sub>
        {note ? <Hint>{note}</Hint> : null}
        {keeper ? <Btn label="Update canteen records" kind="ghost" small onPress={update} /> : null}
        {groups.map((g) => (
          <React.Fragment key={g}>
            <Section>{g}</Section>
            <Card>{list.filter((x) => x.group === g).map((x) => <Row key={x.id} k={x.title} v="›" onPress={() => { setSearch(''); setOpen(x.id); }} />)}</Card>
          </React.Fragment>
        ))}
      </Screen>
    );
  }

  let result = null;
  if (data && (!canteen || records)) {
    const outlets = (records && records.outlets) || [];
    const named = outlets.length > 1 ? data.items.map((i) => { const o = outlets.find((x) => x.id === i.outlet_id); return o ? { ...i, name: `${i.name} (${o.name})` } : i; }) : data.items;
    result = searchReport(buildReport(def.id, { ...data, items: named, canteen: records }), search);
  }
  return (
    <Screen>
      <BackLink keep label="← Reports" onPress={() => setOpen(null)} />
      <Title>{def.title}</Title>
      {def.dated ? <Tabs tabs={PERIODS} value={period} onChange={setPeriod} /> : <Hint>As it stands now.</Hint>}
      {data && def.dated ? <Hint>{data.from} to {data.to}. This phone keeps records from {data.earliest}.</Hint> : null}
      {data && data.unsent ? <Hint>{data.unsent} stock change(s) on this phone are not sent yet.</Hint> : null}
      {canteen && records ? <Hint>{records.fetched_at ? `Canteen records as of ${new Date(records.fetched_at).toLocaleString()}.` : 'Canteen records have not reached this phone yet.'}</Hint> : null}
      <Field label="Search" value={search} onChangeText={setSearch} placeholder="Type a name, item or receipt number" />
      {!result ? <Hint>Working it out…</Hint> : (
        <>
          {result.note ? <Hint>{result.note}</Hint> : null}
          {result.rows.length ? <Card><DataTable key={`${def.id}${period}${search}`} columns={result.columns} rows={result.rows} totals={result.totals} /></Card> : <Empty>Nothing to show for this report.</Empty>}
        </>
      )}
    </Screen>
  );
}
