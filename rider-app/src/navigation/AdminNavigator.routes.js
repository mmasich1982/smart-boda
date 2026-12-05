// rider-app/src/navigation/AdminNavigator.routes.js
// ADMIN APP: the screen names the AdminNavigator registers. Kept as plain data so a test can check every menu route has a screen without a phone.
export const ADMIN_ROUTES = {
  AdminHome: 1, AdminMenu: 1, AdminDashboard: 1, ActiveRiders: 1, IndividualRiders: 1,
  RegisterBusiness: 1, BusinessesList: 1, BusinessesMap: 1, TilePermissions: 1, BusinessTypes: 1, StatementRequests: 1, ManageGroups: 1, IncomingAdditions: 1,
  AdminCanteenPick: 1, AdminCanteenCatalogue: 1, AdminCanteenHome: 1, AdminCanteenItems: 1, AdminCanteenItem: 1, AdminCanteenList: 1,      // RELEASE 5.5: School Canteen menu
};
export default ADMIN_ROUTES;
