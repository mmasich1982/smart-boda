// rider-app/src/screens/canteen/CanteenReportsScreens.js
// SMART BIZNA RELEASE 5.0: REPORTS (needs can_view_reports). A list of the report names of the contract and ONE generic viewer for GET /canteen/reports/{name}?outlet_id=&from=&to=
// answering {title, columns:[{key,label}], rows, totals}. Period chips: today, this week, this month, last month. Needs the internet.
import React, { useState } from 'react';
import { Screen, BackLink, Title, Sub, Card, Tabs } from '../business/BizUI';
import { useCanteen, useLoad } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { BrandBar, LoadState, ListRow, OfflineNote } from '../../components/canteen/CanteenUI';
import DataTable from '../../components/canteen/DataTable';
import { periodDays } from '../../utils/canteenRules';

export const REPORT_NAMES = ['sales-by-item', 'sales-by-category', 'sales-by-outlet', 'sales-by-user', 'best-sellers', 'slow-movers', 'stock-levels', 'stock-valuation', 'low-stock', 'expiring', 'expired',
  'write-offs', 'stock-movements', 'variance', 'wallet-liability', 'wallet-topups', 'wallet-statement', 'topup-cash-trail', 'low-balances', 'loyalty', 'preorders', 'queries', 'profit', 'shift-closes', 'audit'];

export function CanteenReportsScreen({ navigation }) {
  const { t } = useCT();
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('home.reports')}</Title>
      <Sub>{t('report.sub')}</Sub>
      <Card>{REPORT_NAMES.map((n) => <ListRow key={n} title={t(`rep.${n}`)} right="›" onPress={() => navigation.navigate('CanteenReportView', { name: n })} />)}</Card>
    </Screen>
  );
}

export function CanteenReportViewScreen({ navigation, route }) {
  const { t } = useCT();
  const c = useCanteen();
  const name = (route && route.params && route.params.name) || 'sales-by-item';
  const [period, setPeriod] = useState('today');
  const [from, to] = periodDays(period);
  const res = useLoad(async () => (c.client && c.online && c.outlet ? c.client.get(`/reports/${name}`, { outlet_id: c.outlet.id, from, to }) : null), [c.client, c.online, c.outlet && c.outlet.id, name, period]);
  const tabs = [{ key: 'today', label: t('period.today') }, { key: 'week', label: t('period.week') }, { key: 'month', label: t('period.month') }, { key: 'lastMonth', label: t('period.last_month') }];
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('CanteenReports')} label={`← ${t('common.back')}`} />
      <BrandBar level={c.outlet && c.outlet.level} title={(res.data && res.data.title) || t(`rep.${name}`)} sub={`${c.outlet ? c.outlet.name : ''} · ${from} – ${to}`} />
      <OfflineNote online={c.online} t={t} onlineOnly />
      <Tabs tabs={tabs} value={period} onChange={setPeriod} />
      <LoadState loading={res.loading && c.online} error={res.error} t={t} onRetry={res.reload} hasData={!!res.data} empty={res.data && !(res.data.rows || []).length} emptyText={t('report.none')}>
        {res.data ? <DataTable columns={res.data.columns} rows={res.data.rows} totals={res.data.totals} t={t} /> : null}
      </LoadState>
    </Screen>
  );
}
