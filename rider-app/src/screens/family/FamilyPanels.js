// rider-app/src/screens/family/FamilyPanels.js
// SMART BIZNA RELEASE 5.0: panels the Parent app and the Student app share: wallet ledger, payments (top-ups), pre-orders, loyalty, alerts. Everything here is VIEW ONLY except two things
// the Student app switches on itself: onCancel on the pre-order list (cancel a held pre-order) and onRead on alerts (the Parent app marks an alert read).
// Each panel loads its own data from the client it is given (/parent/v1 or /student/v1) and has loading, empty and error states. Shapes follow backend/app/services/canteen_parent.py.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Row, Hint, Badge, Btn, Banner, C } from '../business/BizUI';
import { useLoad } from '../../hooks/useCanteen';
import { errMsg } from '../../hooks/useCanteenText';
import { LoadState, ListRow } from '../../components/canteen/CanteenUI';
import { asList } from '../../utils/canteenRules';
import { hasKey } from '../../i18n/canteenStrings';
import { kes, fmtDateTime } from '../../utils/businessFormat';

const when = (r) => { const v = r.at || r.created_at || r.date || r.time; try { return v ? fmtDateTime(v) : ''; } catch { return String(v || ''); } };
const words = (s) => String(s || '').toLowerCase().replace(/_/g, ' ');

/** A label for a server code (wallet kind, loyalty kind, status): the translated word when there is one, else the code in plain lower case. */
export const codeLabel = (t, group, code) => (code && hasKey(`${group}.${code}`) ? t(`${group}.${code}`) : words(code));

/**
 * Paged list loader. The server pages are numbered from 1 and hold `size` rows; a page with fewer rows is the last one.
 * pick(data) turns the first answer into an array. Returns { res, rows, data, canMore, loadMore, busy, moreError }.
 */
export function usePages(client, path, pick, size) {
  const fresh = { rows: [], page: 1, last: null, busy: false, error: null };
  const [more, setMore] = useState(fresh);
  const res = useLoad(async () => { setMore(fresh); return client.get(path, { page: 1 }); }, [client, path]);   // eslint-disable-line react-hooks/exhaustive-deps
  const first = res.data ? pick(res.data) : null;
  const rows = first ? first.concat(more.rows) : null;
  const lastCount = more.page === 1 ? (first ? first.length : 0) : more.last;
  const loadMore = async () => {
    setMore((m) => ({ ...m, busy: true, error: null }));
    try {
      const r = pick(await client.get(path, { page: more.page + 1 }));
      setMore((m) => ({ rows: m.rows.concat(r), page: m.page + 1, last: r.length, busy: false, error: null }));
    } catch (e) { setMore((m) => ({ ...m, busy: false, error: e })); }
  };
  return { res, rows, data: res.data, canMore: !!first && lastCount >= size, loadMore, busy: more.busy, moreError: more.error };
}

/** The "More" button under a paged list (with its own error line when the next page could not be loaded). */
export function MoreButton({ pg, t }) {
  if (!pg.canMore && !pg.moreError) return null;
  return (
    <View>
      {pg.moreError ? <Banner tone="red" text={errMsg(t, pg.moreError)} /> : null}
      {pg.canMore ? <Btn label={pg.busy ? t('common.wait') : t('common.more')} kind="ghost" onPress={pg.loadMore} disabled={pg.busy} /> : null}
    </View>
  );
}

/** Wallet ledger rows (also used for top-up payments): kind, amount, balance after, receipt number, received from, handed over by. */
export function LedgerList({ rows, t }) {
  return (
    <View>
      {rows.map((r, i) => (
        <Card key={r.txn_id || r.id || `${r.receipt_no}-${i}`}>
          <Row k={r.kind ? codeLabel(t, 'wkind', r.kind) : t('wallet.entry')} v={r.amount != null ? kes(r.amount) : ''} bold color={Number(r.amount) < 0 ? C.red : C.green} />
          <Hint>{when(r)}</Hint>
          {r.balance_after != null ? <Hint>{t('wallet.balance_after')}: {kes(r.balance_after)}</Hint> : null}
          {r.receipt_no ? <Hint>{t('receipt.number')}: {r.receipt_no}</Hint> : null}
          {r.received_from ? <Hint>{t('topup.from')}: {r.received_from}</Hint> : null}
          {r.handed_over_by ? <Hint>{t('topup.by')}: {r.handed_over_by}</Hint> : null}
          {r.note ? <Hint>{r.note}</Hint> : null}
        </Card>
      ))}
    </View>
  );
}

/** Parent: GET /children/{id}/wallet is a list. Student: GET /wallet is {balance, held, txns}. */
export function WalletPanel({ client, path, t }) {
  const pg = usePages(client, path, (d) => asList(d && d.txns ? d.txns : d), 50);
  const d = pg.data;
  const head = d && !Array.isArray(d) && d.balance != null ? d : null;
  return (
    <LoadState loading={pg.res.loading} error={pg.res.error} t={t} onRetry={pg.res.reload} hasData={!!d} empty={!!d && !pg.rows.length && !head} emptyText={t('fam.no_wallet')}>
      {head ? <Card><Row k={t('wallet.balance')} v={kes(head.balance)} bold color={C.green} />{head.held != null ? <Row k={t('wallet.held')} v={kes(head.held)} /> : null}</Card> : null}
      {d && !pg.rows.length && head ? <Hint>{t('fam.no_wallet')}</Hint> : null}
      <LedgerList rows={pg.rows || []} t={t} />
      <MoreButton pg={pg} t={t} />
    </LoadState>
  );
}

