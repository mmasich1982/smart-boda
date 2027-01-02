// rider-app/src/offline/reports.js
// SMART BIZNA RELEASE 5.5 build 2: EVERY REPORT, FOR EVERY BUSINESS TYPE, IS WORKED OUT HERE, ON THE OWNER'S PHONE, FROM WHAT THE PHONE HOLDS. The server calculates no report.
// Pure functions: build(id, data) -> { columns:[{key,label}], rows:[...], totals, note }. Nothing here reads storage or the network.
//   data = { from, to (YYYY-MM-DD), today, items, days {day:{item_id:row}}, moves, sums [one row per day], debts, supplierDebts, users, profit, canteen|null }
// Stock quantities are thousandths and money in stock rows is cents; canteen records and summaries are in shillings.
import { cents, money, eatDateString, toMs, METHOD_LABEL, ageingBucket } from './businessReportUtils';

const DAY = 86400000;
const q = (m) => Math.round(m || 0) / 1000;
const worth = (price, qtyM) => Math.round((cents(price || 0) * Math.max(qtyM || 0, 0)) / 1000);        // cents
const isService = (i) => i.kind === 'SERVICE';
const stocked = (d) => d.items.filter((i) => i.active && !isService(i));
const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const inPeriod = (d, day) => !!day && day >= d.from && day <= d.to;
const dayOf = (v) => (v ? (String(v).length === 10 ? String(v) : eatDateString(toMs(v))) : '');
const when = (v) => (v ? new Date(toMs(v) + 3 * 3600000).toISOString().slice(0, 16).replace('T', ' ') : '');
const by = (key, dir = 1) => (a, b) => (a[key] < b[key] ? -dir : a[key] > b[key] ? dir : 0);
const cols = (...pairs) => pairs.map(([key, label]) => ({ key, label }));
const sumOf = (rows, ...keys) => Object.fromEntries(keys.map((k) => [k, money(rows.reduce((s, r) => s + cents(r[k]), 0))]));
const table = (columns, rows, totals, note) => ({ columns, rows, totals: rows.length ? totals || null : null, note: note || null });
const nameOfUser = (d, id) => { const u = d.users.find((x) => String(x.id ?? x.user_id) === String(id)); return u ? u.full_name || u.name || '?' : '?'; };

/** Stock movement of each item over the period, from the one-row-per-day stock records. */
function perItem(d, from = d.from, to = d.to) {
  const out = {};
  Object.entries(d.days).forEach(([day, items]) => {
    if (day < from || day > to) return;
    Object.entries(items).forEach(([id, r]) => {
      if (id.startsWith('sup:')) return;                                    // supplier money, not an item
      const t = out[id] || (out[id] = { sold: 0, in: 0, off: 0, damaged: 0, expired: 0, variance: 0, sold_amt: 0, sold_cost: 0, lost_cost: 0, last_sold: '' });
      ['sold', 'in', 'off', 'damaged', 'expired', 'variance', 'sold_amt', 'sold_cost', 'lost_cost'].forEach((k) => { t[k] += r[k] || 0; });
      if (r.sold > 0 && day > t.last_sold) t.last_sold = day;
    });
  });
  return out;
}
const itemName = (d, id) => (d.items.find((i) => i.id === id) || {}).name || 'Removed item';

