// rider-app/src/screens/canteen/CanteenCatalogueScreens.js
// SMART BIZNA RELEASE 5.0 (Owner only): the ITEMS hub (Units, Categories, Items, Price List, Stock Count), plus the Units, Categories and Suppliers screens.
import React from 'react';
import { Screen, BackLink, Title, Sub, Card } from '../business/BizUI';
import { ListRow } from '../../components/canteen/CanteenUI';
import SimpleCrud from '../../components/canteen/SimpleCrud';
import { CATEGORIES } from '../../utils/categories';
import { useCT } from '../../hooks/useCanteenText';

export function CanteenItemsHubScreen({ navigation }) {
  const { t } = useCT();
  const rows = [['hub.units', 'CanteenUnits'], ['hub.categories', 'CanteenCategories'], ['hub.items', 'CanteenItems'], ['hub.prices', 'CanteenPriceList']];
  return (
    <Screen>
      <BackLink onPress={() => navigation.navigate('BusinessHome')} label={`← ${t('common.home')}`} />
      <Title>{t('home.items')}</Title>
      <Sub>{t('hub.sub')}</Sub>
      <Card>{rows.map(([k, r]) => <ListRow key={r} title={t(k)} right="›" onPress={() => navigation.navigate(r)} />)}</Card>
    </Screen>
  );
}

export const CanteenUnitsScreen = (p) => <SimpleCrud {...p} titleKey="hub.units" path="/units" fields={[{ key: 'name', label: 'common.name', required: true }, { key: 'code', label: 'units.code' }]} subOf={(r) => r.code} />;
export const CanteenCategoriesScreen = (p) => <SimpleCrud {...p} titleKey="hub.categories" path="/categories" suggestions={CATEGORIES.school_canteen.goods} fields={[{ key: 'name', label: 'common.name', required: true }]} />;
export const CanteenSuppliersScreen = (p) => (
  <SimpleCrud {...p} titleKey="home.suppliers" path="/suppliers" backRoute="BusinessHome"
    fields={[{ key: 'name', label: 'common.name', required: true }, { key: 'phone', label: 'sup.phone', keyboard: 'phone-pad' }, { key: 'email', label: 'sup.email', keyboard: 'email-address' }]}
    subOf={(r) => [r.phone, r.email].filter(Boolean).join(' · ')} />
);
