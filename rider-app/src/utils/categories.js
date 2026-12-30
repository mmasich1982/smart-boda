// rider-app/src/utils/categories.js
// SMART BIZNA RELEASE 5.5 build 2: the categories offered when an item is added, by type of business. They are only suggestions, kept in the app so they work with no
// internet. A person may type their own; it is saved on the item, so it is offered next time and reaches the business's other phones with the items.
const c = (goods, services = '') => ({ goods: goods ? goods.split('|') : [], services: services ? services.split('|') : [] });

export const CATEGORIES = {
  kiosk: c('Food|Drinks|Household|Snacks|Personal care|Airtime', 'Services'),
  grocery: c('Vegetables|Fruits|Food|Drinks|Household|Snacks', 'Services'),
  salon_barber: c('Products|Braids and extensions', 'Hair|Nails and face|Massage and spa'),
  beauty_cosmetics: c('Products|Skin care|Hair care|Make-up|Perfumes', 'Hair|Nails and face'),
  butchery: c('Meat|Poultry|Fish', 'Services'),
  pharmacy_chemist: c('Medicines|First aid|Baby care|Personal care|Supplements', 'Services'),
  hardware: c('Building|Plumbing|Electrical|Paints|Tools', 'Services'),
  hotel_Bar: c('Food|Drinks|Snacks|Beers|Spirits', 'Services'),
  refill: c('Refill|Containers', 'Delivery'),
  second_hand: c('Clothes|Shoes|Electronics|Household|Furniture', 'Services'),
  electronics: c('Phones|Accessories|Electronics|Spares', 'Repairs|Installation'),
  laundry: c('Supplies', 'Washing|Ironing|Dry cleaning'),
  wines_spirits: c('Spirits|Wines|Beers|Soft drinks|Snacks', 'Delivery'),
  petrol_station: c('Fuel|Lubricants|Gas|Shop', 'Services'),
  tailoring: c('Fabrics|Accessories|Ready-made', 'Sewing|Repairs and alterations'),
  bookshop_stationeries: c('Books|Stationery|School supplies', 'Services'),
  carwash: c('Products', 'Washing|Detailing'),
  spare_parts: c('Engine|Brakes|Electrical|Body parts|Tyres and tubes|Oils', 'Fitting'),
  gas_charcoal: c('Gas|Charcoal|Accessories', 'Delivery'),
  motorcycle_car_repairs: c('Spares|Oils', 'Services'),
  boutique: c('Clothes|Shoes|Bags|Perfumes|Accessories', 'Services'),
  malimali: c('Household|Kitchen|Clothes|Electronics|Stationery', 'Services'),
  furniture_metal: c('Furniture|Metal items|Materials', 'Fabrication|Repairs|Delivery'),
  scrape: c('Metal|Plastic|Paper|Glass', 'Collection'),
  building_items: c('Cement and sand|Steel|Timber|Roofing|Plumbing|Electrical', 'Delivery'),
  school_canteen: c('Food|Drinks|Snacks|Fruits|Stationery'),
};
const ANY = c('Food|Drinks|Household|Products', 'Services');              // a business type added later by the Administrator

/** What the business sells, as set up by the Administrator: 'GOODS', 'SERVICES' or 'BOTH'. */
export const offeringOf = (profile) => (profile && ['GOODS', 'SERVICES'].includes(profile.offering) ? profile.offering : 'BOTH');

/** The item kinds this business may add. */
export const kindsFor = (profile, kinds) => kinds.filter((k) => (offeringOf(profile) === 'BOTH' ? true : (k.key === 'SERVICE') === (offeringOf(profile) === 'SERVICES')));

/** The categories to choose from for an item of this kind: the type's suggestions and every category the business already uses for that kind of item. */
export function categoriesFor(profile, kind, items = []) {
  const set = CATEGORIES[profile && profile.business_type_code] || ANY;
  const service = kind === 'SERVICE';
  const used = items.filter((i) => (i.kind === 'SERVICE') === service).map((i) => i.category).filter((x) => x && x !== 'Other');
  return [...new Set([...(service ? set.services : set.goods), ...used])];
}
