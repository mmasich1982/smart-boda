// rider-app/src/hooks/useCanteenText.js
// SMART BIZNA RELEASE 5.0: the canteen words in English or Kiswahili. The language is the one the person chose in the app (useTranslation().languageCode: 'en' or 'sw');
// every canteen string lives in i18n/canteenStrings.js (first-draft Kiswahili, to be reviewed by a native speaker).
import { useCallback } from 'react';
import { useTranslation } from '../i18n/LocalizationProvider';
import { tr, hasKey, setCanteenLanguage } from '../i18n/canteenStrings';

export function useCT() {
  let lang = 'en';
  try { lang = (useTranslation().languageCode || 'en'); } catch { lang = 'en'; }      // eslint-disable-line react-hooks/rules-of-hooks
  setCanteenLanguage(lang);      // the plain t(key) of canteenStrings.js follows the same language
  const t = useCallback((key, vars) => tr(lang, key, vars), [lang]);
  return { t, lang };
}

/** One calm sentence for any error: no internet, a known 409/403 code from the contract, the server's own message, or a generic line. */
export function errMsg(t, e) {
  if (!e) return '';
  if (e.network) return t('err.network');
  if (e.code && hasKey(`err.${e.code}`)) return t(`err.${e.code}`);
  if (e.message && !/^Request failed/.test(e.message)) return e.message;
  if (e.status === 403) return t('err.forbidden');
  return t('err.generic');
}

export default { useCT, errMsg };
