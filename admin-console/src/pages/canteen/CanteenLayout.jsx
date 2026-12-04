// admin-console/src/pages/canteen/CanteenLayout.jsx
// Frame for one school canteen: both Lukenya logos, a business picker (kept in the URL) and the page tabs.
import React from 'react';
import { NavLink, Outlet, useNavigate, useParams, useLocation } from 'react-router-dom';
import { listCanteenBusinesses } from '../../api/canteen';
import { CANTEEN_BRAND } from '../../brand/canteenBrand';
import { useCanteenResource, asList } from './useCanteenResource';
import './canteen.css';

const TABS = [
  ['items', 'Items'], ['categories', 'Categories'], ['units', 'Units'], ['suppliers', 'Suppliers'],
  ['price-list', 'Price List'], ['stock-count', 'Stock Count'], ['students', 'Students'], ['wallet', 'Wallet'],
  ['settings', 'Outlets & Settings'], ['notifications', 'Notification Delivery'], ['reports', 'Reports'], ['integrations', 'Integration Clients'],
];

export default function CanteenLayout() {
  const { businessId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const res = useCanteenResource(() => listCanteenBusinesses(), []);
  const list = asList(res.data, 'businesses');
  const current = list.find((b) => String(b.id) === String(businessId));
  const section = location.pathname.split('/')[3] || 'items';

  return (
    <div className="page cn">
      <div className="cn-head">
        <img src={CANTEEN_BRAND.UNIVERSITY.logo.src} alt={CANTEEN_BRAND.UNIVERSITY.logo.alt} />
        <h1>{current ? current.name : 'School Canteen'}</h1>
        <label>
          <span className="sr-only">Choose canteen</span>
          <select aria-label="Choose canteen" value={businessId} onChange={(e) => navigate(`/canteen/${e.target.value}/${section}`)}>
            {!current && <option value={businessId}>{res.loading ? 'Loading…' : `Business ${businessId}`}</option>}
            {list.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <img src={CANTEEN_BRAND.SCHOOL.logo.src} alt={CANTEEN_BRAND.SCHOOL.logo.alt} />
      </div>
      {res.error && <p role="alert" className="muted">The canteen list could not be loaded ({res.error}). You can still work on business {businessId}.</p>}
      <nav className="cn-tabs" aria-label="Canteen sections">
        {TABS.map(([to, label]) => (
          <NavLink key={to} to={`/canteen/${businessId}/${to}`} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