// ------------------------------------------------------------------------------------------------ stock
const ITEM = ['item', 'Item'];
function stockLevels(d) {
  const rows = stocked(d).map((i) => ({ item: i.name, category: i.category, qty: q(i.qty_m), price: i.price, value: money(worth(i.price, i.qty_m)), cost_value: money(worth(i.avg_cost, i.qty_m)) }));
  return table(cols(ITEM, ['category', 'Category'], ['qty', 'In stock'], ['price', 'Selling price'], ['value', 'Value (selling)'], ['cost_value', 'Value (buying)']), rows, sumOf(rows, 'value', 'cost_value'));
}
function stockMove(d) {
  const m = perItem(d);
  const rows = Object.entries(m).map(([id, r]) => ({ item: itemName(d, id), in: q(r.in), sold: q(r.sold), off: q(r.off), variance: q(r.variance) })).sort(by('item'));
  return table(cols(ITEM, ['in', 'Came in'], ['sold', 'Sold'], ['off', 'Written off'], ['variance', 'Count difference']), rows);
}
const lowList = (d) => stocked(d).filter((i) => i.reorder !== null && i.reorder !== undefined && i.qty_m <= i.reorder * 1000);
function reorderLevel(d) {
  return table(cols(ITEM, ['qty', 'In stock'], ['level', 'Reorder level']), lowList(d).map((i) => ({ item: i.name, qty: q(i.qty_m), level: i.reorder })));
}
function suggestedOrder(d) {
  const m = perItem(d, addDays(d.today, -13), d.today);
  const rows = stocked(d).map((i) => {
    const sold = Math.max((m[i.id] || {}).sold || 0, 0);
    const want = Math.max(sold, (i.reorder || 0) * 2000) - Math.max(i.qty_m, 0);          // two weeks of sales, or twice the reorder level
    const due = i.qty_m <= 0 || (i.reorder !== null && i.reorder !== undefined && i.qty_m <= i.reorder * 1000) || i.qty_m < sold / 2;
    const order = due && want > 0 ? Math.ceil(want / 1000) : 0;
    return { item: i.name, qty: q(i.qty_m), sold: q(sold), order, cost: money(worth(i.avg_cost, order * 1000)) };
  }).filter((r) => r.order > 0);
  return table(cols(ITEM, ['qty', 'In stock'], ['sold', 'Sold in 14 days'], ['order', 'Suggested order'], ['cost', 'Likely cost']), rows, sumOf(rows, 'cost'));
}
function available(d) {
  const rows = d.items.filter((i) => i.active && (isService(i) || i.qty_m > 0) && !(i.expiry && i.expiry < d.today)).map((i) => ({ item: i.name, category: i.category, qty: isService(i) ? 'Service' : q(i.qty_m), price: i.price }));
  return table(cols(ITEM, ['category', 'Category'], ['qty', 'In stock'], ['price', 'Price']), rows);
}
function outOfStock(d) {
  return table(cols(ITEM, ['category', 'Category'], ['qty', 'In stock']), stocked(d).filter((i) => i.qty_m <= 0).map((i) => ({ item: i.name, category: i.category, qty: q(i.qty_m) })));
}
function expiring(d) {
  const limit = addDays(d.today, 30);
  const rows = stocked(d).filter((i) => i.expiry && i.qty_m > 0 && i.expiry >= d.today && i.expiry <= limit)
    .map((i) => ({ item: i.name, qty: q(i.qty_m), expiry: i.expiry, days_left: daysBetween(d.today, i.expiry) })).sort(by('days_left'));
  return table(cols(ITEM, ['qty', 'In stock'], ['expiry', 'Expires'], ['days_left', 'Days left']), rows, null, 'Expiring within 30 days.');
}
function expired(d) {
  const rows = stocked(d).filter((i) => i.expiry && i.qty_m > 0 && i.expiry < d.today).map((i) => ({ item: i.name, qty: q(i.qty_m), expiry: i.expiry, cost_value: money(worth(i.avg_cost, i.qty_m)) }));
  return table(cols(ITEM, ['qty', 'In stock'], ['expiry', 'Expired on'], ['cost_value', 'Value (buying)']), rows, sumOf(rows, 'cost_value'), 'Expired items cannot be sold. Write them off.');
}
function damaged(d) {
  const rows = Object.entries(perItem(d)).filter(([, r]) => r.off).map(([id, r]) => ({ item: itemName(d, id), damaged: q(r.damaged), expired: q(r.expired), off: q(r.off) }));
  return table(cols(ITEM, ['damaged', 'Damaged or other'], ['expired', 'Expired'], ['off', 'Total written off']), rows);
}
function countVariance(d) {
  const rows = [];
  Object.entries(d.days).forEach(([day, items]) => { if (inPeriod(d, day)) Object.entries(items).forEach(([id, r]) => { if (r.counted !== undefined) rows.push({ day, item: itemName(d, id), counted: q(r.counted), variance: q(r.variance) }); }); });
  return table(cols(['day', 'Day'], ITEM, ['counted', 'Counted'], ['variance', 'Difference']), rows.sort(by('day', -1)));
}
function slow(d) {
  const m = perItem(d);
  const rows = stocked(d).filter((i) => i.qty_m > 0).map((i) => ({ item: i.name, qty: q(i.qty_m), sold: q((m[i.id] || {}).sold), last_sold: (m[i.id] || {}).last_sold || 'Not in this period', cost_value: money(worth(i.avg_cost, i.qty_m)) }))
    .sort(by('sold')).slice(0, 50);
  return table(cols(ITEM, ['qty', 'In stock'], ['sold', 'Sold in period'], ['last_sold', 'Last sold'], ['cost_value', 'Value (buying)']), rows, null, 'Slowest first. Sold 0 means dead stock for this period.');
}
const MOVE = { OPENING: 'Opening stock', RECEIVE: 'Received', PURCHASE: 'Bought', SALE: 'Sold', VOID: 'Cancelled', WRITEOFF: 'Written off', COUNT: 'Counted', COUNT_REQUEST: 'Count sent for approval', COUNT_REJECTED: 'Count refused', WRITEOFF_REQUEST: 'Write-off sent for approval', WRITEOFF_REJECTED: 'Write-off refused', ITEM: 'Item changed', NEW: 'Item added' };
function stockAudit(d) {
  const rows = d.moves.filter((m) => inPeriod(d, dayOf(m.at))).map((m) => ({ when: when(m.at), item: itemName(d, m.item_id), action: MOVE[m.type] || m.type, qty: m.qty_m === undefined ? '' : q(m.qty_m), by: nameOfUser(d, m.by) }));
  return table(cols(['when', 'When'], ITEM, ['action', 'What'], ['qty', 'Quantity'], ['by', 'By']), rows.sort(by('when', -1)));
}

