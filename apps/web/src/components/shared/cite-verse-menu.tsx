'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FileText, Quote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  CITATION_MIME_TYPES,
  formatVerseCitation,
  getCitationFilename,
  type CitationFormat,
  type VerseCitationInput
} from '@/lib/citation';
import { getSurahMeta } from '@/lib/qke-surahs';

type CiteVerseMenuProps = Omit<VerseCitationInput, 'url' | 'accessDate'> & {
  variant?: 'icon' | 'inline' | 'link';
  className?: string;
};

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const el = document.createElement('textarea');
      el.value = text;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(el);
      return ok;
    } catch {
      return false;
    }
  }
}

export function CiteVerseMenu({
  surah,
  ayah,
  text,
  locale = 'en',
  wordPosition = null,
  page = null,
  jozz = null,
  editionLabel = null,
  variant = 'icon',
  className
}: CiteVerseMenuProps) {
  const ar = locale === 'ar';
  const t = (en: string, aa: string) => (ar ? aa : en);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeFormat, setActiveFormat] = useState<CitationFormat>('bibtex');
  const [copiedTrigger, setCopiedTrigger] = useState<CitationFormat | null>(null);
  const [copiedDialog, setCopiedDialog] = useState(false);

  const meta = getSurahMeta(surah);
  const refLabel = wordPosition && wordPosition > 0 ? `${surah}:${ayah}:${wordPosition}` : `${surah}:${ayah}`;

  const getRuntimeMeta = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = origin ? `${origin}/${locale}/quran?surah=${surah}&ayah=${ayah}` : null;
    const accessDate = new Date().toISOString().slice(0, 10);
    return { url, accessDate };
  };

  const formattedPreviews = useMemo(() => {
    if (!dialogOpen) {
      return { bibtex: '', markdown: '', plain: '' };
    }
    const { url, accessDate } = getRuntimeMeta();
    const base: VerseCitationInput = {
      surah,
      ayah,
      text,
      locale,
      wordPosition,
      page,
      jozz,
      editionLabel,
      url,
      accessDate
    };
    return {
      bibtex: formatVerseCitation(base, 'bibtex'),
      markdown: formatVerseCitation(base, 'markdown'),
      plain: formatVerseCitation(base, 'plain')
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialogOpen, surah, ayah, text, locale, wordPosition, page, jozz, editionLabel]);

  async function handleQuickCopy(format: CitationFormat) {
    const { url, accessDate } = getRuntimeMeta();
    const formatted = formatVerseCitation(
      { surah, ayah, text, locale, wordPosition, page, jozz, editionLabel, url, accessDate },
      format
    );
    const ok = await copyToClipboard(formatted);
    if (ok) {
      setCopiedTrigger(format);
      window.setTimeout(() => {
        setCopiedTrigger((cur) => (cur === format ? null : cur));
      }, 1800);
    }
  }

  async function handleDialogCopy() {
    const ok = await copyToClipboard(formattedPreviews[activeFormat]);
    if (ok) {
      setCopiedDialog(true);
      window.setTimeout(() => setCopiedDialog(false), 1800);
    }
  }

  function handleDownload() {
    const content = formattedPreviews[activeFormat];
    if (!content) return;
    const blob = new Blob([content], { type: CITATION_MIME_TYPES[activeFormat] });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = getCitationFilename({ surah, ayah, wordPosition }, activeFormat);
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  const labelText = copiedTrigger
    ? t('Citation copied', 'تم نسخ الاقتباس')
    : t('Export citation', 'تصدير اقتباس');

  return (
    <>
      <DropdownMenu dir={ar ? 'rtl' : 'ltr'}>
        <DropdownMenuTrigger asChild>
          {variant === 'inline' ? (
            <button
              type="button"
              aria-label={labelText}
              title={labelText}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-md cursor-pointer opacity-70 transition-opacity hover:text-primary hover:opacity-100 ${className ?? ''}`}
            >
              {copiedTrigger ? (
                <Check className="size-3 text-primary" />
              ) : (
                <Quote className="size-3" />
              )}
            </button>
          ) : variant === 'link' ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className={`h-auto px-0 text-xs ${className ?? ''}`}
            >
              {copiedTrigger ? (
                <Check className="size-3.5 text-primary" />
              ) : (
                <Quote className="size-3.5" />
              )}
              <span>{copiedTrigger ? t('Copied', 'تم النسخ') : t('Cite', 'اقتباس')}</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={labelText}
              title={labelText}
              className={`size-11 text-muted-foreground hover:text-foreground sm:size-7 ${className ?? ''}`}
            >
              {copiedTrigger ? (
                <Check className="size-3.5 text-primary" />
              ) : (
                <Quote className="size-3.5" />
              )}
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align={ar ? 'start' : 'end'} className="w-52">
          <DropdownMenuLabel className="flex items-center justify-between text-xs font-medium text-muted-foreground">
            <span>{t('Export citation', 'تصدير الاقتباس')}</span>
            <span className="font-mono text-[11px] tabular-nums" dir="ltr">
              {refLabel}
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => void handleQuickCopy('bibtex')}
            className="cursor-pointer text-xs"
          >
            <FileCode2 className="size-3.5" />
            <span>{t('Copy BibTeX', 'نسخ بصيغة BibTeX')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void handleQuickCopy('markdown')}
            className="cursor-pointer text-xs"
          >
            <FileText className="size-3.5" />
            <span>{t('Copy Markdown', 'نسخ بصيغة Markdown')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void handleQuickCopy('plain')}
            className="cursor-pointer text-xs"
          >
            <Copy className="size-3.5" />
            <span>{t('Copy Plain text', 'نسخ كنص عادي')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              setCopiedDialog(false);
              setDialogOpen(true);
            }}
            className="cursor-pointer text-xs"
          >
            <Download className="size-3.5" />
            <span>{t('Preview & download…', 'معاينة وتحميل…')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-xl" dir={ar ? 'rtl' : 'ltr'}>
          <DialogHeader className={ar ? 'sm:text-right' : 'sm:text-left'}>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Quote className="size-4 text-primary" />
              <span>{t('Export verse citation', 'تصدير اقتباس الآية')}</span>
            </DialogTitle>
            <DialogDescription className="text-xs tabular-nums">
              {meta
                ? ar
                  ? `سورة ${meta.nameAr} · ${refLabel}`
                  : `Surah ${meta.nameEn} · ${refLabel}`
                : refLabel}
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={activeFormat}
            onValueChange={(value) => {
              setActiveFormat(value as CitationFormat);
              setCopiedDialog(false);
            }}
            className="w-full"
          >
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="bibtex" className="text-xs">
                BibTeX
              </TabsTrigger>
              <TabsTrigger value="markdown" className="text-xs">
                Markdown
              </TabsTrigger>
              <TabsTrigger value="plain" className="text-xs">
                {t('Plain text', 'نص عادي')}
              </TabsTrigger>
            </TabsList>

            {(['bibtex', 'markdown', 'plain'] as const).map((fmt) => (
              <TabsContent key={fmt} value={fmt} className="mt-3">
                <pre
                  dir={fmt === 'bibtex' ? 'ltr' : ar ? 'rtl' : 'ltr'}
                  className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-md border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed text-foreground"
                >
                  {formattedPreviews[fmt]}
                </pre>
              </TabsContent>
            ))}
          </Tabs>

          <DialogFooter className="gap-2 sm:justify-between">
            <span className="self-center font-mono text-[11px] text-muted-foreground" dir="ltr">
              {getCitationFilename({ surah, ayah, wordPosition }, activeFormat)}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleDownload}>
                <Download className="size-3.5" />
                <span>{t('Download', 'تحميل')}</span>
              </Button>
              <Button type="button" size="sm" onClick={() => void handleDialogCopy()}>
                {copiedDialog ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                <span>
                  {copiedDialog
                    ? t('Copied', 'تم النسخ')
                    : t('Copy citation', 'نسخ الاقتباس')}
                </span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
