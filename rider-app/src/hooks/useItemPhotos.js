// rider-app/src/hooks/useItemPhotos.js
// SMART BIZNA: the pictures this phone holds for a list of items, ready to show (works offline).
import { useEffect, useState } from 'react';
import store from '../offline/businessRepository';

export default function useItemPhotos(items) {
  const key = (items || []).map((i) => i.photo).filter(Boolean).join(',');
  const [photos, setPhotos] = useState({});
  useEffect(() => {
    let alive = true;
    if (!key || !store.getPhotos) return undefined;
    Promise.resolve(store.getPhotos(key.split(','))).then((p) => { if (alive && p) setPhotos(p); }).catch(() => {});
    return () => { alive = false; };
  }, [key]);
  return photos;
}
