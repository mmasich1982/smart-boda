// rider-app/src/screens/canteen/CanteenOutletScreen.js
// SMART BIZNA RELEASE 5.0: the outlet switcher. Lists the outlets of the business (bootstrap.outlets); the chosen outlet is remembered on this phone and decides the
// price list, the stock, the grid and the brand colours (Schools purple / University green) of every canteen screen. An outlet the person may not use is not listed.
import React from 'react';
import { Screen, BackLink, Title, Sub, Card, Badge } from '../business/BizUI';
import { useCanteen } from '../../hooks/useCanteen';
import { useCT } from '../../hooks/useCanteenText';
import { LoadState, ListRow } from '../../components/canteen/CanteenUI';

export default function CanteenOutletScreen({ navigation }) {
  const { t } = useCT();
  const c = useCanteen();
  const list = c.outlets.filter((o) => o.active !== false && (!c.perm || !Array.isArray(c.perm.outlet_ids) || !c.perm.outlet_ids.length || c.perm.outlet_ids.includes(o.id) || (c.profile && c.profile.role === 'OWNER')));
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('outlet.title')}</Title>
      <Sub>{t('outlet.sub')}</Sub>
      <LoadState loading={c.loading} error={c.error} t={t} onRetry={c.reload} hasData={!!c.boot} empty={c.boot && !list.length}>
        <Card>
          {list.map((o) => (
            <ListRow key={o.id} title={o.name} sub={o.level === 'UNIVERSITY' ? t('outlet.university') : t('outlet.school')} right={c.outlet && c.outlet.id === o.id ? t('outlet.current') : null} tone="green"
              onPress={async () => { await c.setOutlet(o.id); navigation.navigate('BusinessHome'); }} />
          ))}
        </Card>
        {c.outlet ? <Badge text={c.outlet.name} tone="green" /> : null}
      </LoadState>
    </Screen>
  );
}
