'use client';
import { inMongolia, parseMapLink } from '@retail/shared/schemas/branch';
import { Crosshair, MapPin } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { describedBy, FormField } from '@/components/patterns/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const LocationMap = dynamic(() => import('./location-map'), {
  ssr: false,
  loading: () => <div className="h-72 w-full animate-pulse rounded-sm border border-border bg-surface-sunken" />,
});

/**
 * Салбарын байршил гурван аргаар (04 §8): газрын зураг дээр дарах/чирэх, Google Maps-ийн холбоос буулгах,
 * координат шууд бичих. Хаяг хайх (geocoding) үнэгүй найдвартай эх байхгүй тул хийхгүй.
 */
export function LocationPicker({
  initialLat,
  initialLng,
  latError,
  lngError,
}: {
  initialLat: string;
  initialLng: string;
  latError?: string | undefined;
  lngError?: string | undefined;
}) {
  const t = useTranslations('branches.location');
  const [lat, setLat] = useState(initialLat);
  const [lng, setLng] = useState(initialLng);
  const [link, setLink] = useState('');
  const [note, setNote] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [locating, setLocating] = useState(false);

  const latN = Number(lat);
  const lngN = Number(lng);
  const point = lat !== '' && lng !== '' && inMongolia(latN, lngN) ? { lat: latN, lng: lngN } : null;

  const set = (p: { lat: number; lng: number }) => {
    setLat(String(p.lat));
    setLng(String(p.lng));
  };

  const onLink = (text: string) => {
    setLink(text);
    if (!text.trim()) return setNote(null);
    const p = parseMapLink(text);
    if (p) {
      set(p);
      setNote({ tone: 'ok', text: t('linkParsed') });
    } else {
      setNote({ tone: 'err', text: /goo\.gl|app\.goo/.test(text) ? t('linkShort') : t('linkFailed') });
    }
  };

  const locate = () => {
    if (!navigator.geolocation) return setNote({ tone: 'err', text: t('geoFailed') });
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const p = {
          lat: Math.round(pos.coords.latitude * 1e6) / 1e6,
          lng: Math.round(pos.coords.longitude * 1e6) / 1e6,
        };
        if (!inMongolia(p.lat, p.lng)) return setNote({ tone: 'err', text: t('outside') });
        set(p);
        setNote({ tone: 'ok', text: t('geoDone') });
      },
      () => {
        setLocating(false);
        setNote({ tone: 'err', text: t('geoFailed') });
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-1 flex items-center gap-2 text-base font-semibold">
        <MapPin aria-hidden size={16} className="text-muted" />
        {t('title')}
      </legend>
      <p className="-mt-2 text-sm text-muted">{t('lead')}</p>

      <LocationMap value={point} onPick={set} label={t('mapLabel')} />

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <FormField id="mapLink" label={t('link')} hint={note?.tone === 'ok' ? undefined : t('linkHint')}>
          <Input
            id="mapLink"
            value={link}
            onChange={(e) => onLink(e.target.value)}
            placeholder="https://maps.google.com/…"
            autoComplete="off"
            inputMode="url"
            aria-describedby="mapLink-hint mapLink-note"
          />
        </FormField>
        <div className="flex items-end">
          <Button variant="secondary" onClick={locate} disabled={locating} className="w-full sm:w-auto">
            <Crosshair aria-hidden size={16} />
            {t('useMyLocation')}
          </Button>
        </div>
      </div>
      {note ? (
        <p
          id="mapLink-note"
          className={note.tone === 'ok' ? 'text-sm text-success' : 'text-sm text-danger'}
          aria-live="polite"
        >
          {note.text}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="lat" label={t('lat')} error={latError}>
          <Input
            id="lat"
            name="lat"
            value={lat}
            onChange={(e) => setLat(e.target.value.trim())}
            inputMode="decimal"
            placeholder="47.918"
            className="num"
            aria-invalid={!!latError}
            aria-describedby={describedBy('lat', latError)}
          />
        </FormField>
        <FormField id="lng" label={t('lng')} error={lngError}>
          <Input
            id="lng"
            name="lng"
            value={lng}
            onChange={(e) => setLng(e.target.value.trim())}
            inputMode="decimal"
            placeholder="106.917"
            className="num"
            aria-invalid={!!lngError}
            aria-describedby={describedBy('lng', lngError)}
          />
        </FormField>
      </div>
      {point || lat || lng ? (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            setLat('');
            setLng('');
            setLink('');
            setNote(null);
          }}
        >
          {t('clear')}
        </Button>
      ) : null}
    </fieldset>
  );
}
