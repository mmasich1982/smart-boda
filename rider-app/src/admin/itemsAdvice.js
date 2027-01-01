// rider-app/src/admin/itemsAdvice.js
// The same rules as the console copy (admin-console/src/utils/itemsAdvice.js): keep the two alike.
// RELEASE 5.5 build 2 step 4d: the "Items and Suppliers" figures and advice. Worked out HERE, on the Administrator's own phone or computer, from
// what the server already holds (GET /admin/businesses/{id}/stock). The server does no analysis. Pure functions, no screen code.
const DAY = 24 * 3600 * 1000;
const round = (n) => Math.round(n * 100) / 100;
export const shillings = (n) => `KSh ${Number(n || 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;
const eatDay = (ms) => new Date(ms + 3 * 3600 * 1000).toISOString().slice(0, 10);
const names = (list) => `${list.slice(0, 5).map((r) => r.name).join(', ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;

/** { rows, suppliers, totals, advice, recorded }. rows: one per item; advice: [{ key, title, text }]. */
export function analyse(stock, now = Date.now()) {
  const items = (stock && stock.items) || [];
  const sup = Object.fromEntries(((stock && stock.suppliers) || []).map((s) => [s.id, s]));
  const days = (stock && stock.days) || {};
  const since = eatDay(now - 29 * DAY);
  const moved = {};
  const bought = {};
  Object.entries(days).forEach(([day, entries]) => {
    if (day < since) return;
    Object.entries(entries || {}).forEach(([id, r]) => {
      if (id.startsWith('sup:')) {
        const b = bought[id.slice(4)] || (bought[id.slice(4)] = { spend: 0, owed: 0 });
        b.spend += r.spend || 0; b.owed += r.owed || 0;
        return;
      }
      const m = moved[id] || (moved[id] = { sold: 0, amt: 0, cost: 0 });
      m.sold += r.sold || 0; m.amt += r.sold_amt || 0; m.cost += r.sold_cost || 0;
    });
  });
  const rows = items.map((i) => {
    const service = i.kind === 'SERVICE';
    const price = Number(i.price) || 0;
    const cost = !service && i.avg_cost != null && Number(i.avg_cost) > 0 ? Number(i.avg_cost) : null;
    const m = moved[i.id] || { sold: 0, amt: 0, cost: 0 };
    const qty = service || i.quantity == null ? null : Number(i.quantity);
    return {
      id: i.id, name: i.name, category: i.category, service, price, cost, qty, reorder: i.reorder == null ? null : Number(i.reorder), expiry: i.expiry || null,
      supplier_id: i.supplier_id || null, supplier: (sup[i.supplier_id] || {}).name || null,
      margin: cost === null ? null : round(price - cost), marginPct: cost === null || !price ? null : Math.round(((price - cost) / price) * 100),
      sold30: round(m.sold / 1000), profit30: cost === null ? null : round((m.amt - m.cost) / 100),
    };
  });
  const goods = rows.filter((r) => !r.service);
  const known = goods.filter((r) => r.qty !== null);
  const value = (key) => round(known.reduce((s, r) => s + Math.max(r.qty, 0) * (r[key] || 0), 0));
  const suppliers = Object.values(sup).map((s) => ({
    id: s.id, name: s.name, phone: s.phone || null, email: s.email || null, active: s.active !== false,
    items: rows.filter((r) => r.supplier_id === s.id).map((r) => r.name),
    spend30: round(((bought[s.id] || {}).spend || 0) / 100), owed30: round(((bought[s.id] || {}).owed || 0) / 100),
  })).sort((a, b) => b.spend30 - a.spend30 || String(a.name).localeCompare(String(b.name)));

  const advice = [];
  const say = (key, title, text) => advice.push({ key, title, text });
  const recorded = Object.keys(days).some((d) => d >= since);
  const losing = rows.filter((r) => r.margin !== null && r.margin <= 0);
  if (losing.length) say('loss', 'Selling at or below cost', `${names(losing)}: the selling price does not cover the average buying price. Raise the price or find a cheaper supplier.`);
  const thin = rows.filter((r) => r.margin !== null && r.margin > 0 && r.marginPct < 10);
  if (thin.length) say('thin', 'Thin profit margins', `${names(thin)} earn under 10% of the selling price. A small price increase or a better buying price would help.`);
  const out = known.filter((r) => r.qty <= 0);
  if (out.length) say('out', 'Out of stock', `${names(out)}: nothing left on the shelf. Restock so that sales are not lost.`);
  const low = known.filter((r) => r.qty > 0 && r.reorder > 0 && r.qty <= r.reorder);
  if (low.length) say('low', 'Running low', `${names(low)} ${low.length === 1 ? 'is' : 'are'} at or below the reorder level. Order soon.`);
  const today = eatDay(now);
  const soon = eatDay(now + 30 * DAY);
  const expiring = known.filter((r) => r.qty > 0 && r.expiry && r.expiry <= soon);
  if (expiring.length) say('expiry', 'Expired or expiring soon', `${names(expiring)}: ${expiring.some((r) => r.expiry < today) ? 'remove expired stock and ' : ''}sell the oldest first or offer a discount.`);
  if (recorded) {
    const slow = known.filter((r) => r.qty > 0 && r.sold30 <= 0);
    if (slow.length) say('slow', 'Not selling', `${names(slow)} had no recorded sales in the last 30 days. Order less, move them to a better spot or run an offer.`);
    const best = rows.filter((r) => r.profit30 > 0).sort((a, b) => b.profit30 - a.profit30).slice(0, 3);
    if (best.length) say('best', 'Best earners', `In the last 30 days the most profit came from ${best.map((r) => `${r.name} (${shillings(r.profit30)})`).join(', ')}. Keep these in stock.`);
  }
  const total = suppliers.reduce((s, x) => s + Math.max(x.spend30, 0), 0);
  if (suppliers.length > 1 && total > 0 && suppliers[0].spend30 / total > 0.6) {
    say('one', 'Relying on one supplier', `${suppliers[0].name} received ${Math.round((suppliers[0].spend30 / total) * 100)}% of supplier purchases in 30 days. Compare prices with a second supplier.`);
  }
  const noCost = goods.filter((r) => r.cost === null);
  if (noCost.length) say('cost', 'Buying price missing', `${names(noCost)}: record a Business Purchase so that profit can be worked out.`);
  const noSupplier = goods.filter((r) => !r.supplier);
  if (noSupplier.length && suppliers.length) say('supplier', 'Supplier not chosen', `${names(noSupplier)}: choose the supplier (optional) to compare buying prices.`);
  const noLevel = goods.filter((r) => !(r.reorder > 0));
  if (noLevel.length) say('level', 'No reorder level', `${names(noLevel)}: set a reorder level so that the Owner is warned before running out.`);

  return { rows, suppliers, advice, recorded, totals: { items: rows.length, suppliers: suppliers.length, stockCost: value('cost'), stockSelling: value('price') } };
}

/** The message the Administrator sends to the business, after choosing which points to include. */
export function adviceMessage(businessName, advice) {
  return [`Smart Bizna advice for ${businessName}`, ...advice.map((a, n) => `${n + 1}. ${a.title}: ${a.text}`)].join('\n\n');
}
