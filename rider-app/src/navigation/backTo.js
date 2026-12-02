// rider-app/src/navigation/backTo.js
// SMART BIZNA: go BACK to a screen that is already in the stack, instead of pushing a second copy of it.
//
// Why this exists: in React Navigation 7, navigation.navigate('X') only reuses X when X is the screen you are already on. From any other screen it
// PUSHES a new X. So Transactions -> Void -> (done) navigate('BusinessTransactions') left the stack as
//   History, Transactions, Void, Transactions(new)
// and pressing Back on Transactions landed on Void again. backTo() removes the screens above the existing one, so the stack is
//   History, Transactions
// and Back from Transactions goes to Financial History as it should. The screen's own params (e.g. the chosen period) are kept.
export function backTo(navigation, name, fallback = 'BusinessHome') {
  const target = name || fallback;
  const state = navigation.getState && navigation.getState();
  const routes = (state && state.routes) || [];
  const index = state && typeof state.index === 'number' ? state.index : routes.length - 1;
  const previous = routes[index - 1];
  if (previous && previous.name === target) { navigation.goBack(); return; }                       // the normal case: the screen we came from
  if (routes.some((r) => r.name === target)) { navigation.navigate({ name: target, pop: true, merge: true }); return; }   // it is further down: pop to it
  navigation.navigate(target);                                                                       // not in the stack at all (e.g. opened from a saved link)
}
