// admin-console/src/api/canteen.js
// SMART BIZNA RELEASE 5.5 adds the shared catalogue calls at the end of this file.
// Smart Bizna Release 5.0 School Canteen: Smart Bizna Admin API (docs/CANTEEN_API.md section 2).
// Uses the shared axios client (httpOnly cookie session). Every write carries a client_id so a retry is never applied twice.
import client from './client';

const base = (businessId) => `/admin/canteen/${encodeURIComponent(businessId)}`;
const get = async (url, params) => (await client.get(url, { params })).data;
const post = async (url, body) => (await client.post(url, body)).data;
const patch = async (url, body) => (await client.patch(url, body)).data;
const put = async (url, body) => (await client.put(url, body)).data;
const del = async (url, params) => (await client.delete(url, { params })).data;

// A fresh id for each new write (retries of the same form submission reuse the id the form holds).
export function newClientId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `c-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// Picker and global
export const listCanteenBusinesses = () => get('/admin/canteen/businesses');
export const listIntegrationClients = () => get('/admin/canteen/integration-clients');
export const createIntegrationClient = (body) => post('/admin/canteen/integration-clients', body);
export const updateIntegrationClient = (id, body) => patch(`/admin/canteen/integration-clients/${id}`, body);

// Settings and outlets
export const getSettings = (b) => get(`${base(b)}/settings`);
export const saveSettings = (b, body) => put(`${base(b)}/settings`, body);
export const listOutlets = (b) => get(`${base(b)}/outlets`);
export const createOutlet = (b, body) => post(`${base(b)}/outlets`, body);
export const updateOutlet = (b, id, body) => patch(`${base(b)}/outlets/${id}`, body);

// Catalogue
export const listUnits = (b) => get(`${base(b)}/units`);
export const createUnit = (b, body) => post(`${base(b)}/units`, body);
export const updateUnit = (b, id, body) => patch(`${base(b)}/units/${id}`, body);
export const listCategories = (b) => get(`${base(b)}/categories`);
export const createCategory = (b, body) => post(`${base(b)}/categories`, body);
export const updateCategory = (b, id, body) => patch(`${base(b)}/categories/${id}`, body);
export const listSuppliers = (b) => get(`${base(b)}/suppliers`);
export const createSupplier = (b, body) => post(`${base(b)}/suppliers`, body);
export const updateSupplier = (b, id, body) => patch(`${base(b)}/suppliers/${id}`, body);

export const listItems = (b, params) => get(`${base(b)}/items`, params);
export const getItem = (b, id) => get(`${base(b)}/items/${id}`);
export const createItem = (b, body) => post(`${base(b)}/items`, body);
export const updateItem = (b, id, body) => patch(`${base(b)}/items/${id}`, body);
export const saveItemPrices = (b, id, body) => put(`${base(b)}/items/${id}/prices`, body);
export const uploadItemImage = (b, id, segment, dataBase64) => post(`${base(b)}/items/${id}/image`, { segment, data_base64: dataBase64 });
export const removeItemImage = (b, id, segment) => del(`${base(b)}/items/${id}/image`, { segment });
export const loadStarterCatalogue = (b) => post(`${base(b)}/starter-catalogue`, {});

// Students
export const listStudents = (b, params) => get(`${base(b)}/students`, params);
export const createStudent = (b, body) => post(`${base(b)}/students`, body);
export const updateStudent = (b, id, body) => patch(`${base(b)}/students/${id}`, body);
export const importStudents = (b, csvText, dryRun) => post(`${base(b)}/students/import`, { csv_text: csvText, dry_run: !!dryRun });
export const addGuardian = (b, studentId, body) => post(`${base(b)}/students/${studentId}/guardians`, body);
export const removeGuardian = (b, studentId, guardianId) => del(`${base(b)}/students/${studentId}/guardians/${guardianId}`);

// Wallet (view and the one-off opening balance only; no top-up or refund for the Admin)
export const getStudentWallet = (b, studentId, params) => get(`${base(b)}/students/${studentId}/wallet`, params);
export const postOpeningBalance = (b, body) => post(`${base(b)}/wallet/opening-balance`, body);

// Stock
export const getStockLevels = (b, outletId) => get(`${base(b)}/stock/levels`, { outlet_id: outletId });
export const listStockCounts = (b, params) => get(`${base(b)}/stock/counts`, params);
export const getStockCount = (b, id) => get(`${base(b)}/stock/counts/${id}`);
export const createStockCount = (b, body) => post(`${base(b)}/stock/counts`, body);
export const saveStockCountLines = (b, id, lines) => put(`${base(b)}/stock/counts/${id}/lines`, { lines });
export const postStockCount = (b, id) => post(`${base(b)}/stock/counts/${id}/post`, {});

// Notification delivery
export const listOutbox = (b, params) => get(`${base(b)}/outbox`, params);

// Reports (same shape as the staff endpoint: {title, columns:[{key,label}], rows, totals}); wallet-statement needs student_id.
export const getReport = (b, name, params) => get(`${base(b)}/reports/${encodeURIComponent(name)}`, params);

// Release 5.5: the shared catalogue, one picture per product (/admin/catalogue/...)
export const listCatalogue = (params) => get('/admin/catalogue/items', params);
export const createCatalogueItem = (body) => post('/admin/catalogue/items', body);
export const uploadCataloguePicture = (id, dataBase64) => post(`/admin/catalogue/items/${id}/picture`, { data_base64: dataBase64 });
export const removeCataloguePicture = (id) => del(`/admin/catalogue/items/${id}/picture`);
export const bulkCataloguePictures = (zipBase64) => post('/admin/catalogue/bulk-zip', { zip_base64: zipBase64 });
export const seedCatalogueStarter = () => post('/admin/catalogue/seed-starter', {});
export const convertLegacyPictures = (limit = 200) => post(`/admin/catalogue/convert-legacy?limit=${limit}`, {});
