// rider-app/src/utils/canteenImagePick.js
// SMART BIZNA RELEASE 5.0: choose a picture file and give it back as base64 (no data: prefix), as POST /canteen/items/{id}/image wants.
// This is a web PWA feature (a file chooser). Where there is no document (a native build without an image picker) it answers { unsupported: true }.
const MAX_BYTES = 5 * 1024 * 1024;

export const canPickImage = () => typeof document !== 'undefined' && typeof FileReader !== 'undefined';

/** @returns {Promise<{data_base64?:string, name?:string, cancelled?:boolean, unsupported?:boolean, tooBig?:boolean}>} */
export function pickImageBase64({ camera = false } = {}) {
  if (!canPickImage()) return Promise.resolve({ unsupported: true });
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/png,image/jpeg,image/webp';
    if (camera) { input.accept = 'image/*'; input.setAttribute('capture', 'environment'); }
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return resolve({ cancelled: true });
      if (file.size > MAX_BYTES) return resolve({ tooBig: true });
      const reader = new FileReader();
      reader.onload = () => resolve({ data_base64: String(reader.result || '').replace(/^data:[^,]*,/, ''), name: file.name });
      reader.onerror = () => resolve({ cancelled: true });
      reader.readAsDataURL(file);
    };
    input.oncancel = () => resolve({ cancelled: true });
    input.click();
  });
}

export default { canPickImage, pickImageBase64 };