/** Top-ups with their receipt numbers (GET /children/{id}/payments). */
export function PaymentsPanel({ client, path, t }) {
  const pg = usePages(client, path, (d) => asList(d), 50);
  return (
    <LoadState loading={pg.res.loading} error={pg.res.error} t={t} onRetry={pg.res.reload} hasData={!!pg.data} empty={!!pg.rows && !pg.rows.length} emptyText={t('family.no_payments')}>
      <LedgerList rows={pg.rows || []} t={t} />
      <MoreButton pg={pg} t={t} />
    </LoadState>
  );
}

/** Pre-orders list. Read only unless onCancel is given (the Student app may cancel a HELD one before collection). */
export function PreorderList({ rows, t, onCancel, busy }) {
  return (
    <View>
      {rows.map((p) => {
        const status = String(p.status || '').toUpperCase();
        const id = p.preorder_id || p.id;
        return (
          <Card key={id || p.collection_no}>
            <Row k={`${t('pre.collection_no')} ${p.collection_no || ''}`} v={kes(p.total)} bold />
            <Hint>{t('pre.pickup_day')}: {p.pickup_day || ''}{p.ordered_by ? ` · ${t('pre.ordered_by')}: ${p.ordered_by}` : ''}</Hint>
            {(p.items || p.lines || []).map((l, i) => <Hint key={`${l.item_id || l.name}-${i}`}>{l.name || l.item_name} × {l.qty}{l.unit_price != null ? ` · ${kes(l.unit_price)}` : ''}</Hint>)}
            <Badge text={status === 'HELD' && p.accepted !== undefined ? (p.accepted ? 'Accepted' : 'Requested') : codeLabel(t, 'pstatus', status)} tone={status === 'HELD' ? 'amber' : status === 'COLLECTED' ? 'green' : 'soft'} />
            {onCancel && status === 'HELD' ? <Btn label={t('fam.cancel_preorder')} kind="ghost" small onPress={() => onCancel(p)} disabled={busy} style={{ marginTop: 8 }} /> : null}
          </Card>
        );
      })}
    </View>
  );
}

/** View only list of a child's pre-orders (the Parent app has no way to place or cancel one). */
export function PreordersPanel({ client, path, t }) {
  const res = useLoad(async () => asList(await client.get(path)), [client, path]);
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('fam.no_preorders')}>
      <Hint>{t('family.view_only')}</Hint>
      <PreorderList rows={res.data || []} t={t} />
    </LoadState>
  );
}

/** Points, their value, the rule text and the history (GET .../loyalty: {points, value, rule, history:[{at,kind,points,expires_at}]}). */
export function LoyaltyPanel({ client, path, t }) {
  const res = useLoad(async () => client.get(path), [client, path]);
  const d = res.data;
  const entries = asList(d && d.history);
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!d} empty={!!d && d.points == null && !entries.length}>
      {d ? (
        <Card>
          <Row k={t('wallet.points')} v={String(d.points != null ? d.points : 0)} bold />
          {d.value != null ? <Row k={t('loyalty.points_value')} v={kes(d.value)} /> : null}
          {d.rule ? <Hint>{d.rule}</Hint> : null}
        </Card>
      ) : null}
      {d ? <Text style={{ fontWeight: '800', color: C.ink, marginBottom: 4 }}>{t('loyalty.history')}</Text> : null}
      {d && !entries.length ? <Hint>{t('loyalty.no_history')}</Hint> : null}
      {entries.map((e, i) => (
        <ListRow key={`${e.at}-${i}`} title={codeLabel(t, 'lkind', e.kind)} sub={`${when(e)}${e.expires_at ? ` · ${t('loyalty.expires')} ${when({ at: e.expires_at }).slice(0, 11)}` : ''}`}
          right={e.points != null ? `${Number(e.points) > 0 ? '+' : ''}${e.points}` : null} tone={Number(e.points) < 0 ? 'red' : 'green'} />
      ))}
    </LoadState>
  );
}

/** Alerts. onRead(alert) is given only by the Parent app (POST /alerts/{id}/read); the Student API has no such call, so students just read them. */
export function AlertsPanel({ client, t, onRead }) {
  const pg = usePages(client, '/alerts', (d) => asList(d), 50);
  const [readIds, setReadIds] = useState({});
  const [err, setErr] = useState(null);
  const mark = async (a) => {
    setErr(null);
    try { await onRead(a); setReadIds((m) => ({ ...m, [a.id]: true })); } catch (e) { setErr(e); }
  };
  return (
    <LoadState loading={pg.res.loading} error={pg.res.error} t={t} onRetry={pg.res.reload} hasData={!!pg.data} empty={!!pg.rows && !pg.rows.length} emptyText={t('family.no_alerts')}>
      {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
      {(pg.rows || []).map((a, i) => {
        const isRead = !!a.read || !!readIds[a.id];
        return (
          <Card key={a.id || i} style={isRead ? undefined : { borderLeftWidth: 4, borderLeftColor: C.orange }}>
            <Text style={{ fontWeight: '700', color: C.ink }}>{a.title || a.template || ''}</Text>
            <Text style={{ color: C.ink }}>{a.body || a.message || a.text || ''}</Text>
            <Hint>{when(a)}</Hint>
            {isRead ? <Badge text={t('fam.alert_read')} tone="soft" /> : (onRead && a.id ? <Btn label={t('fam.mark_read')} kind="ghost" small onPress={() => mark(a)} style={{ marginTop: 8 }} /> : <Badge text={t('fam.alert_new')} tone="orange" />)}
          </Card>
        );
      })}
      <MoreButton pg={pg} t={t} />
    </LoadState>
  );
}
