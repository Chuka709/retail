'use client';
import { Camera, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';

/** Хөтчийн BarcodeDetector (Chrome/Edge Android, Chrome desktop). TS-ийн lib-д хараахан байхгүй. */
type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];

/**
 * Утас, таблетын камераар бар код уншуулах. USB уншигчгүй кассанд. Дэмжихгүй хөтөч (iPhone Safari)
 * дээр товч харагдахгүй — бар кодыг гараар бичнэ. Камерын зөвшөөрлийг зөвхөн дарсан үед асууна.
 */
export function CameraScanner({ onCode, disabled }: { onCode: (code: string) => void; disabled?: boolean }) {
  const t = useTranslations('pos.camera');
  const [supported, setSupported] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  // Эцэг компонент дахин рендерлэхэд камер дахин асахгүй: сүүлийн onCode-ийг ref-ээр
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => setSupported('BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia), []);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (stopped || !video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const Ctor = (window as unknown as { BarcodeDetector: DetectorCtor }).BarcodeDetector;
        const detector = new Ctor({ formats: FORMATS });
        const tick = async () => {
          if (stopped || !video.current) return;
          const found = await detector.detect(video.current).catch(() => []);
          const code = found[0]?.rawValue?.trim();
          if (code) {
            onCodeRef.current(code);
            setOpen(false);
            return;
          }
          timer = window.setTimeout(tick, 250);
        };
        void tick();
      } catch {
        setError(t('denied'));
        setOpen(false);
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      for (const track of stream?.getTracks() ?? []) track.stop();
    };
  }, [open, t]);

  if (!supported) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        onClick={() => {
          setError(null);
          setOpen((o) => !o);
        }}
        disabled={disabled}
        aria-pressed={open}
      >
        {open ? <X aria-hidden size={16} /> : <Camera aria-hidden size={16} />}
        {open ? t('close') : t('open')}
      </Button>
      {open ? (
        <video
          ref={video}
          className="aspect-video w-full rounded-md bg-surface-sunken object-cover"
          muted
          playsInline
        />
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </div>
  );
}
