// rider-app/src/utils/canteenShare.js
// SMART BIZNA RELEASE 5.0: share a piece of text (a purchase order) and open a mail program. Works in the web PWA (Web Share, else the clipboard) and on a phone (Share sheet).
import { Share, Linking, Platform } from 'react-native';

/** @returns {Promise<'shared'|'copied'|'failed'>} */
export async function shareText(text) {
  try {
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && navigator.share) { await navigator.share({ text }); return 'shared'; }
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return 'copied'; }
      return 'failed';
    }
    const r = await Share.share({ message: text });
    return r && r.action === Share.dismissedAction ? 'failed' : 'shared';
  } catch { return 'failed'; }
}

/** Open a mailto: link (the server's mailto_fallback). */
export async function openMailto(url) {
  try { if (Platform.OS === 'web' && typeof window !== 'undefined') { window.location.href = url; return true; } await Linking.openURL(url); return true; } catch { return false; }
}

export default { shareText, openMailto };
