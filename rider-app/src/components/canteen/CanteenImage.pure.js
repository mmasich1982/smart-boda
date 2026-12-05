// rider-app/src/components/canteen/CanteenImage.pure.js
// SMART BIZNA RELEASE 5.5: which address a picture loads from (no React Native, so it can be tested without a phone).
/** The address to load and whether it needs the sign-in headers. */
export function pictureSource({ url, image, item, size = 256 }) {
  const pub = url || (item && (item.picture_url || item.image_url)) || null;
  if (pub && /^\/?catalogue\/pictures\//.test(String(pub).replace(/^https?:\/\/[^/]+/, ''))) return { uri: pub, needsAuth: false };
  if (pub && /^(https?:|data:|blob:)/.test(pub)) return { uri: pub, needsAuth: false };
  const old = image && (image[size] || image[String(size)] || image[256] || image['256'] || image[96] || image['96']);
  const any = old || pub;
  return any ? { uri: any, needsAuth: true } : { uri: null, needsAuth: false };
}

