// rider-app/src/screens/student/StudentNavigator.js
// SMART BIZNA RELEASE 5.0: the STUDENT app (/student/v1). Opened by FamilyEntryScreen with { client, kind, session, signOut, onExit }.
// Screens: StudentHome, Menu, Pre-Order builder, My Pre-Orders, Purchases, Wallet, Loyalty, Alerts. Online only. The cart lives here so it survives moving between Menu and Pre-Order.
// A small state-based navigator is used so the app lives inside the one FamilyEntry route.
import React, { useState } from 'react';
import { useCT } from '../../hooks/useCanteenText';
import { useLoad } from '../../hooks/useCanteen';
import FamilyFrame from '../family/FamilyFrame';
import StudentHome, { STUDENT_TILES } from './StudentHome';
import StudentMenuScreen from './StudentMenuScreen';
import StudentPreorderScreen from './StudentPreorderScreen';
import StudentMyPreorders from './StudentMyPreorders';
import { StudentPurchasesScreen, StudentWalletScreen, StudentLoyaltyScreen, StudentAlertsScreen } from './StudentSections';
import { cartCount } from '../../utils/canteenRules';

export default function StudentNavigator({ client, signOut }) {
  const { t, lang } = useCT();
  const [route, setRoute] = useState('home');
  const [cart, setCart] = useState([]);
  const [outletId, setOutletId] = useState(null);
  const [notice, setNotice] = useState(null);
  const me = useLoad(async () => client.get('/me'), [client]);
  const card = me.data;
  const level = card ? card.level : 'SCHOOL';
  const tile = STUDENT_TILES.find((x) => x.key === route);
  const go = (r) => { if (r !== 'preorders') setNotice(null); setRoute(r); };
  const home = () => { setRoute('home'); setNotice(null); me.reload(); };
  const placed = (r) => {
    setNotice(`${t('pre.created')}${r && r.collection_no ? ` ${t('pre.collection_no')}: ${r.collection_no}` : ''}`);
    me.reload();
    setRoute('preorders');
  };

  let body;
  if (route === 'menu') body = <StudentMenuScreen client={client} level={level} cart={cart} setCart={setCart} onOutlet={setOutletId} onOpenCart={() => go('preorder')} t={t} />;
  else if (route === 'preorder') body = <StudentPreorderScreen client={client} me={card} cart={cart} setCart={setCart} outletId={outletId} onPlaced={placed} onMenu={() => go('menu')} lang={lang} t={t} />;
  else if (route === 'preorders') body = <StudentMyPreorders client={client} notice={notice} onChanged={me.reload} t={t} />;
  else if (route === 'purchases') body = <StudentPurchasesScreen client={client} t={t} />;
  else if (route === 'wallet') body = <StudentWalletScreen client={client} t={t} />;
  else if (route === 'loyalty') body = <StudentLoyaltyScreen client={client} t={t} />;
  else if (route === 'alerts') body = <StudentAlertsScreen client={client} t={t} />;
  else body = <StudentHome res={me} me={card} cartCount={cartCount(cart)} onGo={go} t={t} />;

  return (
    <FamilyFrame kind="student" level={level} title={t('student.app_title')} sub={card ? [card.name, card.school].filter(Boolean).join(' · ') : t('family.sub')}
      section={route === 'home' || !tile ? null : t(tile.labelKey)} onHome={home} onSignOut={signOut} t={t}>
      {body}
    </FamilyFrame>
  );
}
