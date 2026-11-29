// rider-app/src/hooks/useShortcuts.js
// The shortcut icons for one Smart Bizna screen, worked out from the saved profile (so it is right offline and follows a permission change at the next sync).
// RELEASE 4.2: useReportTiles gives the full-width Lipa Later report tile shown directly above the shortcut icons on New Sale/Service and Record Purchase.
import { useBusinessProfile } from './useBusiness';
import { businessHomeTiles } from '../utils/userTypeRouting';
import { shortcutsFor, reportTilesFor } from '../utils/businessShortcuts';

export default function useShortcuts(current) {
  const { profile } = useBusinessProfile();
  return profile ? shortcutsFor(current, businessHomeTiles(profile)) : [];
}

/** The Lipa Later report tile (a list of one, or none) for screen `current` ('sale' | 'purchase'). */
export function useReportTiles(current) {
  const { profile } = useBusinessProfile();
  return profile ? reportTilesFor(current, businessHomeTiles(profile)) : [];
}
