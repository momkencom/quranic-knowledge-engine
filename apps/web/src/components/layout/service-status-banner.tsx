'use client';

import { useEffect, useState } from 'react';
import { WifiOff, Wrench } from 'lucide-react';
import { useLocale } from 'next-intl';
import { StatusAlert } from '@/components/shared';

interface HealthPayload {
  maintenanceMode?: boolean;
  maintenanceBannerEn?: string;
  maintenanceBannerAr?: string;
}

export function ServiceStatusBanner() {
  const locale = useLocale();
  const ar = locale === 'ar';
  const [offline, setOffline] = useState(false);
  const [maintenance, setMaintenance] = useState<{ en: string; ar: string } | null>(null);

  useEffect(() => {
    let active = true;
    const check = () => {
      void fetch('/v1/health', { cache: 'no-store' })
        .then(async (res) => {
          if (!active) return;
          setOffline(!res.ok);
          if (res.ok) {
            try {
              const data = (await res.json()) as HealthPayload;
              if (!active) return;
              if (data.maintenanceMode) {
                setMaintenance({
                  en:
                    data.maintenanceBannerEn ||
                    'Scheduled maintenance is currently underway. Read access remains available.',
                  ar:
                    data.maintenanceBannerAr ||
                    'تُجرى حالياً أعمال صيانة مجدولة. القراءة والبحث متاحان.'
                });
              } else {
                setMaintenance(null);
              }
            } catch {
              if (active) setMaintenance(null);
            }
          }
        })
        .catch(() => {
          if (active) setOffline(true);
        });
    };
    check();
    const timer = window.setInterval(check, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  if (offline) {
    return (
      <StatusAlert
        tone="error"
        icon={<WifiOff className="size-4" />}
        className="rounded-none border-x-0 border-t-0 px-4 py-2.5 text-center"
      >
        <p className="w-full text-center text-xs font-medium">
          {ar
            ? 'خدمة البيانات غير متاحة حالياً. قد لا تظهر نتائج البحث أو المجموعات أو طابور المراجعة.'
            : 'The backend API is currently offline. Search, collections, and review workflows may be unavailable.'}
        </p>
      </StatusAlert>
    );
  }

  if (maintenance) {
    return (
      <StatusAlert
        tone="info"
        icon={<Wrench className="size-4 text-primary" />}
        className="rounded-none border-x-0 border-t-0 bg-accent/60 px-4 py-2.5 text-center"
      >
        <p className="w-full text-center text-xs font-medium text-foreground">
          {ar ? maintenance.ar : maintenance.en}
        </p>
      </StatusAlert>
    );
  }

  return null;
}
