// rider-app/src/components/canteen/CanteenImage.js
// SMART BIZNA RELEASE 5.5: an item picture. The picture now has a PUBLIC, fingerprinted address (item.picture_url, e.g. /catalogue/pictures/<fingerprint>.webp), so a plain <Image> shows it with no sign-in
// header (the web build ignores image headers, which is why pictures never appeared on the sales screen in 5.0). The picture is loaded from `url` (or `item.picture_url`); a 5.0-style `image` map is still
// understood and then loaded with the sign-in headers as before. No picture, a 404 or no internet shows the category placeholder (never a broken image). `refreshKey` (any value) re-loads a picture at once
// after an upload: the address changes with the picture, so the new one shows immediately.
import React, { useEffect, useState } from 'react';
import { View, Text, Image } from 'react-native';
import { absoluteUrl } from '../../offline/canteenClient';
import { placeholderIcon } from '../../utils/canteenRules';
import { pictureSource } from './CanteenImage.pure';
import { currentPictures, onPicturesChanged, pictureItemId } from '../../offline/canteenPictures';

export { pictureSource };

export default function CanteenImage({ url, image, item, categories, client, size = 256, box = 64, radius = 10, refreshKey }) {
  const src = pictureSource({ url, image, item, size });
  const [headers, setHeaders] = useState(null);
  const [failed, setFailed] = useState(false);
  // the copy kept on this phone comes first: a picture just taken, or one downloaded earlier (so it shows without internet)
  const [kept, setKept] = useState(null);
  const itemId = pictureItemId(item);
  useEffect(() => {
    let on = true;
    const look = () => { const k = currentPictures(); if (k) k.dataFor(itemId, src.uri).then((v) => { if (on) setKept(v); }).catch(() => {}); else if (on) setKept(null); };
    look();
    const off = onPicturesChanged(look);
    return () => { on = false; off(); };
  }, [itemId, src.uri]);
  useEffect(() => { setFailed(false); }, [src.uri, refreshKey]);
  useEffect(() => {
    let on = true;
    if (client && src.uri && src.needsAuth) client.imageHeaders().then((h) => on && setHeaders(h)).catch(() => on && setHeaders({}));
    return () => { on = false; };
  }, [client, src.uri, src.needsAuth]);
  const fromNet = kept === null && !!src.uri && !failed && (!src.needsAuth || !client || headers);
  const ready = !!kept || fromNet;
  const uri = kept || (fromNet ? absoluteUrl(src.uri) : null);
  return (
    <View style={{ width: box, height: box, borderRadius: radius, backgroundColor: '#fff', borderWidth: 1, borderColor: '#eceaf4', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {ready
        ? <Image source={{ uri, headers: !kept && src.needsAuth ? (headers || undefined) : undefined }} onError={() => setFailed(true)} style={{ width: box, height: box }} resizeMode="contain" accessibilityLabel={item && item.name} />
        : <Text style={{ fontSize: Math.round(box * 0.5) }} accessibilityLabel={item && item.name}>{placeholderIcon(item, categories)}</Text>}
    </View>
  );
}