// ------------------------------------------------------------------------------------------------ sales and money
const period = (d) => d.sums.filter((s) => inPeriod(d, s.day));
function grouped(d, keyOf, label) {
  const g = new Map();
  period(d).forEach((s) => {
    const k = keyOf(s.day);
    const r = g.get(k) || { period: k, count: 0, i: 0, p: 0, e: 0 };
    r.count += Number(s.sales_made) || 0; r.i += cents(s.income); r.p += cents(s.purchases); r.e += cents(s.expenses); g.set(k, r);
  });
  const rows = [...g.values()].sort(by('period', -1)).map((r) => ({ period: r.period, count: r.count, sales: money(r.i), purchases: money(r.p), expenses: money(r.e) }));
  return table(cols(['period', label], ['count', 'No. of sales'], ['sales', 'Sales'], ['purchases', 'Purchases'], ['expenses', 'Expenses']), rows,
    { count: rows.reduce((s, r) => s + r.count, 0), ...sumOf(rows, 'sales', 'purchases', 'expenses') });
}
const weekOf = (day) => `Week of ${addDays(day, -((new Date(day).getUTCDay() + 6) % 7))}`;
function productSales(d) {
  const rows = Object.entries(perItem(d)).filter(([, r]) => r.sold).map(([id, r]) => ({ item: itemName(d, id), qty: q(r.sold), sales: money(r.sold_amt), cost: money(r.sold_cost), margin: money(r.sold_amt - r.sold_cost) })).sort(by('sales', -1));
  return table(cols(ITEM, ['qty', 'Sold'], ['sales', 'Sales'], ['cost', 'Cost'], ['margin', 'Margin']), rows, sumOf(rows, 'sales', 'cost', 'margin'), 'Items sold from the item list. Calculator amounts are not tied to an item.');
}
function categorySales(d) {
  const g = {};
  Object.entries(perItem(d)).forEach(([id, r]) => { const c = (d.items.find((i) => i.id === id) || {}).category || 'Other'; const t = g[c] || (g[c] = { a: 0, c: 0 }); t.a += r.sold_amt; t.c += r.sold_cost; });
  const rows = Object.entries(g).filter(([, t]) => t.a).map(([category, t]) => ({ category, sales: money(t.a), margin: money(t.a - t.c) })).sort(by('sales', -1));
  return table(cols(['category', 'Category'], ['sales', 'Sales'], ['margin', 'Margin']), rows, sumOf(rows, 'sales', 'margin'));
}
function bestSellers(d) {
  const rows = Object.entries(perItem(d)).filter(([, r]) => r.sold > 0).sort((a, b) => b[1].sold - a[1].sold).slice(0, 20).map(([id, r], n) => ({ rank: n + 1, item: itemName(d, id), qty: q(r.sold), sales: money(r.sold_amt) }));
  return table(cols(['rank', 'Rank'], ITEM, ['qty', 'Sold'], ['sales', 'Sales']), rows);
}
function byPerson(d, perDay) {
  const g = new Map();
  period(d).forEach((s) => (s.by_person || []).forEach((p) => {
    const k = perDay ? `${s.day}|${p.user_id}` : String(p.user_id);
    const r = g.get(k) || { day: s.day, person: p.full_name || nameOfUser(d, p.user_id), count: 0, i: 0, p: 0, e: 0 };
    r.count += Number(p.sales_count) || 0; r.i += cents(p.income); r.p += cents(p.purchases); r.e += cents(p.expenses); g.set(k, r);
  }));
  const rows = [...g.values()].map((r) => ({ day: r.day, person: r.person, count: r.count, sales: money(r.i), purchases: money(r.p), expenses: money(r.e) })).sort(perDay ? by('day', -1) : by('sales', -1));
  const columns = cols(['person', 'Person'], ['count', 'No. of sales'], ['sales', 'Sales'], ['purchases', 'Purchases'], ['expenses', 'Expenses']);
  return table(perDay ? [{ key: 'day', label: 'Day' }, ...columns] : columns, rows, sumOf(rows, 'sales', 'purchases', 'expenses'));
}
function totalSales(d) {
  const g = {};
  period(d).forEach((s) => (s.by_payment_method || []).forEach((m) => { const r = g[m.method] || (g[m.method] = { count: 0, c: 0 }); r.count += Number(m.count) || 0; r.c += cents(m.amount); }));
  const rows = Object.entries(g).filter(([, r]) => r.count || r.c).map(([m, r]) => ({ method: METHOD_LABEL[m] || m, count: r.count, amount: money(r.c) }));
  return table(cols(['method', 'Paid by'], ['count', 'No. of sales'], ['amount', 'Amount']), rows, { count: rows.reduce((s, r) => s + r.count, 0), ...sumOf(rows, 'amount') });
}
function totalPurchases(d) {
  const rows = period(d).filter((s) => cents(s.purchases)).map((s) => ({ day: s.day, count: Number(s.purchases_count) || 0, amount: s.purchases, items: s.stock_paid || 0 })).sort(by('day', -1));
  return table(cols(['day', 'Day'], ['count', 'No. of purchases'], ['amount', 'Purchases'], ['items', 'Of which stock items']), rows, sumOf(rows, 'amount', 'items'));
}
function expenses(d) {
  const g = {};
  period(d).forEach((s) => (s.cost_breakdown || []).filter((c) => c.label !== 'Purchases').forEach((c) => { g[c.label] = (g[c.label] || 0) + cents(c.amount); }));
  const rows = Object.entries(g).map(([label, c]) => ({ label, amount: money(c) })).sort(by('amount', -1));
  return table(cols(['label', 'Expense'], ['amount', 'Amount']), rows, sumOf(rows, 'amount'));
}
function profitLoss(d) {
  const t = d.profit;
  const rows = [{ line: 'Sales and services', amount: t.income }, ...(t.cost_breakdown || []).map((c) => ({ line: c.label, amount: -c.amount })), { line: t.net_profit >= 0 ? 'Net profit' : 'Net loss', amount: t.net_profit }];
  const notes = [t.stock_bought ? `Stock bought (money paid): ${t.stock_bought.toLocaleString('en-US')}. It counts as a cost when it is sold.` : null,
    (t.unpriced || []).length ? `No buying price, so no cost counted: ${t.unpriced.join(', ')}` : null].filter(Boolean).join(' ');
  return table(cols(['line', 'Line'], ['amount', 'Amount']), rows, null, notes);
}
const debtRows = (d, list, key) => list.map((x) => { const r = x[key]; return { name: r.customer_name || r.supplier_name || (r.details && (r.details.customer_name || r.details.supplier_name)) || r.description || '?', date: dayOf(r.trading_at), due: r.due_date || '', total: r.total, paid: x.paid, balance: x.balance, ageing: r.due_date ? String(ageingBucket(r.due_date, Date.parse(d.today))) : '' }; });
const debtCols = (who) => cols(['name', who], ['date', 'Date'], ['due', 'Due'], ['total', 'Total'], ['paid', 'Paid'], ['balance', 'Balance'], ['ageing', 'Age']);
function customerDebts(d) { const rows = debtRows(d, d.debts, 'sale'); return table(debtCols('Customer'), rows, sumOf(rows, 'total', 'paid', 'balance'), 'Lipa Later sales not yet fully paid.'); }
function supplierDebts(d) { const rows = debtRows(d, d.supplierDebts, 'purchase'); return table(debtCols('Supplier'), rows, sumOf(rows, 'total', 'paid', 'balance'), 'Lipa Later purchases not yet fully paid.'); }
function employees(d) {
  const rows = d.users.map((u) => ({ person: u.full_name || u.name, role: String(u.role || '').replace(/_/g, ' ').toLowerCase() }));
  return table(cols(['person', 'Name'], ['role', 'Role']), rows);
}

