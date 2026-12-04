// rider-app/src/screens/student/StudentPreorderScreen.js
// SMART BIZNA RELEASE 5.0: the Pre-Order builder. Outlet (the student's own canteen, as named by the menu answer), pickup day (today and the next 6 days), the cart, and
// POST /student/v1/preorders {client_id, outlet_id, pickup_day, lines:[{item_id, qty}]}. The wallet amount is held at once, so this works ONLY online. The client_id stays the same
// when a try fails, so pressing the button again can never place the order twice.
import React, { useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Row, Hint, Btn, Banner, Empty, C } from '../business/BizUI';
import { ChoiceChips, Loading } from '../../components/canteen/CanteenUI';
import { useLoad, useOnline } from '../../hooks/useCanteen';
import { errMsg } from '../../hooks/useCanteenText';
import { cartAdd, cartRemove, cartTotal, lineAmount, todayEat, toSaleLines } from '../../utils/canteenRules';
import { kes } from '../../utils/businessFormat';

const newClientId = () => `stu-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** The next 7 days as [{key:'YYYY-MM-DD', label}] starting today (East Africa Time). */
export function pickupDays(lang, nowMs = Date.now()) {
  const [y, m, d] = todayEat(nowMs).split('-').map(Number);
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    let label = dt.toISOString().slice(5, 10);
    try { label = dt.toLocaleDateString(lang === 'sw' ? 'sw-KE' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); } catch { /* keep the plain date */ }
    out.push({ key: dt.toISOString().slice(0, 10), label });
  }
  return out;
}

export default function StudentPreorderScreen({ client, me, cart, setCart, outletId, onPlaced, onMenu, lang, t }) {
  const online = useOnline();
  const days = pickupDays(lang);
  const [day, setDay] = useState(days[0].key);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const cid = useRef(newClientId());
  const outletRes = useLoad(async () => (outletId ? { outlet_id: outletId } : client.get('/menu', { page: 1 })), [client, outletId]);
  const outlet = outletRes.data && outletRes.data.outlet_id;
  const total = cartTotal(cart);
  const available = me ? Number(me.available != null ? me.available : Number(me.balance || 0) - Number(me.held || 0)) : null;
  const short = available != null && total > available;
  const change = (l, by) => setCart((c) => cartAdd(c, { item_id: l.item_id, name: l.name, price: l.price, qty: null }, by));

  const place = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await client.post('/preorders', { client_id: cid.current, outlet_id: outlet, pickup_day: day, lines: toSaleLines(cart) });
      cid.current = newClientId();
      setCart([]);
      onPlaced(r);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  if (!cart.length) {
    return (<View><Empty>{t('student.cart_empty')}</Empty><Btn label={t('student.t_menu')} onPress={onMenu} /></View>);
  }
  return (
    <View>
      <Hint>{t('student.preorder_note')}</Hint>
      <Card>
        <Row k={t('student.outlet')} v={t('student.my_canteen')} />
        <Hint>{me && me.school ? me.school : ''}</Hint>
      </Card>
      <ChoiceChips label={t('pre.day')} options={days} value={day} onChange={setDay} />
      <Text style={{ fontWeight: '800', color: C.ink, marginBottom: 6 }}>{t('sale.cart')}</Text>
      {cart.map((l) => (
        <Card key={l.item_id}>
          <Row k={l.name} v={kes(lineAmount(l))} bold />
          <Hint>{kes(l.price)} × {l.qty}</Hint>
          <View style={{ flexDirection: 'row', marginTop: 8 }}>
            <Btn label="−" kind="ghost" small onPress={() => change(l, -1)} style={{ marginRight: 8, minWidth: 44 }} />
            <Btn label="+" kind="ghost" small onPress={() => change(l, 1)} style={{ marginRight: 8, minWidth: 44 }} />
            <Btn label={t('common.remove')} kind="ghost" small onPress={() => setCart((c) => cartRemove(c, l.item_id))} />
          </View>
        </Card>
      ))}
      <Card>
        <Row k={t('sale.total')} v={kes(total)} bold />
        {available != null ? <Row k={t('fam.available')} v={kes(available)} /> : null}
      </Card>
      {short ? <Banner tone="amber" text={t('student.not_enough')} /> : null}
      {online ? null : <Banner tone="amber" text={t('fam.offline_student')} />}
      {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
      {outletRes.loading ? <Loading text={t('common.loading')} /> : null}
      {outletRes.error ? <Banner tone="red" text={errMsg(t, outletRes.error)} /> : null}
      <Btn label={busy ? t('common.wait') : t('pre.submit')} onPress={place} disabled={busy || !online || !outlet || short} />
      <Btn label={t('student.add_more')} kind="ghost" onPress={onMenu} disabled={busy} />
    </View>
  );
}
