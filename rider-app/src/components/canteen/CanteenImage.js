// rider-app/src/components/canteen/CanteenImage.js
// SMART BIZNA RELEASE 5.0: an item picture. The picture routes need the sign-in token, so the request carries the headers the client gives (staff: rider token +
// X-Business-Id; parent/student: their own token). A missing picture, a 404 or no internet shows the category placeholder instead (never a broken image).
import React, { useEffect, useState } from 'react';
import { View, Text, Image } from 'react-native';
import { absoluteUrl } from '../../offline/canteenClient';
import { placeholderIcon } from '../../utils/canteenRules';

export default function CanteenImage({ image, item, categories, client, size = 256, box = 64, radius = 10 }) {
  const [headers, setHeaders] = useState(null);
  const [failed, setFailed] = useState(false);
  const url = image && (image[size] || image[String(size)] || image[256] || image['256'] || image[96] || image['96']);
  useEffect(() => { let on = true; setFailed(false); if (client && url) client.imageHeaders().then((h) => on && setHeaders(h)).catch(() => on && setHeaders({})); return () => { on = false; }; }, [client, url]);
  const ready = !!url && !failed && (!client || headers);
  return (
    <View style={{ width: box, height: box, borderRadius: radius, backgroundColor: '#f0eff7', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {ready
        ? <Image source={{ uri: absoluteUrl(url), headers: headers || undefined }} onError={() => setFailed(true)} style={{ width: box, height: box }} resizeMode="cover" accessibilityLabel={item && item.name} />
        : <Text style={{ fontSize: Math.round(box * 0.5) }} accessibilityLabel={item && item.name}>{placeholderIcon(item, categories)}</Text>}
    </View>
  );
}