// ------------------------------------------------------------------------------------------------ school canteen only (the records reach this phone as they are; all sums are done here)
const c = (d, k) => (d.canteen && d.canteen[k]) || [];
const students = (d) => Object.fromEntries(c(d, 'students').map((s) => [s.id, s]));
const outletName = (d, id) => (c(d, 'outlets').find((o) => o.id === id) || {}).name || '';
const inWhen = (d, v) => inPeriod(d, dayOf(v));
function studentDetails(d) {
  return table(cols(['student', 'Student'], ['adm', 'Adm no'], ['class', 'Class'], ['status', 'Status'], ['balance', 'Wallet balance']),
    c(d, 'students').map((s) => ({ student: s.full_name, adm: s.admission_no, class: s.class_name || '', status: s.status, balance: Number(s.wallet_balance) || 0 })).sort(by('student')));
}
function studentPurchases(d) {
  const st = students(d);
  const rows = c(d, 'sales').filter((s) => s.student_id && inWhen(d, s.trading_day || s.trading_at) && s.status !== 'voided' && s.status !== 'VOIDED').map((s) => ({
    when: when(s.trading_at), student: (st[s.student_id] || {}).full_name || '?', adm: (st[s.student_id] || {}).admission_no || '', items: (s.items || []).map((i) => `${i.qty} x ${i.name}`).join(', '), total: Number(s.total) })).sort(by('when', -1));
  return table(cols(['when', 'When'], ['student', 'Student'], ['adm', 'Adm no'], ['items', 'Items'], ['total', 'Total']), rows, sumOf(rows, 'total'), 'Search a name or admission number for one student.');
}
function outletSales(d) {
  const g = {};
  c(d, 'sales').filter((s) => inWhen(d, s.trading_day || s.trading_at) && s.status !== 'voided' && s.status !== 'VOIDED').forEach((s) => { const r = g[s.outlet_id] || (g[s.outlet_id] = { count: 0, x: 0 }); r.count += 1; r.x += cents(s.total); });
  const rows = Object.entries(g).map(([id, r]) => ({ outlet: outletName(d, id), count: r.count, amount: money(r.x) }));
  return table(cols(['outlet', 'Outlet'], ['count', 'No. of sales'], ['amount', 'Sales']), rows, sumOf(rows, 'amount'));
}
const txns = (d, kind) => { const st = students(d); return c(d, 'wallet').filter((t) => inWhen(d, t.created_at) && (!kind || t.kind === kind))
  .map((t) => ({ ...t, when: when(t.created_at), student: (st[t.student_id] || {}).full_name || '?', adm: (st[t.student_id] || {}).admission_no || '', amount: Number(t.amount), balance_after: Number(t.balance_after), by: t.actor_name })).sort(by('when', -1)); };
