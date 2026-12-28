'use client';

import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  ClipboardCheck,
  Compass,
  Database,
  GitCompareArrows,
  History,
  Layers,
  LogIn,
  Scale,
  Search,
  Settings,
  Shapes,
  Tags,
  Upload,
  Users
} from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { EmptyState, KpiCard, PageHeader } from '@/components/shared';
import {
  CorpusCoverageChart,
  type CoverageBucket
} from '@/components/dashboard/corpus-coverage-chart';
import { formatDateTimeUtc, formatNumber } from '@/lib/format';
import type { CurrentUserSummary } from '@/lib/qke-current-user';
import { loadLastRead, type LastReadPosition } from '@/lib/reading-position';

export type DashboardActivityItem = {
  id: string;
  kind: 'import' | 'review' | 'license';
  titleAr: string;
  titleEn: string;
  meta: string;
  status: string;
  timestamp: string | null;
};

export type SurahCoverageRow = {
  number: number;
  nameAr: string;
  nameEn: string;
  revelation: 'makkah' | 'madinah';
  indexed: number;
  total: number;
};

export type DashboardStats = {
  verses: number;
  referenceVerses: number;
  words: number;
  collections: number;
  datasets: number;
  approvedDatasets: number;
  pendingReviews: number;
  reviewedAnalyses: number;
  activeUsers: number | null;
  makkanIndexed: number;
  makkanTotal: number;
  madinanIndexed: number;
  madinanTotal: number;
  coverageBuckets: CoverageBucket[];
  topSurahs: SurahCoverageRow[];
  recentActivity: DashboardActivityItem[];
  qulDatasetsTotal?: number;
  qulDatasetsApproved?: number;
  qulDatasetsHeld?: number;
  scriptEditionsCount?: number;
  topicsCount?: number;
  similarAyahsCount?: number;
  mutashabihatCount?: number;
  divisionsCount?: number;
  curatedThemesCount?: number;
  verseSource?: 'batch' | 'qul';
};

function statusBadgeVariant(status: string): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'imported' || status === 'reviewed' || status === 'approved') return 'default';
  if (status === 'rejected' || status === 'failed') return 'destructive';
  if (status === 'restricted' || status === 'pending') return 'secondary';
  return 'outline';
}

function activityIcon(kind: DashboardActivityItem['kind']) {
  if (kind === 'import') return <Upload className="size-3.5 text-primary" />;
  if (kind === 'review') return <ClipboardCheck className="size-3.5 text-primary" />;
  return <Scale className="size-3.5 text-primary" />;
}

