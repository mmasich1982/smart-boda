// rider-app/src/utils/starterLists.js
// SMART BIZNA RELEASE 5.5 build 2: starter lists. A person ticks what the business sells and enters THEIR OWN prices and counts; a list never sets a price.
// Kept in the app so it works with no internet. G = counted goods, M = sold by weight or measure, S = service. A business type with no list here adds items one by one.
const G = 'GOODS', M = 'BY_MEASURE', S = 'SERVICE';
const set = (category, kind, names) => names.split('|').map((name) => ({ name, category, kind }));
const shop = [
  ...set('Food', M, 'Sugar|Rice|Maize flour (loose)|Beans'),
  ...set('Food', G, 'Maize flour 2kg|Wheat flour 2kg|Bread|Eggs|Cooking oil 1L|Salt 500g|Tea leaves 100g'),
  ...set('Drinks', G, 'Milk 500ml|Soda 500ml|Water 500ml|Juice'),
  ...set('Household', G, 'Bar soap|Washing powder|Toilet paper|Matches|Candles'),
  ...set('Snacks', G, 'Biscuits|Sweets|Mandazi'),
];
const salon = [
  ...set('Hair', S, "Men's haircut|Children's haircut|Beard trim|Wash and blow dry|Braiding|Retouch|Hair colouring"),
  ...set('Nails and face', S, 'Manicure|Pedicure|Facial'),
  ...set('Products', G, 'Hair food|Shampoo|Hair extensions'),
];
export const STARTER_LISTS = {
  kiosk: shop,
  grocery: [...set('Vegetables', M, 'Tomatoes|Onions|Potatoes|Carrots'), ...set('Vegetables', G, 'Sukuma wiki (bunch)|Spinach (bunch)|Cabbage'), ...set('Fruits', G, 'Bananas|Oranges|Mangoes|Avocados|Watermelon'), ...shop],
  salon_barber: salon,
  beauty_cosmetics: [...set('Products', G, 'Body lotion|Face cream|Lip balm|Nail polish|Perfume|Hair oil|Make-up powder'), ...salon],
  butchery: [...set('Meat', M, 'Beef|Goat meat|Mutton|Pork|Minced meat|Liver|Matumbo'), ...set('Meat', G, 'Chicken (whole)|Sausages (packet)'), ...set('Services', S, 'Roasting')],
  bookshop_stationeries: [...set('Stationery', G, 'Exercise book 80 pages|Exercise book 200 pages|Biro pen|Pencil|Ruler|Eraser|Geometry set|Manila paper|Envelope'), ...set('Books', G, 'Textbook|Storybook'), ...set('Services', S, 'Photocopy|Printing|Lamination|Binding')],
  hardware: [...set('Building', G, 'Cement 50kg|Padlock|Door hinge|Paint 4L|Paint brush|Light bulb|Socket'), ...set('Building', M, 'Nails|Binding wire|Electric cable (metre)')],
  hotel_Bar: [...set('Food', G, 'Chapati|Mandazi|Rice and beans|Ugali and sukuma|Beef stew|Chips'), ...set('Drinks', G, 'Tea|Coffee|Soda|Water 500ml|Juice|Beer')],
  refill: [...set('Refill', M, 'Drinking water (litre)|Cooking oil (litre)|Milk (litre)'), ...set('Containers', G, '20L container|1L bottle')],
  carwash: set('Services', S, 'Motorbike wash|Saloon car wash|SUV wash|Van or lorry wash|Engine wash|Interior cleaning'),
  laundry: [...set('Services', S, 'Shirt|Trousers|Suit|Bedsheet|Duvet|Ironing'), ...set('Services', M, 'Laundry per kg')],
  gas_charcoal: [...set('Gas', G, 'Gas refill 6kg|Gas refill 13kg|Gas cylinder 6kg|Burner'), ...set('Charcoal', G, 'Charcoal bag|Charcoal tin')],
  motorcycle_car_repairs: [...set('Services', S, 'Service|Puncture repair|Oil change|Brake adjustment|Labour'), ...set('Spares', G, 'Engine oil 1L|Spark plug|Brake pads|Tube')],
  tailoring: set('Services', S, 'Dress|Shirt|Trousers|School uniform|Alteration|Repair'),
};
export const starterFor = (profile) => (profile && STARTER_LISTS[profile.business_type_code]) || [];
