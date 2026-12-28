'use client';

import { useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpenText,
  Database,
  Download,
  Globe,
  History,
  Lock,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  SlidersHorizontal,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import {
  EmptyState,
  PageHeader,
  StatStrip,
  StatusAlert
} from '@/components/shared';
import { formatDateTimeUtc, formatNumber } from '@/lib/format';
import type {
  AdminSettingEventRecord,
  AdminSettingRecord,
  BuiltinSettingCategory,
  RuntimeDiagnostics,
  SettingCategory,
  SettingValueType
} from '@/lib/qke-settings';

interface SettingsPayload {
  settings: AdminSettingRecord[];
  events: AdminSettingEventRecord[];
  diagnostics: RuntimeDiagnostics;
  error?: string;
}

type CategoryTab = BuiltinSettingCategory | 'custom' | 'audit' | 'diagnostics';

function serializeDraftValue(setting: AdminSettingRecord): string | boolean {
  if (setting.valueType === 'boolean') {
    return setting.value === true;
  }
  if (setting.valueType === 'json') {
    try {
      return JSON.stringify(setting.value, null, 2);
    } catch {
      return String(setting.value ?? '');
    }
  }
  return setting.value === null || setting.value === undefined ? '' : String(setting.value);
}

function parseDraftForSubmit(
  setting: AdminSettingRecord,
  draft: string | boolean
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (setting.valueType === 'boolean') {
    return { ok: true, value: Boolean(draft) };
  }
  const text = typeof draft === 'string' ? draft : String(draft);
  if (setting.valueType === 'number') {
    const num = Number(text);
    if (!Number.isFinite(num)) {
      return { ok: false, error: `${setting.key}: invalid number` };
    }
    return { ok: true, value: num };
  }
  if (setting.valueType === 'json') {
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return { ok: false, error: `${setting.key}: invalid JSON` };
    }
  }
  return { ok: true, value: text };
}

function formatCompactValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 77)}…` : value;
  try {
    const s = JSON.stringify(value);
    return s.length > 80 ? `${s.slice(0, 77)}…` : s;
  } catch {
    return String(value);
  }
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function SettingsWorkbench({
  locale,
  initialSettings,
  initialEvents,
  initialDiagnostics
}: {
  locale: string;
  initialSettings: AdminSettingRecord[];
  initialEvents: AdminSettingEventRecord[];
  initialDiagnostics: RuntimeDiagnostics;
}) {
  const ar = locale === 'ar';
  const t = (en: string, arText: string) => (ar ? arText : en);

  const [settings, setSettings] = useState<AdminSettingRecord[]>(initialSettings);
  const [events, setEvents] = useState<AdminSettingEventRecord[]>(initialEvents);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics>(initialDiagnostics);

  const [drafts, setDrafts] = useState<Record<string, string | boolean>>(() => {
    const next: Record<string, string | boolean> = {};
    for (const s of initialSettings) {
      next[s.key] = serializeDraftValue(s);
    }
    return next;
  });

  const [activeTab, setActiveTab] = useState<CategoryTab>('general');
  const [searchQuery, setSearchQuery] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Custom key dialog state
  const [customDialogOpen, setCustomDialogOpen] = useState(false);
  const [editingCustomKey, setEditingCustomKey] = useState<string | null>(null);
  const [customKeyInput, setCustomKeyInput] = useState('');
  const [customCategory, setCustomCategory] = useState<SettingCategory>('custom');
  const [customValueType, setCustomValueType] = useState<SettingValueType>('string');
  const [customValueInput, setCustomValueInput] = useState('');
  const [customDescEn, setCustomDescEn] = useState('');
  const [customDescAr, setCustomDescAr] = useState('');

  // Confirmation dialog state (replaces window.confirm)
  const [confirmState, setConfirmState] = useState<
    | { kind: 'reset'; scope: BuiltinSettingCategory | 'all' }
    | { kind: 'delete_custom'; key: string }
    | null
  >(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const baselineMap = useMemo(() => {
    const map = new Map<string, string | boolean>();
    for (const s of settings) {
      map.set(s.key, serializeDraftValue(s));
    }
    return map;
  }, [settings]);

  const dirtyKeys = useMemo(() => {
    return settings
      .filter((s) => drafts[s.key] !== baselineMap.get(s.key))
      .map((s) => s.key);
  }, [settings, drafts, baselineMap]);

  const modifiedFromDefaultCount = useMemo(
    () => settings.filter((s) => s.isBuiltin && s.isModified).length,
    [settings]
  );

  const customSettings = useMemo(
    () => settings.filter((s) => !s.isBuiltin),
    [settings]
  );

  function syncFromPayload(payload: SettingsPayload) {
    setSettings(payload.settings);
    setEvents(payload.events);
    setDiagnostics(payload.diagnostics);
    const nextDrafts: Record<string, string | boolean> = {};
    for (const s of payload.settings) {
      nextDrafts[s.key] = serializeDraftValue(s);
    }
    setDrafts(nextDrafts);
  }

  async function refreshAll() {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      const data = (await res.json()) as SettingsPayload;
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to refresh settings.', 'تعذر تحديث الإعدادات.'));
        return;
      }
      syncFromPayload(data);
    } catch {
      setErrorMsg(t('Network error while loading settings.', 'تعذر الاتصال بالخادم أثناء تحميل الإعدادات.'));
    } finally {
      setBusy(false);
    }
  }

  async function saveDirtyChanges() {
    if (dirtyKeys.length === 0) return;
    setErrorMsg('');
    setSuccessMsg('');

    const updates: Array<{ key: string; value: unknown }> = [];
    for (const key of dirtyKeys) {
      const setting = settings.find((s) => s.key === key);
      if (!setting) continue;
      const parsed = parseDraftForSubmit(setting, drafts[key] ?? '');
      if (!parsed.ok) {
        setErrorMsg(parsed.error);
        return;
      }
      updates.push({ key, value: parsed.value });
    }

    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          updates,
          note: changeNote.trim() || undefined
        })
      });
      const data = (await res.json()) as SettingsPayload & { updatedCount?: number };
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to save settings.', 'تعذر حفظ الإعدادات.'));
        return;
      }
      syncFromPayload(data);
      setChangeNote('');
      setSuccessMsg(
        t(
          `Saved ${data.updatedCount ?? updates.length} configuration change(s).`,
          `تم حفظ ${formatNumber(data.updatedCount ?? updates.length)} من تعديلات التهيئة بنجاح.`
        )
      );
    } catch {
      setErrorMsg(t('Failed to persist settings.', 'حدث خطأ أثناء حفظ الإعدادات.'));
    } finally {
      setBusy(false);
    }
  }

  function discardDrafts() {
    const next: Record<string, string | boolean> = {};
    for (const s of settings) {
      next[s.key] = serializeDraftValue(s);
    }
    setDrafts(next);
    setChangeNote('');
    setErrorMsg('');
  }

  async function resetSingleKey(key: string) {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', key })
      });
      const data = (await res.json()) as SettingsPayload;
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to reset setting.', 'تعذرت استعادة الإعداد.'));
        return;
      }
      syncFromPayload(data);
      setSuccessMsg(
        t(`Restored "${key}" to its default value.`, `تمت استعادة الإعداد "${key}" إلى قيمته الافتراضية.`)
      );
    } catch {
      setErrorMsg(t('Network error resetting setting.', 'تعذر الاتصال أثناء الاستعادة.'));
    } finally {
      setBusy(false);
    }
  }

  async function executeResetScope(scope: BuiltinSettingCategory | 'all') {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset', category: scope })
      });
      const data = (await res.json()) as SettingsPayload & { resetCount?: number };
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to reset category.', 'تعذرت استعادة الإعدادات.'));
        return;
      }
      syncFromPayload(data);
      setConfirmState(null);
      setSuccessMsg(
        t(
          `Restored ${data.resetCount ?? 0} modified setting(s) to defaults.`,
          `تمت استعادة ${formatNumber(data.resetCount ?? 0)} إعداد(ات) إلى القيم الافتراضية.`
        )
      );
    } catch {
      setErrorMsg(t('Network error resetting defaults.', 'تعذر الاتصال أثناء استعادة القيم الافتراضية.'));
    } finally {
      setBusy(false);
    }
  }

  function openNewCustomDialog() {
    setEditingCustomKey(null);
    setCustomKeyInput('');
    setCustomCategory('custom');
    setCustomValueType('string');
    setCustomValueInput('');
    setCustomDescEn('');
    setCustomDescAr('');
    setCustomDialogOpen(true);
  }

  function openEditCustomDialog(setting: AdminSettingRecord) {
    setEditingCustomKey(setting.key);
    setCustomKeyInput(setting.key);
    setCustomCategory(setting.category);
    setCustomValueType(setting.valueType);
    if (setting.valueType === 'json') {
      setCustomValueInput(JSON.stringify(setting.value, null, 2));
    } else if (setting.valueType === 'boolean') {
      setCustomValueInput(setting.value === true ? 'true' : 'false');
    } else {
      setCustomValueInput(String(setting.value ?? ''));
    }
    setCustomDescEn(setting.descriptionEn);
    setCustomDescAr(setting.descriptionAr);
    setCustomDialogOpen(true);
  }

  async function saveCustomKey() {
    setErrorMsg('');
    setSuccessMsg('');

    let parsedValue: unknown = customValueInput;
    if (customValueType === 'boolean') {
      parsedValue = customValueInput === 'true';
    } else if (customValueType === 'number') {
      const n = Number(customValueInput);
      if (!Number.isFinite(n)) {
        setErrorMsg(t('Custom numeric value must be a valid number.', 'القيمة الرقمية المخصصة غير صالحة.'));
        return;
      }
      parsedValue = n;
    } else if (customValueType === 'json') {
      try {
        parsedValue = JSON.parse(customValueInput);
      } catch {
        setErrorMsg(t('Custom JSON value is malformed.', 'صيغة JSON غير صالحة.'));
        return;
      }
    }

    setBusy(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert_custom',
          key: editingCustomKey ?? customKeyInput,
          category: customCategory,
          valueType: customValueType,
          value: parsedValue,
          descriptionEn: customDescEn,
          descriptionAr: customDescAr
        })
      });
      const data = (await res.json()) as SettingsPayload;
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to save custom setting.', 'تعذر حفظ المفتاح المخصص.'));
        return;
      }
      syncFromPayload(data);
      setCustomDialogOpen(false);
      setSuccessMsg(
        editingCustomKey
          ? t(`Updated custom key "${editingCustomKey}".`, `تم تحديث المفتاح "${editingCustomKey}".`)
          : t(`Created custom key "${customKeyInput}".`, `تم إنشاء المفتاح "${customKeyInput}".`)
      );
    } catch {
      setErrorMsg(t('Network error saving custom setting.', 'تعذر الاتصال أثناء حفظ المفتاح المخصص.'));
    } finally {
      setBusy(false);
    }
  }

  async function executeDeleteCustom(key: string) {
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete_custom', key })
      });
      const data = (await res.json()) as SettingsPayload;
      if (!res.ok) {
        setErrorMsg(data.error || t('Failed to delete custom key.', 'تعذر حذف المفتاح المخصص.'));
        return;
      }
      syncFromPayload(data);
      setConfirmState(null);
      setSuccessMsg(t(`Deleted custom key "${key}".`, `تم حذف المفتاح المخصص "${key}".`));
    } catch {
      setErrorMsg(t('Network error deleting custom key.', 'تعذر الاتصال أثناء الحذف.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleExportJson() {
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin/settings?export=1', { cache: 'no-store' });
      if (!res.ok) {
        setErrorMsg(t('Failed to export settings snapshot.', 'تعذر تصدير ملف الإعدادات.'));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `midad-settings-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setErrorMsg(t('Network error exporting settings.', 'تعذر تصدير الإعدادات.'));
    }
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as { settings?: unknown[] };
      if (!parsed || !Array.isArray(parsed.settings) || parsed.settings.length === 0) {
        setErrorMsg(
          t('Invalid JSON file: expected { "settings": [...] }.', 'ملف JSON غير صالح: يتطلب مصفوفة settings.')
        );
        return;
      }
      setBusy(true);
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'import',
          settings: parsed.settings,
          note: `Imported from ${file.name}`
        })
      });
      const data = (await res.json()) as SettingsPayload & { importedCount?: number };
      if (!res.ok) {
        setErrorMsg(data.error || t('Import failed.', 'فشل استيراد الإعدادات.'));
        return;
      }
      syncFromPayload(data);
      setSuccessMsg(
        t(
          `Imported ${data.importedCount ?? 0} setting(s) from ${file.name}.`,
          `تم استيراد ${formatNumber(data.importedCount ?? 0)} إعداد(ات) من ${file.name}.`
        )
      );
    } catch {
      setErrorMsg(t('Could not parse JSON import file.', 'تعذرت قراءة ملف JSON المستورد.'));
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const normalizedSearch = searchQuery.trim().toLowerCase();

  function filterCategorySettings(category: BuiltinSettingCategory): AdminSettingRecord[] {
    return settings.filter((s) => {
      if (s.category !== category) return false;
      if (!normalizedSearch) return true;
      return (
        s.key.toLowerCase().includes(normalizedSearch) ||
        s.labelEn.toLowerCase().includes(normalizedSearch) ||
        s.labelAr.toLowerCase().includes(normalizedSearch) ||
        s.descriptionEn.toLowerCase().includes(normalizedSearch) ||
        s.descriptionAr.toLowerCase().includes(normalizedSearch)
      );
    });
  }

  const searchMatchingAll = useMemo(() => {
    if (!normalizedSearch) return [];
    return settings.filter(
      (s) =>
        s.key.toLowerCase().includes(normalizedSearch) ||
        s.labelEn.toLowerCase().includes(normalizedSearch) ||
        s.labelAr.toLowerCase().includes(normalizedSearch) ||
        s.descriptionEn.toLowerCase().includes(normalizedSearch) ||
        s.descriptionAr.toLowerCase().includes(normalizedSearch)
    );
  }, [settings, normalizedSearch]);

  const categoryMeta: Record<
    BuiltinSettingCategory,
    { titleEn: string; titleAr: string; descEn: string; descAr: string; icon: typeof Globe }
  > = {
    general: {
      titleEn: 'General & Workspace',
      titleAr: 'الإعدادات العامة والواجهة',
      descEn: 'Site identity, default language, and live workspace maintenance banner controls.',
      descAr: 'هوية المنصة واللغة الافتراضية والتحكم الفوري في شريط الصيانة العام.',
      icon: Globe
    },
    reader: {
      titleEn: 'Reader & Search',
      titleAr: 'القارئ والبحث والاستشهاد',
      descEn: 'Quran reader defaults, canonical script edition, Arabic normalization, and citation export defaults.',
      descAr: 'تفضيلات القارئ الافتراضية والخط العثماني وتطبيع البحث وصيغة الإحالات.',
      icon: BookOpenText
    },
    security: {
      titleEn: 'Security & Auth',
      titleAr: 'الأمان والجلسات والمصادقة',
      descEn: 'Session lifetimes, failed-login lockout thresholds, password policies, and CSRF enforcement.',
      descAr: 'مدد الجلسات وحدود محاولات الدخول وسياسات كلمات المرور والحماية.',
      icon: Lock
    },
    corpus: {
      titleEn: 'Corpus & Knowledge',
      titleAr: 'المدوّنة والتراخيص والمعرفة',
      descEn: 'License gating, zero-guesswork morphology policy, pre-boot seeding, and similarity thresholds.',
      descAr: 'بوابة التراخيص وسياسة الصرف الموثق والمزامنة التلقائية وعتبات التشابه.',
      icon: Database
    },
    mcp: {
      titleEn: 'MCP & API Governance',
      titleAr: 'حوكمة MCP وواجهات الوكلاء',
      descEn: 'Master MCP switch, API key rate limits, two-phase write confirmations, and CORS origins.',
      descAr: 'تفعيل خادم MCP وحدود الطلبات والتأكيد البشري ومصادر CORS المسموحة.',
      icon: Plug
    }
  };

  function renderSettingRow(setting: AdminSettingRecord) {
    const draftValue = drafts[setting.key] ?? serializeDraftValue(setting);
    const isDirty = draftValue !== baselineMap.get(setting.key);

    return (
      <div
        key={setting.key}
        className="flex flex-col gap-4 border-b border-border/70 px-5 py-4 last:border-b-0 md:flex-row md:items-start md:justify-between"
      >
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">
              {ar ? setting.labelAr : setting.labelEn}
            </span>
            <code
              dir="ltr"
              className="rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
            >
              {setting.key}
            </code>
            {isDirty && (
              <Badge variant="default" className="text-[10px]">
                {t('Unsaved', 'غير محفوظ')}
              </Badge>
            )}
            {!isDirty && setting.isModified && (
              <Badge variant="secondary" className="text-[10px]">
                {t('Customized', 'مخصّص')}
              </Badge>
            )}
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">
            {ar ? setting.descriptionAr : setting.descriptionEn}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-0.5 text-[11px] text-muted-foreground">
            {setting.isBuiltin && (
              <span>
                {t('Default:', 'الافتراضي:')}{' '}
                <code dir="ltr" className="font-mono text-foreground/80">
                  {formatCompactValue(setting.defaultValue)}
                </code>
              </span>
            )}
            {setting.updatedAt && (
              <span>
                {t('Last updated:', 'آخر تحديث:')} {formatDateTimeUtc(setting.updatedAt)}
                {setting.updatedByLabel ? ` (${setting.updatedByLabel})` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex w-full shrink-0 flex-col gap-2 md:w-80 md:items-end">
          {setting.control === 'boolean' ? (
            <div className="flex w-full items-center justify-between gap-3 rounded-md border border-border/80 bg-muted/25 px-3 py-2 md:w-auto md:justify-end">
              <span className="text-xs font-medium text-foreground">
                {draftValue === true ? t('Enabled', 'مفعّل') : t('Disabled', 'معطّل')}
              </span>
              <Switch
                checked={draftValue === true}
                onCheckedChange={(checked) =>
                  setDrafts((prev) => ({ ...prev, [setting.key]: checked }))
                }
                aria-label={ar ? setting.labelAr : setting.labelEn}
              />
            </div>
          ) : setting.control === 'select' && setting.options ? (
            <Select
              value={String(draftValue)}
              onValueChange={(val) =>
                setDrafts((prev) => ({ ...prev, [setting.key]: val }))
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {setting.options.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {ar ? opt.labelAr : opt.labelEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : setting.control === 'number' ? (
            <div className="flex w-full items-center gap-2">
              <Input
                type="number"
                dir="ltr"
                min={setting.min}
                max={setting.max}
                step={setting.step ?? 1}
                value={String(draftValue)}
                onChange={(e) =>
                  setDrafts((prev) => ({ ...prev, [setting.key]: e.target.value }))
                }
                className="font-mono text-sm tabular-nums"
              />
              {(setting.unitEn || setting.unitAr) && (
                <span className="shrink-0 text-xs text-muted-foreground">
                  {ar ? setting.unitAr : setting.unitEn}
                </span>
              )}
            </div>
          ) : setting.control === 'textarea' || setting.control === 'json' ? (
            <Textarea
              dir={setting.control === 'json' ? 'ltr' : undefined}
              rows={setting.control === 'json' ? 4 : 2}
              value={String(draftValue)}
              onChange={(e) =>
                setDrafts((prev) => ({ ...prev, [setting.key]: e.target.value }))
              }
              className={setting.control === 'json' ? 'font-mono text-xs' : 'text-sm'}
            />
          ) : (
            <Input
              type="text"
              value={String(draftValue)}
              onChange={(e) =>
                setDrafts((prev) => ({ ...prev, [setting.key]: e.target.value }))
              }
              className="text-sm"
            />
          )}

          {setting.isBuiltin && setting.isModified && !isDirty && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void resetSingleKey(setting.key)}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-3.5" />
              {t('Restore default', 'استعادة الافتراضي')}
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="container-shell space-y-5 py-5 sm:space-y-6 sm:py-7">
      <PageHeader
        eyebrow={t('Admin · Governance & System Configuration', 'الإدارة · الحوكمة وتهيئة النظام')}
        title={t('Settings & configurations', 'الإعدادات والتهيئة')}
        description={t(
          'Manage workspace preferences, security thresholds, corpus governance policies, custom configuration keys, and runtime diagnostics.',
          'تحكم في تفضيلات المنصة وحدود الأمان وسياسات المدوّنة والمفاتيح المخصصة وتشخيص البيئة في مكان واحد.'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImportFile(e.target.files?.[0])}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-4" />
              {t('Import JSON', 'استيراد JSON')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleExportJson()}
            >
              <Download className="size-4" />
              {t('Export JSON', 'تصدير JSON')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void refreshAll()}
            >
              {busy ? <Spinner className="size-4" /> : <RefreshCw className="size-4" />}
              {t('Refresh', 'تحديث')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || dirtyKeys.length === 0}
              onClick={() => void saveDirtyChanges()}
            >
              {busy ? <Spinner className="size-4" /> : <Save className="size-4" />}
              {dirtyKeys.length > 0
                ? t(`Save (${dirtyKeys.length})`, `حفظ (${formatNumber(dirtyKeys.length)})`)
                : t('Saved', 'محفوظ')}
            </Button>
          </div>
        }
      />

      <StatStrip
        ariaLabel={t('Configuration metrics', 'مؤشرات التهيئة')}
        items={[
          { label: t('Total configurations', 'إجمالي الإعدادات'), value: settings.length },
          { label: t('Modified from default', 'معدّلة عن الافتراضي'), value: modifiedFromDefaultCount },
          { label: t('Custom keys', 'مفاتيح مخصصة'), value: customSettings.length },
          { label: t('Pending unsaved', 'تعديلات بانتظار الحفظ'), value: dirtyKeys.length }
        ]}
      />

      {errorMsg && (
        <StatusAlert tone="error">
          <div className="flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="rounded p-0.5 text-current/80 hover:bg-black/5 hover:text-current"
              aria-label={t('Dismiss alert', 'إغلاق التنبيه')}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </StatusAlert>
      )}
      {successMsg && (
        <StatusAlert tone="success">
          <div className="flex items-center justify-between gap-3">
            <span>{successMsg}</span>
            <button
              type="button"
              onClick={() => setSuccessMsg('')}
              className="rounded p-0.5 text-current/80 hover:bg-black/5 hover:text-current"
              aria-label={t('Dismiss alert', 'إغلاق التنبيه')}
            >
              <X className="size-3.5" />
            </button>
          </div>
        </StatusAlert>
      )}

      {dirtyKeys.length > 0 && (
        <Card className="flex flex-col gap-3 border-primary/40 bg-accent/35 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-foreground">
              {t(
                `${dirtyKeys.length} unsaved setting(s) pending`,
                `يوجد ${formatNumber(dirtyKeys.length)} تعديل(ات) غير محفوظة`
              )}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {t(
                'Optionally record a brief rationale for the configuration audit trail.',
                'يمكنك إضافة ملاحظة موجزة لتوثيق التغيير في سجل التدقيق.'
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              value={changeNote}
              onChange={(e) => setChangeNote(e.target.value)}
              placeholder={t('Audit note (optional)…', 'ملاحظة التدقيق (اختياري)…')}
              className="h-8 w-full bg-background text-xs sm:w-56"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={discardDrafts}
            >
              <X className="size-3.5" />
              {t('Discard', 'تجاهل')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void saveDirtyChanges()}
            >
              <Save className="size-3.5" />
              {t('Save changes', 'حفظ التعديلات')}
            </Button>
          </div>
        </Card>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('Filter settings by key or description…', 'ابحث في الإعدادات بالاسم أو المفتاح…')}
            className="ps-9"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || modifiedFromDefaultCount === 0}
          onClick={() => setConfirmState({ kind: 'reset', scope: 'all' })}
        >
          <RotateCcw className="size-3.5" />
          {t('Reset all to defaults', 'استعادة الكل للافتراضي')}
        </Button>
      </div>

      {normalizedSearch ? (
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-border bg-muted/30 px-5 py-3">
            <h2 className="text-sm font-semibold text-foreground">
              {t(
                `Search results (${searchMatchingAll.length})`,
                `نتائج التصفية (${formatNumber(searchMatchingAll.length)})`
              )}
            </h2>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSearchQuery('')}>
              {t('Clear filter', 'مسح التصفية')}
            </Button>
          </div>
          {searchMatchingAll.length === 0 ? (
            <EmptyState
              icon={<Search className="size-5" />}
              title={t('No matching settings', 'لا توجد إعدادات مطابقة')}
              description={t('Try another keyword or clear the filter.', 'جرّب كلمة مفتاحية أخرى أو امسح التصفية.')}
            />
          ) : (
            <div>{searchMatchingAll.map((s) => renderSettingRow(s))}</div>
          )}
        </Card>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as CategoryTab)}
          dir={ar ? 'rtl' : 'ltr'}
          className="space-y-4"
        >
          <TabsList className="flex h-auto w-full justify-start gap-1 overflow-x-auto bg-muted/50 p-1">
            <TabsTrigger value="general" className="shrink-0 gap-1.5 text-xs">
              <Globe className="size-3.5" />
              {t('General', 'عام')}
            </TabsTrigger>
            <TabsTrigger value="reader" className="shrink-0 gap-1.5 text-xs">
              <BookOpenText className="size-3.5" />
              {t('Reader & Search', 'القارئ والبحث')}
            </TabsTrigger>
            <TabsTrigger value="security" className="shrink-0 gap-1.5 text-xs">
              <Lock className="size-3.5" />
              {t('Security', 'الأمان')}
            </TabsTrigger>
            <TabsTrigger value="corpus" className="shrink-0 gap-1.5 text-xs">
              <Database className="size-3.5" />
              {t('Corpus', 'المدوّنة')}
            </TabsTrigger>
            <TabsTrigger value="mcp" className="shrink-0 gap-1.5 text-xs">
              <Plug className="size-3.5" />
              {t('MCP & API', 'MCP والواجهات')}
            </TabsTrigger>
            <TabsTrigger value="custom" className="shrink-0 gap-1.5 text-xs">
              <SlidersHorizontal className="size-3.5" />
              {t(`Custom Keys (${customSettings.length})`, `مفاتيح مخصصة (${formatNumber(customSettings.length)})`)}
            </TabsTrigger>
            <TabsTrigger value="audit" className="shrink-0 gap-1.5 text-xs">
              <History className="size-3.5" />
              {t(`Audit Log (${events.length})`, `سجل التدقيق (${formatNumber(events.length)})`)}
            </TabsTrigger>
            <TabsTrigger value="diagnostics" className="shrink-0 gap-1.5 text-xs">
              <Activity className="size-3.5" />
              {t('Diagnostics', 'التشخيص')}
            </TabsTrigger>
          </TabsList>

          {(['general', 'reader', 'security', 'corpus', 'mcp'] as BuiltinSettingCategory[]).map((cat) => {
            const meta = categoryMeta[cat];
            const Icon = meta.icon;
            const rows = filterCategorySettings(cat);
            const hasModifiedInCategory = rows.some((r) => r.isModified);

            return (
              <TabsContent key={cat} value={cat} className="space-y-4">
                <Card className="overflow-hidden p-0">
                  <div className="flex flex-col gap-3 border-b border-border bg-muted/25 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md border border-border bg-background text-primary">
                        <Icon className="size-4" />
                      </span>
                      <div>
                        <h2 className="text-sm font-semibold text-foreground">
                          {ar ? meta.titleAr : meta.titleEn}
                        </h2>
                        <p className="text-xs text-muted-foreground">
                          {ar ? meta.descAr : meta.descEn}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy || !hasModifiedInCategory}
                      onClick={() => setConfirmState({ kind: 'reset', scope: cat })}
                    >
                      <RotateCcw className="size-3.5" />
                      {t('Reset category', 'استعادة القسم')}
                    </Button>
                  </div>
                  <div>{rows.map((s) => renderSettingRow(s))}</div>
                </Card>
              </TabsContent>
            );
          })}

          <TabsContent value="custom" className="space-y-4">
            <Card className="overflow-hidden p-0">
              <div className="flex flex-col gap-3 border-b border-border bg-muted/25 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    {t('Custom configuration keys', 'مفاتيح التهيئة المخصصة')}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'Define typed operational flags, feature toggles, or deployment metadata stored alongside built-in settings.',
                      'أنشئ مفاتيح تشغيل مخصصة بأنواع محددة (نص، رقم، منطقي، JSON) تُحفظ وتُراقب في سجل التدقيق.'
                    )}
                  </p>
                </div>
                <Button type="button" size="sm" onClick={openNewCustomDialog}>
                  <Plus className="size-4" />
                  {t('New custom key', 'إضافة مفتاح مخصص')}
                </Button>
              </div>

              {customSettings.length === 0 ? (
                <EmptyState
                  icon={<SlidersHorizontal className="size-5" />}
                  title={t('No custom keys defined yet', 'لا توجد مفاتيح مخصصة بعد')}
                  description={t(
                    'Add typed custom configuration keys for operational flags or downstream integrations.',
                    'أضف مفاتيح مخصصة لضبط خصائص التشغيل أو التكاملات الإضافية.'
                  )}
                  actions={
                    <Button type="button" size="sm" onClick={openNewCustomDialog}>
                      <Plus className="size-4" />
                      {t('Create custom key', 'إنشاء مفتاح مخصص')}
                    </Button>
                  }
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('Key', 'المفتاح')}</TableHead>
                        <TableHead>{t('Category', 'القسم')}</TableHead>
                        <TableHead>{t('Type', 'النوع')}</TableHead>
                        <TableHead>{t('Value', 'القيمة')}</TableHead>
                        <TableHead>{t('Updated', 'التحديث')}</TableHead>
                        <TableHead className="text-end">{t('Actions', 'إجراءات')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {customSettings.map((item) => (
                        <TableRow key={item.key}>
                          <TableCell>
                            <div className="space-y-0.5">
                              <code dir="ltr" className="font-mono text-xs font-semibold">
                                {item.key}
                              </code>
                              {(item.descriptionAr || item.descriptionEn) && (
                                <p className="text-[11px] text-muted-foreground">
                                  {ar ? item.descriptionAr || item.descriptionEn : item.descriptionEn || item.descriptionAr}
                                </p>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[11px]">
                              {item.category}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              {item.valueType}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <code dir="ltr" className="font-mono text-xs text-foreground">
                              {formatCompactValue(item.value)}
                            </code>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {item.updatedAt ? formatDateTimeUtc(item.updatedAt) : '—'}
                          </TableCell>
                          <TableCell className="text-end">
                            <div className="inline-flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8"
                                onClick={() => openEditCustomDialog(item)}
                                aria-label={t(`Edit ${item.key}`, `تعديل ${item.key}`)}
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-8 text-destructive hover:text-destructive"
                                onClick={() => setConfirmState({ kind: 'delete_custom', key: item.key })}
                                aria-label={t(`Delete ${item.key}`, `حذف ${item.key}`)}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="audit" className="space-y-4">
            <Card className="overflow-hidden p-0">
              <div className="border-b border-border bg-muted/25 px-5 py-4">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('Configuration change audit trail', 'سجل تدقيق تغييرات الإعدادات')}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t(
                    'Immutable chronological log of setting updates, custom keys, imports, and resets.',
                    'سجل زمني غير قابل للتعديل لكل تحديثات الإعدادات والمفاتيح المخصصة والاستيراد والاستعادة.'
                  )}
                </p>
              </div>
              {events.length === 0 ? (
                <EmptyState
                  icon={<History className="size-5" />}
                  title={t('No configuration changes recorded yet', 'لا توجد تغييرات مسجلة بعد')}
                  description={t(
                    'Updates, custom key changes, and resets will appear here automatically.',
                    'ستظهر هنا جميع التعديلات وعمليات الاستيراد والاستعادة تلقائياً.'
                  )}
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t('Timestamp (UTC)', 'الوقت')}</TableHead>
                        <TableHead>{t('Key', 'المفتاح')}</TableHead>
                        <TableHead>{t('Action', 'الإجراء')}</TableHead>
                        <TableHead>{t('Previous', 'القيمة السابقة')}</TableHead>
                        <TableHead>{t('New value', 'القيمة الجديدة')}</TableHead>
                        <TableHead>{t('Actor & note', 'المنفّذ والملاحظة')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {events.map((ev) => (
                        <TableRow key={ev.id}>
                          <TableCell className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                            {formatDateTimeUtc(ev.createdAt)}
                          </TableCell>
                          <TableCell>
                            <code dir="ltr" className="font-mono text-xs font-medium">
                              {ev.settingKey}
                            </code>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-[10px]">
                              {ev.action}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <code dir="ltr" className="font-mono text-[11px] text-muted-foreground">
                              {formatCompactValue(ev.previousValue)}
                            </code>
                          </TableCell>
                          <TableCell>
                            <code dir="ltr" className="font-mono text-[11px] text-foreground">
                              {formatCompactValue(ev.newValue)}
                            </code>
                          </TableCell>
                          <TableCell className="text-xs">
                            <div className="font-medium text-foreground">{ev.actorLabel || '—'}</div>
                            {ev.note && <p className="text-[11px] text-muted-foreground">{ev.note}</p>}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </Card>
          </TabsContent>

          <TabsContent value="diagnostics" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Server className="size-4 text-primary" />
                    <h2 className="text-sm font-semibold text-foreground">
                      {t('Runtime & Storage', 'بيئة التشغيل والتخزين')}
                    </h2>
                  </div>
                  <Badge variant={diagnostics.healthy ? 'default' : 'destructive'}>
                    {diagnostics.healthy ? t('Healthy', 'سليم') : t('Degraded', 'متدهور')}
                  </Badge>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">{t('Database driver', 'محرك القاعدة')}</dt>
                    <dd className="mt-0.5 font-mono font-semibold uppercase">{diagnostics.driver}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Node.js runtime', 'إصدار Node.js')}</dt>
                    <dd className="mt-0.5 font-mono">{diagnostics.nodeVersion}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Platform', 'النظام')}</dt>
                    <dd className="mt-0.5 font-mono">{diagnostics.platform}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Process uptime', 'مدة التشغيل')}</dt>
                    <dd className="mt-0.5 font-mono tabular-nums">{formatNumber(diagnostics.uptimeSeconds)}s</dd>
                  </div>
                  {diagnostics.sqlitePath && (
                    <>
                      <div className="col-span-2">
                        <dt className="text-muted-foreground">{t('SQLite file path', 'مسار ملف SQLite')}</dt>
                        <dd dir="ltr" className="mt-0.5 break-all font-mono text-[11px]">
                          {diagnostics.sqlitePath}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t('Database file size', 'حجم ملف القاعدة')}</dt>
                        <dd className="mt-0.5 font-mono tabular-nums">
                          {formatBytes(diagnostics.sqliteSizeBytes)}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </Card>

              <Card className="space-y-4 p-5">
                <div className="flex items-center gap-2">
                  <Database className="size-4 text-primary" />
                  <h2 className="text-sm font-semibold text-foreground">
                    {t('Live Workspace Counts', 'إحصائيات التشغيل الحية')}
                  </h2>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-muted-foreground">{t('Users', 'المستخدمون')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.users)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Active sessions', 'الجلسات النشطة')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.activeSessions)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Published topics', 'الموضوعات')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.topics)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Mutashabihat', 'المتشابهات')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.mutashabihat)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('QUL datasets', 'حزم QUL')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.qulDatasets)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">{t('Stored overrides', 'الإعدادات المخزنة')}</dt>
                    <dd className="mt-0.5 font-mono text-lg font-medium tabular-nums">
                      {formatNumber(diagnostics.counts.settingsStored)}
                    </dd>
                  </div>
                </dl>
              </Card>
            </div>

            <Card className="overflow-hidden p-0">
              <div className="border-b border-border bg-muted/25 px-5 py-4">
                <h2 className="text-sm font-semibold text-foreground">
                  {t('Environment configuration status (masked)', 'حالة متغيرات البيئة (محجوبة الأسرار)')}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {t(
                    'Read-only inspection of runtime environment variables. Secret credentials are always masked.',
                    'فحص للقراءة فقط لمتغيرات بيئة التشغيل مع حجب كامل للقيم السرية.'
                  )}
                </p>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('Variable', 'المتغير')}</TableHead>
                      <TableHead>{t('Scope', 'النطاق')}</TableHead>
                      <TableHead>{t('Status', 'الحالة')}</TableHead>
                      <TableHead>{t('Effective / Masked', 'القيمة / القناع')}</TableHead>
                      <TableHead>{t('Purpose', 'الوصف')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {diagnostics.envVars.map((env) => (
                      <TableRow key={env.name}>
                        <TableCell>
                          <code dir="ltr" className="font-mono text-xs font-semibold">
                            {env.name}
                          </code>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {env.scope}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant={env.configured ? 'default' : 'secondary'} className="text-[10px]">
                            {env.configured ? t('Set', 'مضبوط') : t('Default', 'افتراضي')}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <code dir="ltr" className="font-mono text-xs text-muted-foreground">
                            {env.maskedValue}
                          </code>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {ar ? env.descriptionAr : env.descriptionEn}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          </TabsContent>
        </Tabs>
      )}

      {/* Custom Setting Dialog */}
      <Dialog open={customDialogOpen} onOpenChange={setCustomDialogOpen}>
        <DialogContent dir={ar ? 'rtl' : 'ltr'} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingCustomKey
                ? t('Edit custom configuration key', 'تعديل مفتاح التهيئة المخصص')
                : t('Create custom configuration key', 'إنشاء مفتاح تهيئة مخصص')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'Keys must use lowercase letters, digits, underscores, hyphens, or dots.',
                'يجب أن يبدأ المفتاح بحرف إنجليزي صغير ويقتصر على الأحرف والأرقام والرموز _ و - و .'
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                {t('Setting key', 'اسم المفتاح')}
              </label>
              <Input
                dir="ltr"
                value={customKeyInput}
                disabled={Boolean(editingCustomKey)}
                onChange={(e) => setCustomKeyInput(e.target.value)}
                placeholder="feature.experimental_export"
                className="font-mono text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  {t('Category', 'القسم')}
                </label>
                <Select
                  value={customCategory}
                  onValueChange={(v) => setCustomCategory(v as SettingCategory)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="custom">{t('Custom', 'مخصص')}</SelectItem>
                    <SelectItem value="general">{t('General', 'عام')}</SelectItem>
                    <SelectItem value="reader">{t('Reader', 'القارئ')}</SelectItem>
                    <SelectItem value="security">{t('Security', 'الأمان')}</SelectItem>
                    <SelectItem value="corpus">{t('Corpus', 'المدوّنة')}</SelectItem>
                    <SelectItem value="mcp">{t('MCP', 'MCP')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  {t('Value type', 'نوع القيمة')}
                </label>
                <Select
                  value={customValueType}
                  onValueChange={(v) => {
                    const nextType = v as SettingValueType;
                    setCustomValueType(nextType);
                    if (nextType === 'boolean' && customValueInput !== 'true' && customValueInput !== 'false') {
                      setCustomValueInput('false');
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="string">string</SelectItem>
                    <SelectItem value="number">number</SelectItem>
                    <SelectItem value="boolean">boolean</SelectItem>
                    <SelectItem value="json">json</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground">
                {t('Value', 'القيمة')}
              </label>
              {customValueType === 'boolean' ? (
                <Select value={customValueInput === 'true' ? 'true' : 'false'} onValueChange={setCustomValueInput}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="true">true</SelectItem>
                    <SelectItem value="false">false</SelectItem>
                  </SelectContent>
                </Select>
              ) : customValueType === 'json' ? (
                <Textarea
                  dir="ltr"
                  rows={4}
                  value={customValueInput}
                  onChange={(e) => setCustomValueInput(e.target.value)}
                  placeholder='{"enabled": true}'
                  className="font-mono text-xs"
                />
              ) : (
                <Input
                  type={customValueType === 'number' ? 'number' : 'text'}
                  dir={customValueType === 'number' ? 'ltr' : undefined}
                  value={customValueInput}
                  onChange={(e) => setCustomValueInput(e.target.value)}
                  placeholder={customValueType === 'number' ? '42' : t('Enter value…', 'أدخل القيمة…')}
                />
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  {t('Description (EN)', 'الوصف (بالإنجليزية)')}
                </label>
                <Input
                  value={customDescEn}
                  onChange={(e) => setCustomDescEn(e.target.value)}
                  placeholder="Optional English note"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  {t('Description (AR)', 'الوصف (بالعربية)')}
                </label>
                <Input
                  value={customDescAr}
                  onChange={(e) => setCustomDescAr(e.target.value)}
                  placeholder="وصف عربي اختياري"
                />
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setCustomDialogOpen(false)}>
              {t('Cancel', 'إلغاء')}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void saveCustomKey()}>
              {busy ? <Spinner className="size-4" /> : <Save className="size-4" />}
              {editingCustomKey ? t('Update key', 'تحديث المفتاح') : t('Create key', 'إنشاء المفتاح')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Reset / Delete Dialog */}
      <Dialog open={Boolean(confirmState)} onOpenChange={(open) => !open && setConfirmState(null)}>
        <DialogContent dir={ar ? 'rtl' : 'ltr'} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirmState?.kind === 'delete_custom'
                ? t('Delete custom configuration key?', 'حذف المفتاح المخصص؟')
                : confirmState?.scope === 'all'
                  ? t('Reset all built-in settings?', 'استعادة جميع الإعدادات الافتراضية؟')
                  : t('Reset category to defaults?', 'استعادة إعدادات القسم؟')}
            </DialogTitle>
            <DialogDescription>
              {confirmState?.kind === 'delete_custom'
                ? t(
                    `This permanently removes custom key "${confirmState.key}" and logs the deletion in the audit trail.`,
                    `سيُحذف المفتاح "${confirmState.key}" نهائياً مع توثيق العملية في سجل التدقيق.`
                  )
                : t(
                    'Modified built-in configurations in this scope will revert to their factory defaults. Custom keys remain untouched.',
                    'ستعود الإعدادات المدمجة المعدّلة في هذا النطاق إلى قيمها الافتراضية ولن تتأثر المفاتيح المخصصة.'
                  )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setConfirmState(null)}>
              {t('Cancel', 'إلغاء')}
            </Button>
            <Button
              type="button"
              variant={confirmState?.kind === 'delete_custom' ? 'destructive' : 'default'}
              disabled={busy}
              onClick={() => {
                if (!confirmState) return;
                if (confirmState.kind === 'delete_custom') {
                  void executeDeleteCustom(confirmState.key);
                } else {
                  void executeResetScope(confirmState.scope);
                }
              }}
            >
              {busy ? <Spinner className="size-4" /> : null}
              {confirmState?.kind === 'delete_custom'
                ? t('Delete key', 'حذف المفتاح')
                : t('Restore defaults', 'تأكيد الاستعادة')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
