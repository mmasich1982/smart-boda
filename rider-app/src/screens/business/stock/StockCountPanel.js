// rider-app/src/screens/business/stock/StockCountPanel.js
// SMART BIZNA RELEASE 5.5 build 2 step 4d (Business Owner only): STOCK COUNT. Walk the shelf, type what is there, see the difference at once, save them all together.
// Only the boxes filled in are counted; every count is kept in the stock history and in the count variance report.
import React, { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { Card, Chips, Field, Btn, Banner, Empty, Hint, Pager, s, C } from '../BizUI';
import useItemPhotos from '../../../hooks/useItemPhotos';
import store, { BusinessRuleError } from '../../../offline/businessRepository';
import { isService, qtyText } from '../../../offline/stockEngine';
import { eatDateString } from '../../../offline/businessReportUtils';

const PER = 10;

export default function StockCountPanel({ items, onSaved, approval = false }) {
  const [typed, setTyped] = useState({}), [q, setQ] = useState(''), [show, setShow] = useState('ALL'), [page, setPage] = useState(1);
  const [result, setResult] = useState(null), [busy, setBusy] = useState(false);
  const today = eatDateString(Date.now());
  const countable = items.filter((i) => !isService(i));
  const countedToday = (i) => !!i.counted_at && eatDateString(Date.parse(i.counted_at)) === today;
  const found = countable.filter((i) => (show === 'ALL' || !countedToday(i)) && i.name.toLowerCase().includes(q.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(found.length / PER));
  const at = Math.min(page, pages);
  const shown = found.slice((at - 1) * PER, at * PER);
  const photos = useItemPhotos(shown);
  const filled = countable.filter((i) => String(typed[i.id] || '').trim() !== '');

  const save = async () => {
    if (busy || !filled.length) return;
    setBusy(true); setResult(null);
    const left = { ...typed };
    const failed = [];
    let saved = 0;
    for (const i of filled) {
      try { await store.countStock(i.id, { qty: String(typed[i.id]).replace(',', '.') }); delete left[i.id]; saved += 1; } catch (e) { failed.push(`${i.name}: ${e instanceof BusinessRuleError ? e.message : 'not saved'}`); }
    }
    setTyped(left); setResult({ saved, failed });
    await onSaved();
    setBusy(false);
  };

  if (!countable.length) return <Empty>There are no items to count yet.</Empty>;
  return (
    <View>
      <Hint>Type what is on the shelf. Items left blank are not changed.</Hint>
      <Text style={[s.label, { marginTop: 8 }]}>Counted today: {countable.filter(countedToday).length} of {countable.length}</Text>
      <Chips tabs={[{ key: 'ALL', label: 'All items' }, { key: 'LEFT', label: 'Not counted today' }]} value={show} onChange={(v) => { setShow(v); setPage(1); }} />
      <Field placeholder="Search items" accessibilityLabel="Search items to count" value={q} onChangeText={(v) => { setQ(v); setPage(1); }} />
      {shown.map((i) => {
        const raw = String(typed[i.id] || '').replace(',', '.').trim();
        const diff = raw !== '' && Number.isFinite(Number(raw)) ? Math.round(Number(raw) * 1000) - i.qty_m : null;
        return (
          <Card key={i.id} style={{ flexDirection: 'row', alignItems: 'center', padding: 10 }}>
            {photos[i.photo] ? <Image source={{ uri: photos[i.photo] }} style={{ width: 44, height: 44, borderRadius: 8, marginRight: 10 }} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: C.ink }}>{i.name}</Text>
              <Text style={{ color: C.soft, fontSize: 12.5 }}>On record: {qtyText(i.qty_m)}{i.counted_at ? ` · last counted ${eatDateString(Date.parse(i.counted_at))}` : ''}</Text>
              {diff !== null ? <Text style={{ fontSize: 12.5, fontWeight: '800', color: diff === 0 ? C.green : C.red }}>{diff === 0 ? 'Matches' : `${diff > 0 ? '+' : ''}${qtyText(diff)} ${diff > 0 ? 'more' : 'missing'}`}</Text> : null}
            </View>
            <View style={{ width: 90 }}>
              <Field accessibilityLabel={`Counted ${i.name}`} placeholder="Counted" keyboardType="decimal-pad" value={typed[i.id] || ''} onChangeText={(v) => setTyped((x) => ({ ...x, [i.id]: v }))} />
            </View>
          </Card>
        );
      })}
      {!shown.length ? <Empty>{show === 'LEFT' && !q ? 'Everything has been counted today.' : 'No item matches.'}</Empty> : null}
      {pages > 1 ? <Pager page={at} pages={pages} from={(at - 1) * PER + 1} to={(at - 1) * PER + shown.length} total={found.length} onChange={setPage} /> : null}
      {result && result.saved ? <Banner tone="green" text={`${result.saved} count${result.saved === 1 ? '' : 's'} saved.${approval ? ' The Business Owner will approve them before the stock changes.' : ''}`} /> : null}
      {result && result.failed.length ? <Banner tone="red" text={result.failed.join('\n')} /> : null}
      <Btn label={filled.length ? `Save ${filled.length} count${filled.length === 1 ? '' : 's'}` : 'Save counts'} onPress={save} disabled={busy || !filled.length} />
    </View>
  );
}