function walletTxns(d) {
  return table(cols(['when', 'When'], ['student', 'Student'], ['adm', 'Adm no'], ['kind', 'Kind'], ['amount', 'Amount'], ['balance_after', 'Balance'], ['receipt_no', 'Receipt'], ['note', 'Note']), txns(d), null, 'Search a name or admission number for one student statement.');
}
function topups(d) { const rows = txns(d, 'TOPUP'); return table(cols(['when', 'When'], ['student', 'Student'], ['amount', 'Amount'], ['receipt_no', 'Receipt'], ['by', 'Recorded by']), rows, sumOf(rows, 'amount'), 'Top-ups are not income.'); }
function cashTrail(d) {
  const rows = txns(d, 'TOPUP');
  return table(cols(['when', 'When'], ['student', 'Student'], ['amount', 'Amount'], ['received_from', 'Received from'], ['handed_over_by', 'Handed over by'], ['by', 'Received by'], ['handover_receipt_no', 'Handover receipt'], ['receipt_no', 'Receipt']), rows, sumOf(rows, 'amount'));
}
function walletBalances(d) {
  const rows = c(d, 'students').filter((s) => Number(s.wallet_balance)).map((s) => ({ student: s.full_name, adm: s.admission_no, balance: Number(s.wallet_balance), held: Number(s.held_amount) || 0 })).sort(by('balance', -1));
  return table(cols(['student', 'Student'], ['adm', 'Adm no'], ['balance', 'Balance'], ['held', 'Held for pre-orders']), rows, sumOf(rows, 'balance', 'held'), 'What the school owes students, at the last update.');
}
function lowBalances(d) {
  const limit = Number(d.canteen && d.canteen.low_balance_alert) || 0;
  const rows = c(d, 'students').filter((s) => s.status === 'active' && Number(s.wallet_balance) < limit).map((s) => ({ student: s.full_name, adm: s.admission_no, balance: Number(s.wallet_balance) })).sort(by('balance'));
  return table(cols(['student', 'Student'], ['adm', 'Adm no'], ['balance', 'Balance']), rows, null, `Wallets below ${limit}.`);
}
function loyalty(d) {
  const rows = c(d, 'students').filter((s) => s.loyalty_points).map((s) => ({ student: s.full_name, adm: s.admission_no, points: s.loyalty_points })).sort(by('points', -1));
  return table(cols(['student', 'Student'], ['adm', 'Adm no'], ['points', 'Points']), rows, { points: rows.reduce((s, r) => s + r.points, 0) });
}
function preorders(d) {
  const st = students(d);
  const rows = c(d, 'preorders').filter((p) => p.pickup_day >= d.from && p.pickup_day <= addDays(d.to, 30)).map((p) => ({ pickup_day: p.pickup_day, collection_no: p.collection_no, student: (st[p.student_id] || {}).full_name || '?', ordered_by: p.ordered_by_name, total: Number(p.total), status: p.status })).sort(by('pickup_day', -1));
  return table(cols(['pickup_day', 'Pick-up day'], ['collection_no', 'Collection no'], ['student', 'Student'], ['ordered_by', 'Ordered by'], ['total', 'Total'], ['status', 'Status']), rows);
}
function queries(d) {
  const st = students(d);
  const rows = c(d, 'queries').filter((x) => inWhen(d, x.created_at)).map((x) => ({ when: when(x.created_at), student: (st[x.student_id] || {}).full_name || '?', message: x.message, status: x.status, answer: x.answer || '' })).sort(by('when', -1));
  return table(cols(['when', 'When'], ['student', 'Student'], ['message', 'Query'], ['status', 'Status'], ['answer', 'Answer']), rows);
}
function shiftCloses(d) {
  const rows = c(d, 'shifts').filter((s) => inPeriod(d, s.day)).map((s) => ({ day: s.day, person: s.user_name, outlet: outletName(d, s.outlet_id), sales: Number(s.sales_cash_expected), topups: Number(s.topup_cash_expected), counted: Number(s.counted_cash), variance: Number(s.variance), note: s.note || '' })).sort(by('day', -1));
  return table(cols(['day', 'Day'], ['person', 'Person'], ['outlet', 'Outlet'], ['sales', 'Cash sales'], ['topups', 'Cash top-ups'], ['counted', 'Counted'], ['variance', 'Difference'], ['note', 'Note']), rows, sumOf(rows, 'sales', 'topups', 'counted', 'variance'));
}
function notices(d) {
  const rows = c(d, 'notices').filter((x) => inWhen(d, x.created_at)).map((x) => ({ when: when(x.created_at), channel: x.channel, to: x.address || x.recipient_type, message: x.title || x.template, status: x.status })).sort(by('when', -1));
  return table(cols(['when', 'When'], ['channel', 'Channel'], ['to', 'To'], ['message', 'Message'], ['status', 'Status']), rows);
}
function supplierOrders(d) {
  const rows = c(d, 'orders').filter((x) => inWhen(d, x.created_at)).map((x) => ({ when: when(x.created_at), po_no: x.po_no, supplier: x.supplier_name, total: Number(x.total), status: x.status, sent_via: x.sent_via || '' })).sort(by('when', -1));
  return table(cols(['when', 'When'], ['po_no', 'Order no'], ['supplier', 'Supplier'], ['total', 'Total'], ['status', 'Status'], ['sent_via', 'Sent by']), rows, sumOf(rows, 'total'));
}
function supplierDetails(d) {
  return table(cols(['name', 'Supplier'], ['contact', 'Contact person'], ['phone', 'Phone'], ['email', 'Email']), c(d, 'suppliers').map((s) => ({ name: s.name, contact: s.contact_person || '', phone: s.phone || '', email: s.email || '' })).sort(by('name')));
}
function canteenAudit(d) {
  const rows = c(d, 'audit').filter((x) => inWhen(d, x.created_at)).map((x) => ({ when: when(x.created_at), by: x.actor_name, action: x.action, what: x.entity, description: typeof x.detail === 'string' ? x.detail : x.detail ? JSON.stringify(x.detail) : '' })).sort(by('when', -1));
  return table(cols(['when', 'When'], ['by', 'By'], ['action', 'Action'], ['what', 'On'], ['description', 'Detail']), rows);
}

