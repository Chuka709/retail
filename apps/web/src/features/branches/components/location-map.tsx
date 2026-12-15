'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Marker, Map as MlMap } from 'maplibre-gl';
import { useEffect, useEffectEvent, useRef } from 'react';

/**
 * MapLibre + OpenFreeMap (түлхүүргүй, үнэгүй, хязгааргүй; tile нь OpenFreeMap-ийн CDN-ээс шууд браузерт
 * ирэх тул Vercel/Supabase-ийн egress-д орохгүй). Зөвхөн салбарын маягтад next/dynamic(ssr:false)-ээр ачаална.
 * Хандалт: газрын зураг нэмэлт хэрэгсэл — координатын талбар, «Холбоос буулгах» нь гараар бүрэн ажиллана.
 */
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;
/**
 * MapLibre v6: bundler (Next/Turbopack) дотор worker-ийн замыг өөрөө олж чаддаггүй тул
 * vector tile задлагдахгүй, газрын зураг хоосон/хар харагддаг. Албан ёсны Next.js заавраар
 * worker-ийг bundler-ээр тусад нь гаргаж, замыг нь заана (өөрийн домэйноос, blob шаардахгүй).
 */
const WORKER_URL = new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString();
const UB: [number, number] = [106.917, 47.918];
const MN_BOUNDS: [[number, number], [number, number]] = [
  [86.5, 41.0],
  [121.0, 52.8],
];

function prefersDark(): boolean {
  const theme = document.documentElement.dataset.theme;
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

type Refs = {
  map: { current: MlMap | null };
  marker: { current: Marker | null };
  ctor: { current: typeof Marker | null };
};

function placeMarker(r: Refs, p: { lat: number; lng: number }, onDrag: (p: { lat: number; lng: number }) => void) {
  const m = r.map.current;
  const Ctor = r.ctor.current;
  if (!m || !Ctor) return;
  if (!r.marker.current) {
    const el = document.createElement('div');
    el.className = 'size-5 rounded-full border-2 border-surface bg-primary shadow-card';
    const mk = new Ctor({ element: el, draggable: true }).setLngLat([p.lng, p.lat]).addTo(m);
    mk.on('dragend', () => {
      const ll = mk.getLngLat();
      onDrag({ lat: Math.round(ll.lat * 1e6) / 1e6, lng: Math.round(ll.lng * 1e6) / 1e6 });
    });
    r.marker.current = mk;
  } else {
    r.marker.current.setLngLat([p.lng, p.lat]);
  }
}

export default function LocationMap({
  value,
  onPick,
  label,
}: {
  value: { lat: number; lng: number } | null;
  onPick: (p: { lat: number; lng: number }) => void;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const markerCtor = useRef<typeof Marker | null>(null);
  const pick = useEffectEvent((p: { lat: number; lng: number }) => onPick(p));
  const initial = useEffectEvent(() => value);

  useEffect(() => {
    let cancelled = false;
    void import('maplibre-gl').then((ml) => {
      if (cancelled || !box.current) return;
      ml.setWorkerUrl(WORKER_URL);
      markerCtor.current = ml.Marker;
      const start = initial();
      const m = new ml.Map({
        container: box.current,
        style: prefersDark() ? STYLES.dark : STYLES.light,
        center: start ? [start.lng, start.lat] : UB,
        zoom: start ? 15 : 11,
        maxBounds: MN_BOUNDS,
        attributionControl: { compact: true },
        cooperativeGestures: true, // хуудас гүйлгэхэд газрын зураг барихгүй
      });
      m.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
      m.on('click', (e) => {
        pick({ lat: Math.round(e.lngLat.lat * 1e6) / 1e6, lng: Math.round(e.lngLat.lng * 1e6) / 1e6 });
      });
      map.current = m;
      if (start) placeMarker({ map, marker, ctor: markerCtor }, start, pick);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  // Гаднаас (талбар, холбоос, «Миний байршил») өөрчлөгдөхөд тэмдэглэгээ, төвийг шинэчилнэ.
  useEffect(() => {
    if (!value) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    placeMarker({ map, marker, ctor: markerCtor }, value, pick);
    const m = map.current;
    if (m && !m.getBounds().contains([value.lng, value.lat])) {
      m.easeTo({ center: [value.lng, value.lat], zoom: Math.max(m.getZoom(), 14) });
    }
  }, [value]);

  return (
    <div
      ref={box}
      role="application"
      aria-label={label}
      className="h-72 w-full overflow-hidden rounded-sm border border-border bg-surface-sunken"
    />
  );
}
