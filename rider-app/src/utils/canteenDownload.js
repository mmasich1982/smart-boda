// rider-app/src/utils/canteenDownload.js
// SMART BIZNA RELEASE 5.0: hand a downloaded file (the Parent statement PDF) to the person. In the web PWA it is saved through the browser; where there is no browser
// download (a native build) it answers false and the screen says the statement can be downloaded from the web app.
export const canSaveFile = () => typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';

/** @returns {boolean} true when the browser was asked to save the file */
export function saveBlob(blob, filename) {
  if (!canSaveFile() || !blob) return false;
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  } catch { return false; }
}

export default { canSaveFile, saveBlob };
