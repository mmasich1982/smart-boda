// rider-app/src/screens/family/ParentPanels.js
// SMART BIZNA RELEASE 5.0: the Parent app panels for ONE child (VIEW ONLY): purchases with items and "Query this transaction", limits and blocked items (read only, "Set by the
// school"), statement PDF (open or download, with the bearer token), and the parent's queries. Wallet ledger, payments, pre-orders, loyalty and alerts come from FamilyPanels.js.
// The Student app reuses PurchasesPanel with path="/purchases" and canQuery={false}.
import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { Card, Row, Hint, Btn, Banner, Field, Badge, Tabs, C } from '../business/BizUI';
import { useLoad } from '../../hooks/useCanteen';
import { errMsg } from '../../hooks/useCanteenText';
import { LoadState } from '../../components/canteen/CanteenUI';
import { asList, periodDays } from '../../utils/canteenRules';
import { kes, fmtDateTime } from '../../utils/businessFormat';
import { saveBlob, canSaveFile } from '../../utils/canteenDownload';
import { usePages, MoreButton, codeLabel } from './FamilyPanels';

function QueryForm({ client, child, purchase, t, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const send = async () => {
    setBusy(true); setErr(null);
    try { await client.post('/queries', { student_id: child.student_id, ref_type: 'SALE', ref_id: purchase.sale_id, message: text.trim() }); onDone(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <View style={{ marginTop: 8 }}>
      <Field label={t('parent.query_what')} value={text} onChangeText={setText} multiline maxLength={300} />
      {err ? <Banner tone="red" text={errMsg(t, err)} /> : null}
      <View style={{ flexDirection: 'row' }}>
        <Btn label={busy ? t('common.wait') : t('parent.query_send')} small onPress={send} disabled={busy || text.trim().length < 3} style={{ marginRight: 8 }} />
        <Btn label={t('common.cancel')} kind="ghost" small onPress={() => onDone(true)} disabled={busy} />
      </View>
    </View>
  );
}

/** Purchases: items, quantity, price, receipt number, date, outlet. canQuery adds "Query this transaction" (the Parent app only). */
export function PurchasesPanel({ client, child, t, path, canQuery = true }) {
  const [asking, setAsking] = useState(null);
  const [sent, setSent] = useState(null);
  const pg = usePages(client, path || `/children/${child.student_id}/purchases`, (d) => asList(d), 30);
  return (
    <LoadState loading={pg.res.loading} error={pg.res.error} t={t} onRetry={pg.res.reload} hasData={!!pg.data} empty={!!pg.rows && !pg.rows.length} emptyText={t('family.no_purchases')}>
      {sent ? <Banner tone="green" text={t('parent.query_sent')} /> : null}
      {(pg.rows || []).map((p) => (
        <Card key={p.sale_id}>
          <Row k={`${t('receipt.number')} ${p.receipt_no || ''}`} v={kes(p.total)} bold />
          <Hint>{fmtDateTime(p.at)}{p.outlet ? ` · ${p.outlet}` : ''}</Hint>
          {(p.items || []).map((i, n) => <Hint key={n}>{i.name} × {i.qty} · {kes(i.price)}</Hint>)}
          {p.points ? <Hint>{t('receipt.points')}: {p.points}</Hint> : null}
          {canQuery && child ? (asking === p.sale_id
            ? <QueryForm client={client} child={child} purchase={p} t={t} onDone={(cancelled) => { setAsking(null); if (!cancelled) setSent(p.sale_id); }} />
            : <Btn label={t('parent.query_this')} kind="ghost" small style={{ marginTop: 8 }} onPress={() => { setAsking(p.sale_id); setSent(null); }} />) : null}
        </Card>
      ))}
      <MoreButton pg={pg} t={t} />
    </LoadState>
  );
}

/** Read-only limits and blocked items. Nothing here can be changed by a parent. */
export function LimitsPanel({ child, t }) {
  const lim = child.limits && typeof child.limits === 'object' ? child.limits : {};
  const rows = [['limit.daily', lim.daily_limit], ['limit.per_purchase', lim.per_purchase_limit]];
  const blocked = Array.isArray(child.blocked_items) ? child.blocked_items : [];
  const blockedCats = Array.isArray(child.blocked_categories) ? child.blocked_categories : [];
  const any = rows.some(([, v]) => v != null);
  return (
    <View>
      <Banner tone="amber" text={t('parent.set_by_school')} />
      <Card>
        <Text style={{ fontWeight: '800', marginBottom: 4, color: C.ink }}>{t('students.limits')}</Text>
        {any ? rows.filter(([, v]) => v != null).map(([k, v]) => <Row key={k} k={t(k)} v={kes(v)} />) : <Hint>{t('parent.no_limits')}</Hint>}
        <Badge text={t('parent.set_by_school_short')} tone="soft" />
      </Card>
      <Card>
        <Text style={{ fontWeight: '800', marginBottom: 4, color: C.ink }}>{t('students.blocked')}</Text>
        {blocked.length || blockedCats.length
          ? blocked.map((b, i) => <Text key={`i${i}`} style={{ color: C.ink, paddingVertical: 3 }}>⛔ {typeof b === 'string' ? b : b.name}</Text>)
          : <Hint>{t('parent.no_blocked')}</Hint>}
        {blockedCats.map((b, i) => <Text key={`c${i}`} style={{ color: C.ink, paddingVertical: 3 }}>⛔ {b} ({t('parent.blocked_category')})</Text>)}
        <Badge text={t('parent.set_by_school_short')} tone="soft" />
      </Card>
    </View>
  );
}

/** The statement PDF: fetched with the bearer token as a Blob, then opened in a new tab or saved as statement.pdf (web PWA). */
export function StatementPanel({ client, child, t }) {
  const [period, setPeriod] = useState('month');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (mode) => {
    setMsg(null);
    if (!canSaveFile()) { setMsg({ tone: 'amber', text: t('parent.statement_web') }); return; }
    const [from, to] = periodDays(period);
    setBusy(true);
    try {
      const blob = await client.blob(`/children/${child.student_id}/statement.pdf`, { from, to });
      if (mode === 'open') {
        const url = URL.createObjectURL(blob);
        const w = typeof window !== 'undefined' && window.open ? window.open(url, '_blank') : null;
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        setMsg(w ? { tone: 'green', text: t('parent.statement_done') } : { tone: 'amber', text: t('parent.statement_popup') });
      } else {
        setMsg(saveBlob(blob, 'statement.pdf') ? { tone: 'green', text: t('parent.statement_done') } : { tone: 'red', text: t('err.generic') });
      }
    } catch (e) { setMsg({ tone: 'red', text: errMsg(t, e) }); } finally { setBusy(false); }
  };
  return (
    <Card>
      <Text style={{ fontWeight: '800', marginBottom: 6, color: C.ink }}>{t('parent.statement')}</Text>
      <Hint>{t('parent.statement_period')}</Hint>
      <Tabs tabs={[{ key: 'week', label: t('period.week') }, { key: 'month', label: t('period.month') }, { key: 'lastMonth', label: t('period.last_month') }]} value={period} onChange={setPeriod} />
      {msg ? <Banner tone={msg.tone} text={msg.text} /> : null}
      <Btn label={busy ? t('common.wait') : t('parent.statement_open')} onPress={() => run('open')} disabled={busy} />
      <Btn label={busy ? t('common.wait') : t('parent.statement_get')} kind="ghost" onPress={() => run('save')} disabled={busy} />
    </Card>
  );
}

/** My Queries: status and the school's answer. kids (optional) names the child each query is about. */
export function ParentQueries({ client, t, kids }) {
  const res = useLoad(async () => asList(await client.get('/queries')), [client]);
  const nameOf = (id) => { const c = (kids || []).find((x) => x.student_id === id); return c ? c.name : ''; };
  return (
    <LoadState loading={res.loading} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !res.data.length} emptyText={t('fam.no_queries')}>
      {(res.data || []).map((q, i) => {
        const answered = !!q.answer || String(q.status).toUpperCase() === 'ANSWERED';
        return (
          <Card key={q.query_id || i}>
            <Text style={{ color: C.ink, fontWeight: '700' }}>{q.message}</Text>
            <Hint>{[nameOf(q.student_id), q.at ? fmtDateTime(q.at) : ''].filter(Boolean).join(' · ')}</Hint>
            <Badge text={codeLabel(t, 'qstatus', String(q.status || 'OPEN').toUpperCase())} tone={answered ? 'green' : 'amber'} />
            {q.answer ? <Banner tone="green" text={`${t('fam.school_answer')}: ${q.answer}`} /> : <Hint>{t('fam.query_waiting')}</Hint>}
          </Card>
        );
      })}
    </LoadState>
  );
}