// ------------------------------------------------------------------------------------------------ suppliers
const supplierOf = (d, id) => (d.suppliers || []).find((x) => x.id === id) || null;
function purchasesBySupplier(d) {
  const sum = {};
  Object.entries(d.days).forEach(([day, rows]) => {
    if (!inPeriod(d, day)) return;
    Object.entries(rows).forEach(([key, r]) => {
      if (!key.startsWith('sup:')) return;
      const t = sum[key.slice(4)] || (sum[key.slice(4)] = { count: 0, spend: 0, owed: 0, last: '' });
      t.count += r.count || 0; t.spend += r.spend || 0; t.owed += r.owed || 0;
      if (r.spend > 0 && day > t.last) t.last = day;
    });
  });
  const all = Object.values(sum).reduce((s, t) => s + t.spend, 0);
  const rows = Object.entries(sum).filter(([, t]) => t.count || t.spend).map(([id, t]) => ({ supplier: (supplierOf(d, id) || {}).name || 'Removed supplier', count: t.count, spend: money(t.spend),
    share: all > 0 ? Math.round((t.spend / all) * 100) : 0, owed: money(t.owed), last: t.last })).sort(by('spend', -1));
  return table(cols(['supplier', 'Supplier'], ['count', 'Purchases'], ['spend', 'Amount bought'], ['share', 'Share %'], ['owed', 'Of which Lipa Later'], ['last', 'Last purchase']), rows, sumOf(rows, 'spend', 'owed'),
    'Only purchases where a supplier was chosen are counted.');
}
function supplierItems(d) {
  const rows = d.items.filter((i) => i.active && i.supplier_id).map((i) => {
    const has = i.avg_cost !== null && i.avg_cost !== undefined;
    return { supplier: (supplierOf(d, i.supplier_id) || {}).name || 'Removed supplier', item: i.name, buy: has ? i.avg_cost : '', sell: i.price, margin: has ? money(cents(i.price) - cents(i.avg_cost)) : '',
      percent: has && i.price > 0 ? Math.round(((i.price - i.avg_cost) / i.price) * 100) : '', qty: isService(i) ? '' : q(i.qty_m) };
  }).sort((a, b) => a.supplier.localeCompare(b.supplier) || a.item.localeCompare(b.item));
  return table(cols(['supplier', 'Supplier'], ITEM, ['buy', 'Buying price'], ['sell', 'Selling price'], ['margin', 'Profit each'], ['percent', 'Margin %'], ['qty', 'In stock']), rows);
}
function supplierReorder(d) {
  const rows = lowList(d).map((i) => {
    const sp = supplierOf(d, i.supplier_id) || {};
    return { supplier: sp.name || 'No supplier chosen', phone: sp.phone || '', item: i.name, qty: q(i.qty_m), level: i.reorder, order: Math.max(0, Math.ceil(i.reorder * 2 - Math.max(i.qty_m, 0) / 1000)) };
  }).sort((a, b) => a.supplier.localeCompare(b.supplier) || a.item.localeCompare(b.item));
  return table(cols(['supplier', 'Supplier'], ['phone', 'Phone'], ITEM, ['qty', 'In stock'], ['level', 'Reorder level'], ['order', 'Suggested order']), rows);
}
function supplierBalances(d) {
  const sum = {};
  (d.supplierDebts || []).forEach((x) => {
    const name = x.purchase.supplier_name || '?';
    const t = sum[name] || (sum[name] = { supplier: name, phone: x.purchase.supplier_phone || '', purchases: 0, owed: 0, overdue: 0, due: '' });
    t.purchases += 1; t.owed += cents(x.balance); if (x.days_overdue > 0) t.overdue += cents(x.balance);
    if (!t.due || x.purchase.due_date < t.due) t.due = x.purchase.due_date;
  });
  const rows = Object.values(sum).map((t) => ({ ...t, owed: money(t.owed), overdue: money(t.overdue) })).sort(by('owed', -1));
  return table(cols(['supplier', 'Supplier'], ['phone', 'Phone'], ['purchases', 'Unpaid purchases'], ['owed', 'Amount owed'], ['overdue', 'Overdue'], ['due', 'Earliest due']), rows, sumOf(rows, 'owed', 'overdue'));
}