export function DashboardOverview({
  locale,
  stats,
  currentUser
}: {
  locale: string;
  stats: DashboardStats | null;
  currentUser: CurrentUserSummary | null;
}) {
  const ar = locale === 'ar';
  const Arrow = ar ? ArrowLeft : ArrowRight;
  const [lastRead, setLastRead] = useState<LastReadPosition | null>(null);

  useEffect(() => {
    setLastRead(loadLastRead());
  }, []);

  const perms = new Set(currentUser?.permissions ?? []);
  const canReview = perms.has('qke.morphology.review.read');
  const canLicenses = perms.has('qke.morphology.license.review');
  const canUsers = perms.has('qke.users.manage');
  const canSettings = perms.has('qke.mcp.manage') || perms.has('qke.users.manage');
  const canManageDatasets =
    perms.has('qke.quran.import') ||
    perms.has('qke.morphology.review.decide') ||
    perms.has('qke.users.manage') ||
    perms.has('qke.mcp.manage');

  const versesPct = stats
    ? Math.min(100, Math.round((stats.verses / Math.max(1, stats.referenceVerses)) * 1000) / 10)
    : 0;
  const makkanPct = stats
    ? Math.min(100, Math.round((stats.makkanIndexed / Math.max(1, stats.makkanTotal)) * 1000) / 10)
    : 0;
  const madinanPct = stats
    ? Math.min(100, Math.round((stats.madinanIndexed / Math.max(1, stats.madinanTotal)) * 1000) / 10)
    : 0;

  const workflows = [
    {
      icon: Search,
      title: ar ? 'البحث القرآني' : 'Quran search',
      description: ar
        ? 'بحث فوري في الآيات والكلمات مع تطبيع اختياري وتمييز مطابقات وروابط مباشرة للقارئ.'
        : 'Search verses and words with optional normalization, safe highlights, and deep reader links.',
      href: '/search',
      action: ar ? 'فتح البحث' : 'Open search',
      disablePrefetch: false
    },
    {
      icon: BookOpenText,
      title: ar ? 'قارئ القرآن الكريم' : 'Quran reader',
      description: ar
        ? 'تصفح السور الـ 114 بالوضع المتصل أو آية بآية مع روابط الموضوعات والمتشابهات.'
        : 'Read all 114 surahs in verse or continuous view with linked topics and mutashabihat.',
      href: '/quran',
      action: ar ? 'فتح القارئ' : 'Open reader',
      disablePrefetch: false
    },
    {
      icon: Shapes,
      title: ar ? 'مجموعات الأنماط' : 'Pattern collections',
      description: ar
        ? 'استعرض مجموعات الأنماط النصية التي استوفت المراجعة العلمية والاعتماد.'
        : 'Browse textual pattern collections that passed scholarly review and publication.',
      href: '/collections',
      action: ar ? 'عرض المجموعات' : 'View collections',
      disablePrefetch: false
    },
    {
      icon: Tags,
      title: ar ? 'الموضوعات القرآنية' : 'Quranic topics',
      description: ar
        ? 'فهرس الموضوعات والأنطولوجيا القرآنية مرتبطاً بالآيات ومحدّثاً من بيانات QUL.'
        : 'Thematic and ontology index linked directly to surah and ayah coordinates.',
      href: '/topics',
      action: ar ? 'تصفح الموضوعات' : 'Explore topics',
      disablePrefetch: false
    },
    canManageDatasets && {
      icon: Layers,
      title: ar ? 'إدارة بيانات QUL والمعرفة' : 'QUL datasets & CRUD',
      description: ar
        ? 'إدارة الموضوعات والآيات المتشابهة والتقسيمات ومتابعة المصادر المجازة والموقوفة.'
        : 'Curate topics, similar ayahs, divisions, and inspect imported vs. license-held QUL datasets.',
      href: '/admin/datasets',
      action: ar ? 'إدارة البيانات' : 'Manage datasets',
      disablePrefetch: true
    },
    canReview && {
      icon: ClipboardCheck,
      title: ar ? 'مراجعة التحليلات الصرفية' : 'Morphology review queue',
      description: ar
        ? 'تحقق من إسناد الكلمات والجذور والإحالات المصدرية قبل اعتماد أي تحليل.'
        : 'Inspect word provenance, lemmas, roots, and citations before recording decisions.',
      href: '/review/morphology',
      action: ar ? 'فتح طابور المراجعة' : 'Open review queue',
      disablePrefetch: true
    },
    canLicenses && {
      icon: Scale,
      title: ar ? 'حوكمة تراخيص المصادر' : 'Source license governance',
      description: ar
        ? 'سجّل مجموعات البيانات المرشحة ووثّق شروط الاستخدام التجاري وإعادة التوزيع.'
        : 'Register candidate datasets and audit commercial-use and redistribution terms.',
      href: '/admin/morphology/licenses',
      action: ar ? 'إدارة التراخيص' : 'Manage licenses',
      disablePrefetch: true
    },
    canUsers && {
      icon: Users,
      title: ar ? 'إدارة المستخدمين والأدوار' : 'Users & roles',
      description: ar
        ? 'دعوة المراجعين وتفعيل الحسابات وتوزيع صلاحيات النسخة المستقلة.'
        : 'Invite reviewers, toggle account status, and assign single-instance roles.',
      href: '/admin/users',
      action: ar ? 'إدارة المستخدمين' : 'Manage users',
      disablePrefetch: true
    },
    canSettings && {
      icon: Settings,
      title: ar ? 'الإعدادات والتهيئة' : 'Settings & configurations',
      description: ar
        ? 'ضبط سياسات المنصة، وضع الصيانة، مفاتيح التهيئة المخصصة، وتشخيص البيئة.'
        : 'Configure workspace defaults, maintenance notices, custom keys, and runtime diagnostics.',
      href: '/admin/settings',
      action: ar ? 'فتح الإعدادات' : 'Open settings',
      disablePrefetch: true
    }
  ].filter(Boolean) as Array<{
    icon: typeof Search;
    title: string;
    description: string;
    href: string;
    action: string;
    disablePrefetch: boolean;
  }>;

  return (
    <div className="container-shell space-y-5 py-4 sm:space-y-6 sm:py-6 md:py-8">
      <PageHeader
        eyebrow={
          ar
            ? 'مِداد · خادم المعرفة القرآنية المستقل'
            : 'Midad · Single-instance Quranic knowledge cloud'
        }
        title={ar ? 'لوحة المعلومات' : 'Dashboard'}
        description={
          currentUser
            ? ar
              ? `مرحباً ${currentUser.displayName}. راقب تغطية الفهرس والنشاط الأخير ومسارات العمل المتاحة لصلاحياتك.`
              : `Welcome back, ${currentUser.displayName}. Monitor corpus coverage, recent activity, and your permitted workflows.`
            : ar
              ? 'منصة موثقة للبحث القرآني وقراءة المصحف واستكشاف الأنماط النصية ومراجعة الصرف.'
              : 'Evidence-first platform for Quran search, reading, textual patterns, and scholarly review.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm">
              <Link href="/search">
                <Search className="size-4" />
                {ar ? 'البحث القرآني' : 'Search Quran'}
              </Link>
            </Button>
            <Button variant="outline" asChild size="sm">
              <Link href="/quran">
                <BookOpenText className="size-4" />
                {ar ? 'القارئ' : 'Reader'}
              </Link>
            </Button>
            {!currentUser ? (
              <Button variant="outline" asChild size="sm">
                <Link href="/review/morphology/login" prefetch={false}>
                  <LogIn className="size-4" />
                  {ar ? 'دخول المراجع' : 'Sign in'}
                </Link>
              </Button>
            ) : null}
          </div>
        }
      />

      <Tabs defaultValue="overview" dir={ar ? 'rtl' : 'ltr'} className="space-y-5">
        <TabsList variant="line" className="w-full justify-start sm:w-auto">
          <TabsTrigger value="overview">{ar ? 'نظرة عامة' : 'Overview'}</TabsTrigger>
          <TabsTrigger value="coverage">{ar ? 'تغطية المصحف' : 'Corpus coverage'}</TabsTrigger>
          <TabsTrigger value="activity">{ar ? 'النشاط الأخير' : 'Activity'}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-5 sm:space-y-6">
          {/* 4-column Fluent 2 KPI grid (2-col on mobile for crisp thumb scanning) */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <KpiCard
              title={ar ? 'الآيات المفهرسة' : 'Indexed verses'}
              value={stats ? formatNumber(stats.verses) : '—'}
              subtitle={
                stats
                  ? ar
                    ? `${formatNumber(versesPct)}% من ${formatNumber(stats.referenceVerses)} آية · ${stats.verseSource === 'qul' ? 'نصوص QUL العثمانية' : 'دفعة الفهرسة'}`
                    : `${formatNumber(versesPct)}% of ${formatNumber(stats.referenceVerses)} verses · ${stats.verseSource === 'qul' ? 'QUL Uthmani script' : 'Indexed batch'}`
                  : ar
                    ? 'قاعدة البيانات غير متاحة'
                    : 'Database unavailable'
              }
              icon={<BookOpenText className="size-4" />}
              footer={<Progress value={versesPct} className="h-1.5" aria-label={ar ? 'نسبة تغطية الآيات' : 'Verse coverage'} />}
            />
            <KpiCard
              title={ar ? 'مواضع الكلمات' : 'Word occurrences'}
              value={stats ? formatNumber(stats.words) : '—'}
              subtitle={
                stats?.verseSource === 'qul'
                  ? ar
                    ? 'مفهرسة كلمة بكلمة من مصدر QUL'
                    : 'From QUL word-by-word Uthmani edition'
                  : ar
                    ? 'مرتبطة بالدفعات المستوردة الموثقة'
                    : 'Tied to verified import batches'
              }
              icon={<Database className="size-4" />}
            />
            <KpiCard
              title={ar ? 'البيانات المعرفية المدمجة' : 'Knowledge links'}
              value={
                stats
                  ? formatNumber(
                      (stats.topicsCount ?? 0) +
                        (stats.similarAyahsCount ?? 0) +
                        (stats.mutashabihatCount ?? 0) +
                        (stats.divisionsCount ?? 0)
                    )
                  : '—'
              }
              subtitle={
                stats
                  ? ar
                    ? `${formatNumber(stats.topicsCount ?? 0)} موضوعاً · ${formatNumber(stats.mutashabihatCount ?? 0)} متشابهات · ${formatNumber(stats.pendingReviews)} مراجعة معلّقة`
                    : `${formatNumber(stats.topicsCount ?? 0)} topics · ${formatNumber(stats.mutashabihatCount ?? 0)} mutashabihat · ${formatNumber(stats.pendingReviews)} pending reviews`
                  : undefined
              }
              icon={<ClipboardCheck className="size-4" />}
            />
            <KpiCard
              title={ar ? 'مصادر البيانات والإصدارات' : 'Datasets & editions'}
              value={stats ? formatNumber(stats.datasets) : '—'}
              subtitle={
                stats
                  ? ar
                    ? `${formatNumber(stats.approvedDatasets)} مجازاً · ${formatNumber(stats.qulDatasetsHeld ?? 0)} بانتظار الترخيص · ${formatNumber(stats.scriptEditionsCount ?? 0)} إصدارات`
                    : `${formatNumber(stats.approvedDatasets)} imported · ${formatNumber(stats.qulDatasetsHeld ?? 0)} license-held · ${formatNumber(stats.scriptEditionsCount ?? 0)} scripts`
                  : undefined
              }
              icon={<Scale className="size-4" />}
            />
          </div>

          {/* Live QUL knowledge & script editions row */}
          {stats ? (
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <Card className="flex flex-col justify-between gap-2 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{ar ? 'الموضوعات القرآنية' : 'Quranic topics'}</span>
                  <Tags className="size-3.5 text-primary" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold tabular-nums">{formatNumber(stats.topicsCount ?? 0)}</span>
                  <Link href="/topics" className="text-xs font-medium text-primary hover:underline">
                    {ar ? 'تصفح' : 'Explore'}
                  </Link>
                </div>
              </Card>

              <Card className="flex flex-col justify-between gap-2 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{ar ? 'المتشابهات والآيات المتشابهة' : 'Mutashabihat & similar'}</span>
                  <GitCompareArrows className="size-3.5 text-primary" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold tabular-nums">
                    {formatNumber(stats.mutashabihatCount ?? 0)}
                    <span className="ms-1.5 text-xs font-normal text-muted-foreground">
                      · {formatNumber(stats.similarAyahsCount ?? 0)} {ar ? 'زوجاً' : 'pairs'}
                    </span>
                  </span>
                  <Link href="/mutashabihat" className="text-xs font-medium text-primary hover:underline">
                    {ar ? 'استعرض' : 'Browse'}
                  </Link>
                </div>
              </Card>

              <Card className="flex flex-col justify-between gap-2 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{ar ? 'تقسيمات القرآن' : 'Quran divisions'}</span>
                  <Compass className="size-3.5 text-primary" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold tabular-nums">{formatNumber(stats.divisionsCount ?? 0)}</span>
                  <Link href="/divisions" className="text-xs font-medium text-primary hover:underline">
                    {ar ? 'الأجزاء والركوع' : 'Juz & Ruku'}
                  </Link>
                </div>
              </Card>

              <Card className="flex flex-col justify-between gap-2 p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{ar ? 'إصدارات الرسم النصي' : 'Script editions'}</span>
                  <Layers className="size-3.5 text-primary" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold tabular-nums">
                    {formatNumber(stats.scriptEditionsCount ?? 0)}
                  </span>
                  <Link href="/quran" className="text-xs font-medium text-primary hover:underline">
                    {ar ? 'القارئ' : 'Reader'}
                  </Link>
                </div>
              </Card>
            </div>
          ) : null}

          {/* 7-column overview split (shadcn-admin signature layout) */}
          <div className="grid gap-4 lg:grid-cols-7">
            <Card className="gap-4 p-5 lg:col-span-4">
              <CardHeader className="p-0">
                <CardTitle className="text-base">
                  {ar ? 'تغطية الفهرس حسب مجموعات السور' : 'Corpus coverage by surah range'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'مقارنة عدد الآيات المفهرسة حالياً بإجمالي الآيات المرجعي عبر السور الـ 114.'
                    : 'Live indexed verse counts compared against the standard 114-surah reference totals.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0 pt-2">
                {stats ? (
                  <CorpusCoverageChart data={stats.coverageBuckets} locale={locale} />
                ) : (
                  <EmptyState
                    icon={<Database className="size-5 text-muted-foreground" />}
                    title={ar ? 'تعذر تحميل بيانات التغطية' : 'Coverage data unavailable'}
                  />
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col gap-4 p-5 lg:col-span-3">
              <CardHeader className="p-0">
                <CardTitle className="text-base">
                  {ar ? 'أحدث الأحداث' : 'Recent activity'}
                </CardTitle>
                <CardDescription className="text-xs">
                  {ar
                    ? 'عمليات الاستيراد وقرارات المراجعة وتحديثات التراخيص الفعلية.'
                    : 'Actual import batches, review decisions, and license updates.'}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 p-0">
                {!stats || stats.recentActivity.length === 0 ? (
                  <EmptyState
                    className="min-h-56 py-8"
                    icon={<History className="size-5 text-muted-foreground" />}
                    title={ar ? 'لا توجد أحداث مسجلة بعد' : 'No activity recorded yet'}
                    description={
                      ar
                        ? 'ستظهر هنا دفعات استيراد المصحف وقرارات المراجعة وتراخيص المصادر فور تسجيلها.'
                        : 'Import batches, review decisions, and license events appear here as they are recorded.'
                    }
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {stats.recentActivity.slice(0, 6).map((item) => (
                      <li key={`${item.kind}-${item.id}`} className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                        <Avatar className="mt-0.5 size-8 shrink-0 border border-border bg-muted/60">
                          <AvatarFallback className="bg-transparent">
                            {activityIcon(item.kind)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-sm font-medium text-foreground">
                              {ar ? item.titleAr : item.titleEn}
                            </p>
                            <Badge variant={statusBadgeVariant(item.status)} className="shrink-0 text-[10px]">
                              {item.status}
                            </Badge>
                          </div>
                          <p className="truncate text-xs text-muted-foreground">{item.meta}</p>
                          <p className="font-mono text-[11px] tabular-nums text-muted-foreground" dir="ltr">
                            {formatDateTimeUtc(item.timestamp)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Secondary row: opening verse + quick workflows */}
          <div className="grid gap-4 lg:grid-cols-7">
            <Card className="flex flex-col justify-between gap-4 p-6 lg:col-span-3">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  {lastRead
                    ? ar
                      ? 'متابعة القراءة'
                      : 'Continue reading'
                    : ar
                      ? 'سورة الفاتحة'
                      : 'Al-Fatihah'}
                </span>
                <span className="font-mono tabular-nums" dir="ltr">
                  {lastRead
                    ? `${String(lastRead.surah).padStart(2, '0')}:${String(lastRead.ayah ?? 1).padStart(2, '0')}`
                    : '01:01'}
                </span>
              </div>
              {lastRead ? (
                <div className="my-3 space-y-2 text-center">
                  <p className="font-arabic text-3xl font-semibold text-foreground" dir="rtl">
                    {lastRead.nameAr ? `سورة ${lastRead.nameAr}` : `${ar ? 'سورة' : 'Surah'} ${lastRead.surah}`}
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {ar
                      ? `الآية ${formatNumber(lastRead.ayah ?? 1)}`
                      : `${lastRead.nameEn ? `${lastRead.nameEn} · ` : ''}Ayah ${formatNumber(lastRead.ayah ?? 1)}`}
                  </p>
                </div>
              ) : (
                <p className="quran-text my-4 text-center text-3xl leading-[2.2] text-foreground">
                  بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ
                </p>
              )}
              <div>
                <Separator className="mb-3" />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  {lastRead ? (
                    <>
                      <span>{ar ? 'متابعة من آخر موضع' : 'Last opened position'}</span>
                      <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                        <Link
                          href={`/quran?surah=${lastRead.surah}${lastRead.ayah ? `&ayah=${lastRead.ayah}` : ''}`}
                        >
                          {ar ? 'متابعة القراءة' : 'Continue reading'}
                          <Arrow className="size-3.5" />
                        </Link>
                      </Button>
                    </>
                  ) : (
                    <>
                      <span>{ar ? 'نقطة انطلاق القارئ الموثق' : 'Reference opening verse'}</span>
                      <Button variant="link" size="sm" asChild className="h-auto px-0 text-xs">
                        <Link href="/quran?surah=1&ayah=1">
                          {ar ? 'افتح في القارئ' : 'Open in reader'}
                          <Arrow className="size-3.5" />
                        </Link>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>

            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-4">
              {workflows.slice(0, 6).map(({ icon: Icon, title, description, href, action, disablePrefetch }) => (
                <Card
                  key={href}
                  className="flex flex-col justify-between gap-3 p-5 transition-colors duration-150 hover:border-primary/40"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <Icon className="size-4 text-primary" />
                      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">{description}</p>
                  </div>
                  <Button variant="link" size="sm" asChild className="h-auto w-fit px-0 text-xs">
                    <Link href={href} prefetch={disablePrefetch ? false : undefined}>
                      {action}
                      <Arrow className="size-3.5" />
                    </Link>
                  </Button>
                </Card>
              ))}
            </div>
          </div>
        </TabsContent>

        <TabsContent value="coverage" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <KpiCard
              title={ar ? 'الآيات المكية المفهرسة' : 'Makkan verses indexed'}
              value={stats ? formatNumber(stats.makkanIndexed) : '—'}
              subtitle={
                stats
                  ? `${formatNumber(makkanPct)}% · ${ar ? 'من أصل' : 'of'} ${formatNumber(stats.makkanTotal)}`
                  : undefined
              }
              footer={<Progress value={makkanPct} className="h-1.5" />}
            />
            <KpiCard
              title={ar ? 'الآيات المدنية المفهرسة' : 'Madinan verses indexed'}
              value={stats ? formatNumber(stats.madinanIndexed) : '—'}
              subtitle={
                stats
                  ? `${formatNumber(madinanPct)}% · ${ar ? 'من أصل' : 'of'} ${formatNumber(stats.madinanTotal)}`
                  : undefined
              }
              footer={<Progress value={madinanPct} className="h-1.5" />}
            />
          </div>

          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base">
                {ar ? 'تقدم فهرسة أطول السور' : 'Indexing progress (major surahs)'}
              </CardTitle>
              <CardDescription className="text-xs">
                {ar
                  ? 'نسبة الآيات المفهرسة لكل سورة مقارنة بعدد آياتها المرجعي.'
                  : 'Indexed verse counts compared to reference ayah totals per surah.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-0">
              {stats?.topSurahs.map((s) => {
                const pct = Math.min(100, Math.round((s.indexed / Math.max(1, s.total)) * 100));
                return (
                  <div key={s.number} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <Link
                        href={`/quran?surah=${s.number}`}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        <span className="me-2 font-mono text-muted-foreground tabular-nums">
                          {String(s.number).padStart(3, '0')}
                        </span>
                        {ar ? `سورة ${s.nameAr}` : `Surah ${s.nameEn}`}
                      </Link>
                      <span className="font-mono tabular-nums text-muted-foreground" dir="ltr">
                        {s.indexed} / {s.total} ({pct}%)
                      </span>
                    </div>
                    <Progress value={pct} className="h-1.5" />
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="space-y-4">
          <Card className="p-5">
            <CardHeader className="p-0 pb-4">
              <CardTitle className="text-base">
                {ar ? 'سجل النشاط الكامل' : 'Full recent activity log'}
              </CardTitle>
              <CardDescription className="text-xs">
                {ar
                  ? 'آخر 12 حدثاً فعلياً من جداول الاستيراد والمراجعة والتراخيص.'
                  : 'Latest 12 real events across import batches, morphology reviews, and license governance.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {!stats || stats.recentActivity.length === 0 ? (
                <EmptyState
                  icon={<History className="size-5 text-muted-foreground" />}
                  title={ar ? 'لا يوجد نشاط مسجل بعد' : 'No activity recorded yet'}
                  description={
                    ar
                      ? 'لا يعرض النظام أي أحداث وهمية؛ ستظهر السجلات هنا بمجرد تنفيذ عمليات حقيقية.'
                      : 'No synthetic events are shown; real database records appear here automatically.'
                  }
                />
              ) : (
                <ul className="divide-y divide-border">
                  {stats.recentActivity.map((item) => (
                    <li key={`${item.kind}-${item.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar className="size-9 shrink-0 border border-border bg-muted/60">
                          <AvatarFallback className="bg-transparent">
                            {activityIcon(item.kind)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {ar ? item.titleAr : item.titleEn}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{item.meta}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge variant={statusBadgeVariant(item.status)} className="text-[11px]">
                          {item.status}
                        </Badge>
                        <span className="font-mono text-xs tabular-nums text-muted-foreground" dir="ltr">
                          {formatDateTimeUtc(item.timestamp)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
