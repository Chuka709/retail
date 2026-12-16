'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type {
  CircleLayerSpecification,
  GeoJSONSource,
  GeoJSONSourceSpecification,
  Map as MlMap,
  Popup,
} from 'maplibre-gl';
import { useEffect, useEffectEvent, useRef } from 'react';

export type MapBranch = {
  id: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  net: number | null;
  text: string;
};

/**
 * Салбаруудын борлуулалт газрын зураг дээр: тойргийн талбай ∝ борлуулалт (√), брэндийн үндсэн өнгө,
 * өгөгдөл ирээгүй салбар саарал жижиг цэг. MapLibre + OpenFreeMap (түлхүүргүй, tile нь CDN-ээс шууд
 * браузерт ирдэг тул Vercel/Supabase-ийн egress-д орохгүй). Зөвхөн харагдах үед ачаална (next/dynamic).
 */
const STYLES = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;
const WORKER_URL = new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString();
const UB: [number, number] = [106.917, 47.918];

function prefersDark(): boolean {
  const theme = document.documentElement.dataset.theme;
  if (theme === 'dark') return true;
  if (theme === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Сайтын горим (цайвар/бараан) өөрчлөгдөхөд дуудна: data-theme шинж эсвэл системийн тохиргоо. */
function onThemeChange(cb: () => void): () => void {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', cb);
  return () => {
    mo.disconnect();
    mq.removeEventListener('change', cb);
  };
}

function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function toGeoJson(items: MapBranch[]) {
  const max = Math.max(0, ...items.map((b) => b.net ?? 0));
  return {
    type: 'FeatureCollection' as const,
    features: items.map((b) => ({
      type: 'Feature' as const,
      id: b.id,
      geometry: { type: 'Point' as const, coordinates: [b.lng, b.lat] },
      properties: {
        id: b.id,
        title: `${b.code} · ${b.name}`,
        text: b.text,
        has: b.net !== null,
        // Талбай борлуулалттай пропорциональ: радиус = 6..28 px √-ээр
        r: b.net === null || max <= 0 ? 5 : 6 + 22 * Math.sqrt(Math.max(0, b.net) / max),
      },
    })),
  };
}

export default function BranchMap({ items, label }: { items: MapBranch[]; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const popup = useRef<Popup | null>(null);
  const data = useEffectEvent(() => toGeoJson(items));
  const bounds = useEffectEvent(() => items.map((b) => [b.lng, b.lat] as [number, number]));

  useEffect(() => {
    let cancelled = false;
    let stopTheme: (() => void) | null = null;
    void import('maplibre-gl').then((ml) => {
      if (cancelled || !box.current) return;
      ml.setWorkerUrl(WORKER_URL);
      let dark = prefersDark();
      const m = new ml.Map({
        container: box.current,
        style: dark ? STYLES.dark : STYLES.light,
        center: UB,
        zoom: 10,
        attributionControl: { compact: true },
        cooperativeGestures: true,
      });
      // Эх сурвалжийн (OpenFreeMap © OpenMapTiles…) мэдээлэл анхнаасаа «i» товч болж хураагдана;
      // товч дарахад гарна (лицензийн шаардлага хэвээр).
      const collapseAttrib = () =>
        box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      m.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
      popup.current = new ml.Popup({ closeButton: false, offset: 12 });
      map.current = m;
      const pts = bounds();
      if (pts.length > 1) {
        const b = pts.reduce((acc, p) => acc.extend(p), new ml.LngLatBounds(pts[0], pts[0]));
        m.fitBounds(b, { padding: 48, maxZoom: 14, duration: 0 });
      } else if (pts.length === 1 && pts[0]) {
        m.jumpTo({ center: pts[0], zoom: 13 });
      }
      // Салбарын давхарга — өнгийг тухайн үеийн горимын CSS хувьсагчаас авна.
      const branchLayer = (): CircleLayerSpecification => ({
        id: 'branches',
        type: 'circle',
        source: 'branches',
        paint: {
          'circle-radius': ['get', 'r'],
          'circle-color': ['case', ['get', 'has'], cssVar('--primary', '#2563eb'), cssVar('--text-subtle', '#94a3b8')],
          'circle-opacity': ['case', ['get', 'has'], 0.75, 0.9],
          'circle-stroke-width': 2,
          'circle-stroke-color': cssVar('--surface', '#ffffff'),
        },
      });
      const branchSource = (): GeoJSONSourceSpecification => ({ type: 'geojson', data: data() });
      m.once('style.load', () => {
        m.addSource('branches', branchSource());
        m.addLayer(branchLayer());
      });
      m.on('load', () => {
        collapseAttrib();
        const show = (e: {
          features?: { properties: Record<string, unknown> }[];
          lngLat: { lng: number; lat: number };
        }) => {
          const f = e.features?.[0];
          if (!f || !popup.current) return;
          const el = document.createElement('div');
          el.className = 'text-sm text-text';
          const title = document.createElement('div');
          title.className = 'font-medium';
          title.textContent = String(f.properties.title ?? '');
          const text = document.createElement('div');
          text.className = 'num text-muted';
          text.textContent = String(f.properties.text ?? '');
          el.append(title, text);
          popup.current.setLngLat(e.lngLat).setDOMContent(el).addTo(m);
        };
        m.on('mousemove', 'branches', (e) => {
          m.getCanvas().style.cursor = 'pointer';
          show(e);
        });
        m.on('mouseleave', 'branches', () => {
          m.getCanvas().style.cursor = '';
          popup.current?.remove();
        });
        m.on('click', 'branches', show);
      });
      // Горим солиход газрын зургийг дахин үүсгэхгүй, зөвхөн style-ыг солино (diff). Хоёр style нэг
      // tile эх сурвалжтай тул tile дахин татахгүй, хөтөчийн кэшээс шууд.
      stopTheme = onThemeChange(() => {
        const next = prefersDark();
        if (next === dark) return;
        dark = next;
        // Шинэ style-д салбарын давхаргыг шууд оруулна: diff амжилттай бол tile, эх сурвалж хэвээр үлдэнэ.
        m.setStyle(dark ? STYLES.dark : STYLES.light, {
          diff: true,
          transformStyle: (_prev, next) => ({
            ...next,
            sources: { ...next.sources, branches: branchSource() },
            layers: [...next.layers, branchLayer()],
          }),
        });
      });
    });
    return () => {
      cancelled = true;
      stopTheme?.();
      popup.current?.remove();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Шинэчлэлт (polling)-ийн дараа зөвхөн өгөгдлийг солино, газрын зургийг дахин үүсгэхгүй.
  useEffect(() => {
    const src = map.current?.getSource('branches') as GeoJSONSource | undefined;
    src?.setData(toGeoJson(items));
  }, [items]);

  return <div ref={box} role="img" aria-label={label} className="h-80 w-full overflow-hidden rounded-sm lg:h-96" />;
}