// ------------------------------------------------------------------------------------------------ the list
// needs: 'items' = the business keeps an item list (not Calculator only) · 'canteen' = school canteen only. dated: false = "as it stands now", no period.
const r = (id, group, title, build, needs = null, dated = true) => ({ id, group, title, build, needs, dated });
export const REPORTS = [
  r('daily-sales', 'Sales', 'Daily sales', (d) => grouped(d, (x) => x, 'Day')),
  r('weekly-sales', 'Sales', 'Weekly sales', (d) => grouped(d, weekOf, 'Week')),
  r('monthly-sales', 'Sales', 'Monthly sales', (d) => grouped(d, (x) => x.slice(0, 7), 'Month')),
  r('annual-sales', 'Sales', 'Annual sales (months kept on this phone)', (d) => grouped(d, (x) => x.slice(0, 4), 'Year')),
  r('total-sales', 'Sales', 'Total sales value and payment records', totalSales),
  r('sales-by-person', 'Sales', 'Sales by attendant', (d) => byPerson(d, false)),
  r('shift-takings', 'Sales', 'Takings per person per day', (d) => byPerson(d, true)),
  r('product-sales', 'Sales', 'Product sales analysis', productSales, 'items'),
  r('category-sales', 'Sales', 'Sales by category', categorySales, 'items'),
  r('best-sellers', 'Sales', 'Best sellers', bestSellers, 'items'),
  r('profit-loss', 'Money', 'Profit and loss', profitLoss),
  r('total-purchases', 'Money', 'Total purchase value', totalPurchases),
  r('expenses', 'Money', 'Expenses by type', expenses),
  r('customer-debts', 'Money', 'Customer debts (Lipa Later)', customerDebts, null, false),
  r('supplier-debts', 'Money', 'Supplier debts (Lipa Later)', supplierDebts, null, false),
  r('supplier-purchases', 'Suppliers', 'Purchases by supplier', purchasesBySupplier),
  r('supplier-margins', 'Suppliers', 'Supplier items and margins', supplierItems, 'items', false),
  r('supplier-reorder', 'Suppliers', 'Reorder by supplier', supplierReorder, 'items', false),
  r('supplier-balances', 'Suppliers', 'Amounts owed to suppliers', supplierBalances, null, false),
  r('employees', 'People', 'Employee details', employees, null, false),
  r('stock-levels', 'Stock', 'Current stock levels and value', stockLevels, 'items', false),
  r('stock-movement', 'Stock', 'Stock movement', stockMove, 'items'),
  r('reorder', 'Stock', 'Reorder level', reorderLevel, 'items', false),
  r('suggested-order', 'Stock', 'Suggested purchase order', suggestedOrder, 'items', false),
  r('available', 'Stock', 'Available products', available, 'items', false),
  r('out-of-stock', 'Stock', 'Out of stock', outOfStock, 'items', false),
  r('expiring', 'Stock', 'Product expiry', expiring, 'items', false),
  r('expired', 'Stock', 'Expired items', expired, 'items', false),
  r('damaged', 'Stock', 'Damaged and written-off goods', damaged, 'items'),
  r('count-variance', 'Stock', 'Stock count variance and discrepancies', countVariance, 'items'),
  r('slow-stock', 'Stock', 'Slow-moving and dead stock', slow, 'items'),
  r('stock-audit', 'Stock', 'Stock audit trail', stockAudit, 'items'),
  r('student-details', 'Students', 'Student details', studentDetails, 'canteen', false),
  r('student-purchases', 'Students', 'Student purchase history', studentPurchases, 'canteen'),
  r('wallet-transactions', 'Wallet', 'Wallet transactions and statements', walletTxns, 'canteen'),
  r('wallet-balances', 'Wallet', 'Wallet float (balances)', walletBalances, 'canteen', false),
  r('wallet-topups', 'Wallet', 'Wallet top-ups', topups, 'canteen'),
  r('cash-trail', 'Wallet', 'Top-up handover and cash', cashTrail, 'canteen'),
  r('low-balances', 'Wallet', 'Low balances', lowBalances, 'canteen', false),
  r('loyalty', 'Students', 'Loyalty points', loyalty, 'canteen', false),
  r('preorders', 'Students', 'Pre-orders', preorders, 'canteen'),
  r('queries', 'Students', 'Parent queries', queries, 'canteen'),
  r('outlet-sales', 'Canteen', 'Sales by outlet', outletSales, 'canteen'),
  r('shift-closes', 'Canteen', 'Shift close', shiftCloses, 'canteen'),
  r('supplier-details', 'Canteen', 'Supplier details', supplierDetails, 'canteen', false),
  r('supplier-orders', 'Canteen', 'Supplier orders sent', supplierOrders, 'canteen'),
  r('notices', 'Canteen', 'Notification delivery log', notices, 'canteen'),
  r('canteen-audit', 'Canteen', 'Audit trail', canteenAudit, 'canteen'),
];

/** The reports a business has: everything for its type and way of selling. */
export const reportsFor = ({ canteen = false, items = false }) => REPORTS.filter((x) => x.needs === null || (x.needs === 'items' && items) || (x.needs === 'canteen' && canteen));

export function buildReport(id, data) {
  const def = REPORTS.find((x) => x.id === id);
  return def ? def.build(data) : null;
}

/** The rows matching a typed search (any column). Totals are dropped while searching, as they are for the whole table. */
export function searchReport(result, text) {
  const needle = String(text || '').trim().toLowerCase();
  if (!needle) return result;
  return { ...result, totals: null, rows: result.rows.filter((row) => Object.values(row).some((v) => String(v).toLowerCase().includes(needle))) };
}
