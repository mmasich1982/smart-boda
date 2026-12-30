// rider-app/src/utils/itemPhoto.js
// SMART BIZNA: take a picture of an item with the phone's camera (or choose one), shrunk to a small JPEG so it can be kept on the phone and shared.
// This is the installed web app: the file input with `capture` opens the camera. A build without a document answers { unsupported: true }.
const SIDE = 320;                                  // the longest side, in pixels
export const canTakePhoto = () => typeof document !== 'undefined' && typeof Image !== 'undefined';

const shrink = (url) => new Promise((resolve) => {
  const img = new Image();
  img.onload = () => {
    const k = Math.min(1, SIDE / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * k); canvas.height = Math.round(img.height * k);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    resolve({ data_base64: canvas.toDataURL('image/jpeg', 0.65).replace(/^data:[^,]*,/, '') });
  };
  img.onerror = () => resolve({ failed: true });
  img.src = url;
});

/** @returns {Promise<{data_base64?:string, cancelled?:boolean, unsupported?:boolean, failed?:boolean}>} */
export function takePhoto({ camera = true } = {}) {
  if (!canTakePhoto()) return Promise.resolve({ unsupported: true });
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    if (camera) input.setAttribute('capture', 'environment');
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return resolve({ cancelled: true });
      const url = URL.createObjectURL(file);
      return shrink(url).then((r) => { URL.revokeObjectURL(url); resolve(r); });
    };
    input.oncancel = () => resolve({ cancelled: true });
    input.click();
  });
}
