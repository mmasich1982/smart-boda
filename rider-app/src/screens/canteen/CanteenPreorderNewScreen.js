// rider-app/src/screens/canteen/CanteenPreorderNewScreen.js
// SMART BIZNA RELEASE 5.0: create a PRE-ORDER (needs can_preorder; ONLINE ONLY). Student, "ordered by" name (who placed the order), pickup day and items.
// POST /canteen/preorders holds the wallet amount and answers the collection number.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Screen, BackLink, Title, Field, Btn, Banner, Card, Row, Hint } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT, errMsg } from '../../hooks/useCanteenText';
import { useSubmit } from '../../hooks/useSubmit';
import { BrandBar, OfflineNote, ListRow, PageNav } from '../../components/canteen/CanteenUI';
import StudentPicker from '../../components/canteen/StudentPicker';
import CartPanel from '../../components/canteen/CartPanel';
import { cartAdd, cartRemove, cartTotal, toSaleLines, localSearch, todayEat } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

export default function CanteenPreorderNewScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const [student, setStudent] = useState(null);
  const [by, setBy] = useState('');
  const [day, setDay] = useState(todayEat(Date.now() + 86400000));
  const [lines, setLines] = useState([]);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [made, setMade] = useState(null);
  const [problem, setProblem] = useState(null);
  const sub = useSubmit('preorder');
  const found = c.boot ? localSearch(c.boot, { q, page, page_size: 6 }) : { items: [], pages: 1 };

  const submit = async () => {
    setProblem(null);
    if (!student) return setProblem(t('err.STUDENT_REQUIRED'));
    if (by.trim().length < 2) return setProblem(t('pre.need_by'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < todayEat()) return setProblem(t('pre.need_day'));
    if (!lines.length) return setProblem(t('sale.cart_empty'));
    const r = await sub.run((client_id) => c.client.post('/preorders', { client_id, outlet_id: c.outlet.id, student_id: student.id, ordered_by_name: by.trim(), pickup_day: day, lines: toSaleLines(lines) }));
    if (r) { setMade({ ...r, student: student.full_name }); setLines([]); setStudent(null); setBy(''); }
  };

  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenPreorders')} label={`← ${t('common.back')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={t('pre.new')} sub={c.outlet ? c.outlet.name : ''} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      {made ? <Card><Banner tone="green" text={t('pre.created')} /><Row k={t('pre.collection_no')} v={String(made.collection_no)} bold /><Row k={t('sale.total')} v={kes(made.total)} />{made.balance_after != null ? <Row k={t('wallet.balance_after')} v={kes(made.balance_after)} /> : null}</Card> : null}
      <StudentPicker client={c.client} value={student} onChange={setStudent} online={c.online} t={t} />
      <Field label={t('pre.ordered_by')} value={by} onChangeText={setBy} maxLength={80} />
      <Field label={t('pre.pickup_day')} value={day} onChangeText={setDay} placeholder="YYYY-MM-DD" maxLength={10} />
      <Field value={q} onChangeText={(v) => { setQ(v); setPage(1); }} placeholder={t('sale.search_ph')} autoCapitalize="none" />
      <Card>
        {found.items.map((i) => <ListRow key={i.item_id} title={i.name} sub={kes(i.price)} right="＋" onPress={() => setLines((l) => cartAdd(l, i))} />)}
        {!found.items.length ? <Hint>{t('sale.no_items')}</Hint> : null}
      </Card>
      <PageNav page={page} pages={found.pages} onChange={setPage} t={t} />
      <CartPanel lines={lines} t={t} onInc={(l) => setLines(cartAdd(lines, l))} onDec={(l) => setLines(cartAdd(lines, l, -1))} onRemove={(l) => setLines(cartRemove(lines, l.item_id))} />
      {problem ? <Banner tone="red" text={problem} /> : null}
      {sub.error ? <Banner tone="red" text={errMsg(t, sub.error)} /> : null}
      <Btn label={sub.busy ? t('common.wait') : `${t('pre.submit')} ${lines.length ? kes(cartTotal(lines)) : ''}`} onPress={submit} disabled={sub.busy || !c.online} />
    </Screen>
  );
}
