'use client';

import { BookOpenText, LayoutGrid, Menu, Search, Tag } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

type TabLink = {
  href: string;
  label: string;
  icon: typeof LayoutGrid;
  match: (pathname: string) => boolean;
};

export function MobileTabBar() {
  const t = useTranslations('navigation');
  const locale = useLocale();
  const ar = locale === 'ar';
  const pathname = usePathname();
  const { setOpenMobile, openMobile } = useSidebar();

  const tabs: TabLink[] = [
    {
      href: '/',
      label: t('home'),
      icon: LayoutGrid,
      match: (p) => p === '/'
    },
    {
      href: '/search',
      label: t('search'),
      icon: Search,
      match: (p) => p.startsWith('/search')
    },
    {
      href: '/quran',
      label: t('quran'),
      icon: BookOpenText,
      match: (p) => p.startsWith('/quran')
    },
    {
      href: '/topics',
      label: ar ? 'الموضوعات' : 'Topics',
      icon: Tag,
      match: (p) => p.startsWith('/topics')
    }
  ];

  const isSecondaryRoute =
    !tabs.some((tab) => tab.match(pathname)) && pathname !== '/';

  return (
    <nav
      aria-label={ar ? 'التنقل السريع للجوال' : 'Mobile quick navigation'}
      className="fluent-acrylic pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-border md:hidden"
    >
      <div className="grid h-14 grid-cols-5 items-stretch">
        {tabs.map(({ href, label, icon: Icon, match }) => {
          const active = match(pathname);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors duration-150 active:scale-[0.96]',
                active
                  ? 'text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-auto top-0 h-[3px] w-7 rounded-b-full bg-primary"
                />
              )}
              <Icon
                className="size-5 shrink-0"
                strokeWidth={active ? 2.25 : 1.75}
                aria-hidden="true"
              />
              <span className="max-w-full truncate leading-tight whitespace-nowrap">
                {label}
              </span>
            </Link>
          );
        })}

        <button
          type="button"
          onClick={() => setOpenMobile(true)}
          aria-expanded={openMobile}
          aria-label={ar ? 'المزيد من الأقسام' : 'More sections'}
          className={cn(
            'relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors duration-150 active:scale-[0.96]',
            isSecondaryRoute || openMobile
              ? 'text-primary'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {(isSecondaryRoute || openMobile) && (
            <span
              aria-hidden="true"
              className="absolute inset-x-auto top-0 h-[3px] w-7 rounded-b-full bg-primary"
            />
          )}
          <Menu
            className="size-5 shrink-0"
            strokeWidth={isSecondaryRoute || openMobile ? 2.25 : 1.75}
            aria-hidden="true"
          />
          <span className="max-w-full truncate leading-tight whitespace-nowrap">
            {ar ? 'المزيد' : 'More'}
          </span>
        </button>
      </div>
    </nav>
  );
}
