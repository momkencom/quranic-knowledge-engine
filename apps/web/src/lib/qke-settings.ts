import fs from 'node:fs';
import { getDb, newUuid, resolveSqliteFilePath, type QkeDb } from '@/lib/qke-db';

export type SettingCategory = 'general' | 'reader' | 'security' | 'corpus' | 'mcp' | 'custom';
export type BuiltinSettingCategory = 'general' | 'reader' | 'security' | 'corpus' | 'mcp';
export type SettingValueType = 'string' | 'number' | 'boolean' | 'json';

export interface SettingOption {
  value: string;
  labelEn: string;
  labelAr: string;
}

export interface BuiltinSettingDefinition {
  key: string;
  category: BuiltinSettingCategory;
  valueType: SettingValueType;
  defaultValue: unknown;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  control: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'json';
  options?: SettingOption[];
  min?: number;
  max?: number;
  step?: number;
  unitEn?: string;
  unitAr?: string;
  sensitive?: boolean;
  requiresRestart?: boolean;
}

export interface AdminSettingRecord {
  key: string;
  category: SettingCategory;
  valueType: SettingValueType;
  value: unknown;
  defaultValue: unknown;
  isBuiltin: boolean;
  isModified: boolean;
  labelEn: string;
  labelAr: string;
  descriptionEn: string;
  descriptionAr: string;
  control: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'json';
  options?: SettingOption[];
  min?: number;
  max?: number;
  step?: number;
  unitEn?: string;
  unitAr?: string;
  requiresRestart?: boolean;
  updatedByUserId: string | null;
  updatedByLabel: string | null;
  updatedAt: string | null;
}

export interface AdminSettingEventRecord {
  id: string;
  settingKey: string;
  action: 'update' | 'create_custom' | 'update_custom' | 'delete_custom' | 'reset' | 'import';
  previousValue: unknown;
  newValue: unknown;
  actorUserId: string | null;
  actorLabel: string | null;
  note: string | null;
  createdAt: string;
}

export interface RuntimeEnvVarStatus {
  name: string;
  scope: 'database' | 'auth' | 'mcp' | 'runtime';
  configured: boolean;
  maskedValue: string;
  descriptionEn: string;
  descriptionAr: string;
}

export interface RuntimeDiagnostics {
  nodeVersion: string;
  platform: string;
  driver: 'sqlite' | 'postgres';
  sqlitePath: string | null;
  sqliteSizeBytes: number | null;
  healthy: boolean;
  uptimeSeconds: number;
  counts: {
    users: number;
    activeSessions: number;
    topics: number;
    mutashabihat: number;
    qulDatasets: number;
    settingsStored: number;
  };
  envVars: RuntimeEnvVarStatus[];
  checkedAt: string;
}

export const BUILTIN_SETTING_DEFINITIONS: readonly BuiltinSettingDefinition[] = [
  // General & Workspace
  {
    key: 'site_name_en',
    category: 'general',
    valueType: 'string',
    defaultValue: 'Midad — Quranic Knowledge Engine',
    labelEn: 'Workspace name (English)',
    labelAr: 'اسم المنصة (بالإنجليزية)',
    descriptionEn: 'Primary display title used in metadata, citations, and English exports.',
    descriptionAr: 'العنوان الرئيسي للمنصة المستخدم في الترويسات والإحالات والتصدير الإنجليزي.',
    control: 'text'
  },
  {
    key: 'site_name_ar',
    category: 'general',
    valueType: 'string',
    defaultValue: 'مِداد — محرك المعرفة القرآنية',
    labelEn: 'Workspace name (Arabic)',
    labelAr: 'اسم المنصة (بالعربية)',
    descriptionEn: 'Primary Arabic display title for the single-instance scholarly workspace.',
    descriptionAr: 'الاسم العربي الرئيسي لمساحة العمل البحثية المستقلة.',
    control: 'text'
  },
  {
    key: 'site_tagline_en',
    category: 'general',
    valueType: 'string',
    defaultValue: 'Evidence-first Quranic research, canonical text, and morphology curation.',
    labelEn: 'Workspace tagline (English)',
    labelAr: 'الوصف الموجز (بالإنجليزية)',
    descriptionEn: 'Concise subtitle shown on public overview headers and citation headers.',
    descriptionAr: 'وصف موجز يظهر في النظرة العامة وترويسات الاستشهاد بالإنجليزية.',
    control: 'textarea'
  },
  {
    key: 'site_tagline_ar',
    category: 'general',
    valueType: 'string',
    defaultValue: 'منصة بحثية موثقة للنص القرآني والموضوعات والمتشابهات والمراجعة الصرفية.',
    labelEn: 'Workspace tagline (Arabic)',
    labelAr: 'الوصف الموجز (بالعربية)',
    descriptionEn: 'Concise Arabic subtitle describing workspace scholarly scope.',
    descriptionAr: 'وصف موجز باللغة العربية يبيّن نطاق المنصة العلمي.',
    control: 'textarea'
  },
  {
    key: 'default_locale',
    category: 'general',
    valueType: 'string',
    defaultValue: 'ar',
    labelEn: 'Default locale',
    labelAr: 'اللغة الافتراضية',
    descriptionEn: 'Default interface language for first-time visitors when no cookie is set.',
    descriptionAr: 'اللغة الافتراضية للواجهة للزوار الجدد عند عدم وجود تفضيل محفوظ.',
    control: 'select',
    options: [
      { value: 'ar', labelEn: 'Arabic (RTL)', labelAr: 'العربية (RTL)' },
      { value: 'en', labelEn: 'English (LTR)', labelAr: 'الإنجليزية (LTR)' }
    ]
  },
  {
    key: 'maintenance_mode',
    category: 'general',
    valueType: 'boolean',
    defaultValue: false,
    labelEn: 'Maintenance banner mode',
    labelAr: 'وضع تنبيه الصيانة',
    descriptionEn: 'Displays a workspace-wide maintenance banner across all pages while keeping admin routes accessible.',
    descriptionAr: 'يعرض شريط تنبيه صيانة أعلى جميع صفحات المنصة مع بقاء لوحة الإدارة متاحة.',
    control: 'boolean'
  },
  {
    key: 'maintenance_banner_en',
    category: 'general',
    valueType: 'string',
    defaultValue: 'Scheduled scholarly corpus verification is in progress. Read access remains available.',
    labelEn: 'Maintenance notice (English)',
    labelAr: 'رسالة الصيانة (بالإنجليزية)',
    descriptionEn: 'Message displayed in the top banner when maintenance mode is active (English UI).',
    descriptionAr: 'النص الظاهر في شريط الصيانة بالواجهة الإنجليزية عند التفعيل.',
    control: 'textarea'
  },
  {
    key: 'maintenance_banner_ar',
    category: 'general',
    valueType: 'string',
    defaultValue: 'تُجرى حالياً أعمال صيانة ومراجعة للمدوّنة القرآنية. القراءة والبحث متاحان.',
    labelEn: 'Maintenance notice (Arabic)',
    labelAr: 'رسالة الصيانة (بالعربية)',
    descriptionEn: 'Message displayed in the top banner when maintenance mode is active (Arabic UI).',
    descriptionAr: 'النص الظاهر في شريط الصيانة بالواجهة العربية عند التفعيل.',
    control: 'textarea'
  },

  // Reader & Search
  {
    key: 'reader_default_view',
    category: 'reader',
    valueType: 'string',
    defaultValue: 'list',
    labelEn: 'Default Quran reader view',
    labelAr: 'وضع العرض الافتراضي للقارئ',
    descriptionEn: 'Initial layout when opening a surah without a saved local reader preference.',
    descriptionAr: 'نمط العرض الابتدائي عند فتح السورة دون تفضيل محلي محفوظ.',
    control: 'select',
    options: [
      { value: 'list', labelEn: 'Verse-by-verse list', labelAr: 'قائمة آية بآية' },
      { value: 'continuous', labelEn: 'Continuous reading flow', labelAr: 'قراءة متصلة' }
    ]
  },
  {
    key: 'reader_default_script',
    category: 'reader',
    valueType: 'string',
    defaultValue: 'uthmani',
    labelEn: 'Default Quran script edition',
    labelAr: 'الرسم القرآني الافتراضي',
    descriptionEn: 'Canonical QUL script edition used as default in the reader.',
    descriptionAr: 'طبعة النص القرآني القياسية الافتراضية في القارئ.',
    control: 'select',
    options: [
      { value: 'uthmani', labelEn: 'QUL Uthmani', labelAr: 'العثماني القياسي (QUL)' },
      { value: 'uthmani_simple', labelEn: 'Uthmani Simple', labelAr: 'العثماني الميسّر' },
      { value: 'indopak', labelEn: 'IndoPak Nastaliq', labelAr: 'رسم إندوباك' },
      { value: 'imlaei', labelEn: 'Imlaei Plain', labelAr: 'الرسم الإملائي' }
    ]
  },
  {
    key: 'reader_default_font_px',
    category: 'reader',
    valueType: 'number',
    defaultValue: 30,
    labelEn: 'Default Arabic verse font size',
    labelAr: 'حجم الخط القرآني الافتراضي',
    descriptionEn: 'Default verse typography size in pixels (20px to 44px).',
    descriptionAr: 'حجم خط الآيات الافتراضي بالبكسل (من 20 إلى 44).',
    control: 'number',
    min: 20,
    max: 44,
    step: 1,
    unitEn: 'px',
    unitAr: 'بكسل'
  },
  {
    key: 'search_default_normalize',
    category: 'reader',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Normalize Arabic diacritics by default',
    labelAr: 'تطبيع الحركات افتراضياً في البحث',
    descriptionEn: 'Ignore tashkeel and hamza variations unless exact vocalized match is toggled.',
    descriptionAr: 'تجاوز التشكيل واختلافات الهمزة افتراضياً ما لم يُطلب البحث بالتشكيل.',
    control: 'boolean'
  },
  {
    key: 'search_max_results',
    category: 'reader',
    valueType: 'number',
    defaultValue: 100,
    labelEn: 'Maximum search results per query',
    labelAr: 'الحد الأقصى لنتائج البحث',
    descriptionEn: 'Upper limit of verses returned per search query to keep response times fast.',
    descriptionAr: 'الحد الأعلى للآيات المسترجعة في الاستعلام الواحد لضمان سرعة الاستجابة.',
    control: 'number',
    min: 10,
    max: 500,
    step: 10,
    unitEn: 'results',
    unitAr: 'نتيجة'
  },
  {
    key: 'citation_default_format',
    category: 'reader',
    valueType: 'string',
    defaultValue: 'markdown',
    labelEn: 'Default verse citation export format',
    labelAr: 'صيغة تصدير الإحالة الافتراضية',
    descriptionEn: 'Preferred format highlighted in quick-citation menus across reader and search.',
    descriptionAr: 'الصيغة الافتراضية في قائمة نسخ الاستشهاد في القارئ ونتائج البحث.',
    control: 'select',
    options: [
      { value: 'markdown', labelEn: 'Markdown', labelAr: 'Markdown' },
      { value: 'bibtex', labelEn: 'BibTeX', labelAr: 'BibTeX' },
      { value: 'plain', labelEn: 'Plain text', labelAr: 'نص عادي' }
    ]
  },
  {
    key: 'bookmarks_max_per_user',
    category: 'reader',
    valueType: 'number',
    defaultValue: 500,
    labelEn: 'Bookmark quota per user',
    labelAr: 'الحد الأقصى للإشارات المرجعية لكل مستخدم',
    descriptionEn: 'Maximum saved verse bookmarks allowed per authenticated reviewer account.',
    descriptionAr: 'العدد الأقصى للإشارات المرجعية المحفوظة لكل حساب مسجل.',
    control: 'number',
    min: 20,
    max: 5000,
    step: 10,
    unitEn: 'bookmarks',
    unitAr: 'إشارة'
  },

  // Security & Auth
  {
    key: 'auth_session_ttl_hours',
    category: 'security',
    valueType: 'number',
    defaultValue: 12,
    labelEn: 'Session lifetime (hours)',
    labelAr: 'مدة صلاحية الجلسة (ساعات)',
    descriptionEn: 'Duration before authenticated reviewer browser sessions expire.',
    descriptionAr: 'المدة الزمنية قبل انتهاء صلاحية جلسة تسجيل الدخول للمراجع.',
    control: 'number',
    min: 1,
    max: 720,
    step: 1,
    unitEn: 'hours',
    unitAr: 'ساعة'
  },
  {
    key: 'auth_max_failed_logins',
    category: 'security',
    valueType: 'number',
    defaultValue: 8,
    labelEn: 'Max failed login attempts',
    labelAr: 'الحد الأقصى لمحاولات الدخول الفاشلة',
    descriptionEn: 'Maximum failed attempts permitted within the rate-limit window before lockout.',
    descriptionAr: 'عدد المحاولات الفاشلة المسموح بها قبل التقييد المؤقت.',
    control: 'number',
    min: 3,
    max: 30,
    step: 1,
    unitEn: 'attempts',
    unitAr: 'محاولة'
  },
  {
    key: 'auth_lockout_window_minutes',
    category: 'security',
    valueType: 'number',
    defaultValue: 15,
    labelEn: 'Login rate-limit window',
    labelAr: 'نافذة حظر محاولات الدخول',
    descriptionEn: 'Rolling window in minutes for failed login throttling by email and IP.',
    descriptionAr: 'مدة نافذة احتساب محاولات الدخول الفاشلة بالدقائق.',
    control: 'number',
    min: 1,
    max: 120,
    step: 1,
    unitEn: 'min',
    unitAr: 'دقيقة'
  },
  {
    key: 'auth_require_invite_token',
    category: 'security',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Require admin-issued invites for new accounts',
    labelAr: 'اشتراط دعوة من المدير لإنشاء الحسابات',
    descriptionEn: 'Prevent open self-registration; accounts require administrator invitation tokens.',
    descriptionAr: 'منع التسجيل المفتوح واشتراط رموز دعوة صادرة من مدير النظام.',
    control: 'boolean'
  },
  {
    key: 'auth_min_password_length',
    category: 'security',
    valueType: 'number',
    defaultValue: 12,
    labelEn: 'Minimum password length',
    labelAr: 'الحد الأدنى لطول كلمة المرور',
    descriptionEn: 'Enforced minimum character length when setting or rotating passwords.',
    descriptionAr: 'الحد الأدنى لعدد الأحرف المطلوبة عند تعيين أو تحديث كلمة المرور.',
    control: 'number',
    min: 8,
    max: 64,
    step: 1,
    unitEn: 'chars',
    unitAr: 'حرفاً'
  },
  {
    key: 'security_enforce_same_origin',
    category: 'security',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Enforce strict same-origin mutations',
    labelAr: 'فرض مطابقة المصدر (CSRF) للعمليات المعدّلة',
    descriptionEn: 'Reject cross-origin cookie mutations on admin and reviewer endpoints.',
    descriptionAr: 'رفض طلبات التعديل عابرة المصادر على نقاط نهاية الإدارة والمراجعة.',
    control: 'boolean'
  },
  {
    key: 'security_audit_retention_days',
    category: 'security',
    valueType: 'number',
    defaultValue: 365,
    labelEn: 'Audit log retention window',
    labelAr: 'مدة الاحتفاظ بسجلات التدقيق',
    descriptionEn: 'Policy target in days for retaining configuration, license, and MCP audit logs.',
    descriptionAr: 'المدة المعتمدة بالأيام للاحتفاظ بسجلات التدقيق والتراخيص والتهيئة.',
    control: 'number',
    min: 30,
    max: 3650,
    step: 30,
    unitEn: 'days',
    unitAr: 'يوماً'
  },

  // Corpus & Knowledge
  {
    key: 'corpus_strict_license_gate',
    category: 'corpus',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Enforce license approval gate',
    labelAr: 'فرض بوابة اعتماد التراخيص',
    descriptionEn: 'Keep review_required and permission_required QUL datasets isolated until explicitly approved.',
    descriptionAr: 'إبقاء حزم QUL غير المعتمدة معزولة عن التصدير العام حتى مراجعة ترخيصها.',
    control: 'boolean'
  },
  {
    key: 'corpus_block_unverified_morphology',
    category: 'corpus',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Block unverified morphological guesses',
    labelAr: 'منع عرض الجذور الصرفية غير الموثقة',
    descriptionEn: 'Never synthesize heuristic roots or lemmas; show verified scholarly provenance only.',
    descriptionAr: 'منع التخمين الآلي للجذور والاقتصار على التحليلات الموثقة المراجعة.',
    control: 'boolean'
  },
  {
    key: 'corpus_require_decision_rationale',
    category: 'corpus',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Require scholarly rationale on review decisions',
    labelAr: 'إلزام المراجع بتوثيق مسوّغ القرار',
    descriptionEn: 'Require explanatory rationale and source citations on morphology & license approvals.',
    descriptionAr: 'اشتراط ذكر المبرر العلمي والمصدر المرجعي عند اعتماد التحليلات أو التراخيص.',
    control: 'boolean'
  },
  {
    key: 'corpus_auto_seed_on_boot',
    category: 'corpus',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Run idempotent QUL & Hafs seeding on boot',
    labelAr: 'تشغيل المزامنة التلقائية للنصوص عند الإقلاع',
    descriptionEn: 'Verify SHA-256 checksums and merge bundled corpus datasets automatically before serving.',
    descriptionAr: 'التحقق من بصمات SHA-256 ومزامنة الحزم المدمجة تلقائياً قبل التشغيل.',
    control: 'boolean'
  },
  {
    key: 'corpus_default_similar_score_min',
    category: 'corpus',
    valueType: 'number',
    defaultValue: 25,
    labelEn: 'Minimum similarity score threshold',
    labelAr: 'الحد الأدنى لدرجة تشابه الآيات',
    descriptionEn: 'Default minimum similarity score filter in Mutashabihat and Similar Ayahs explorers.',
    descriptionAr: 'الحد الأدنى الافتراضي لعرض الروابط في مستكشف الآيات المتشابهة.',
    control: 'number',
    min: 0,
    max: 100,
    step: 5,
    unitEn: 'score',
    unitAr: 'نقطة'
  },
  {
    key: 'corpus_curated_themes_public',
    category: 'corpus',
    valueType: 'boolean',
    defaultValue: false,
    labelEn: 'Expose draft curated themes publicly',
    labelAr: 'إتاحة المحاور الموضوعية المسودة للعموم',
    descriptionEn: 'When disabled, only curated themes with status="published" appear on public pages.',
    descriptionAr: 'عند التعطيل، تظهر للجمهور المحاور المنشورة والمعتمدة فقط.',
    control: 'boolean'
  },

  // MCP & API Governance
  {
    key: 'mcp_server_enabled',
    category: 'mcp',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Enable MCP endpoint & AI agent tools',
    labelAr: 'تفعيل خادم MCP وأدوات الوكلاء',
    descriptionEn: 'Master switch controlling Model Context Protocol HTTP and OAuth client access.',
    descriptionAr: 'المفتاح الرئيسي لتشغيل واجهة MCP ووصول الوكلاء المصرّح لهم.',
    control: 'boolean'
  },
  {
    key: 'mcp_default_rate_limit_rpm',
    category: 'mcp',
    valueType: 'number',
    defaultValue: 60,
    labelEn: 'Default API key rate limit',
    labelAr: 'حد الطلبات الافتراضي لمفاتيح MCP',
    descriptionEn: 'Default requests per minute allocated to newly minted MCP API keys.',
    descriptionAr: 'الحد الافتراضي لعدد الطلبات في الدقيقة عند إنشاء مفتاح MCP جديد.',
    control: 'number',
    min: 5,
    max: 1000,
    step: 5,
    unitEn: 'req/min',
    unitAr: 'طلب/دقيقة'
  },
  {
    key: 'mcp_require_confirmation_for_writes',
    category: 'mcp',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Require human confirmation for write tools',
    labelAr: 'اشتراط التأكيد البشري لأدوات التعديل',
    descriptionEn: 'Two-phase confirmation gate for MCP mutating operations on topics, patterns, and notes.',
    descriptionAr: 'تفعيل التحقق المسبق وتأكيد المشرف لأي أداة تعدل البيانات عبر MCP.',
    control: 'boolean'
  },
  {
    key: 'mcp_confirmation_ttl_minutes',
    category: 'mcp',
    valueType: 'number',
    defaultValue: 15,
    labelEn: 'Confirmation challenge TTL',
    labelAr: 'مهلة صلاحية رمز التأكيد',
    descriptionEn: 'Minutes before a pending MCP confirmation token expires automatically.',
    descriptionAr: 'عدد الدقائق قبل انتهاء صلاحية طلب تأكيد الأداة المعلّق.',
    control: 'number',
    min: 1,
    max: 120,
    step: 1,
    unitEn: 'min',
    unitAr: 'دقيقة'
  },
  {
    key: 'mcp_oauth_allow_dynamic_registration',
    category: 'mcp',
    valueType: 'boolean',
    defaultValue: true,
    labelEn: 'Allow RFC 7591 OAuth client registration',
    labelAr: 'السماح بتسجيل عملاء OAuth ديناميكياً',
    descriptionEn: 'Permit compatible MCP clients to register dynamically via /.well-known metadata.',
    descriptionAr: 'إتاحة التسجيل التلقائي لعملاء MCP المتوافقين عبر بيانات الاكتشاف.',
    control: 'boolean'
  },
  {
    key: 'mcp_allowed_origins',
    category: 'mcp',
    valueType: 'json',
    defaultValue: ['http://127.0.0.1:3000', 'http://localhost:3000'],
    labelEn: 'Allowed MCP CORS origins',
    labelAr: 'المصادر المسموحة لـ CORS في MCP',
    descriptionEn: 'JSON array of trusted browser/inspector origins permitted to invoke MCP HTTP routes.',
    descriptionAr: 'مصفوفة JSON للنطاقات الموثوقة المسموح لها بالاتصال بخادم MCP.',
    control: 'json'
  }
];

const BUILTIN_MAP = new Map<string, BuiltinSettingDefinition>(
  BUILTIN_SETTING_DEFINITIONS.map((def) => [def.key, def])
);

const ALLOWED_CATEGORIES = new Set<SettingCategory>([
  'general',
  'reader',
  'security',
  'corpus',
  'mcp',
  'custom'
]);

const ALLOWED_VALUE_TYPES = new Set<SettingValueType>(['string', 'number', 'boolean', 'json']);

let tablesInitialized = false;

export async function ensureSettingsTables(db: QkeDb = getDb()): Promise<void> {
  if (tablesInitialized) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS qke_admin_settings (
      setting_key TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('general','reader','security','corpus','mcp','custom')),
      value_type TEXT NOT NULL CHECK (value_type IN ('string','number','boolean','json')),
      value_json TEXT NOT NULL,
      description_en TEXT NOT NULL DEFAULT '',
      description_ar TEXT NOT NULL DEFAULT '',
      is_builtin INTEGER NOT NULL DEFAULT 0 CHECK (is_builtin IN (0, 1)),
      updated_by_user_id TEXT,
      updated_by_label TEXT,
      updated_at TEXT NOT NULL
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS qke_admin_setting_events (
      id TEXT PRIMARY KEY,
      setting_key TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('update','create_custom','update_custom','delete_custom','reset','import')),
      previous_value_json TEXT,
      new_value_json TEXT,
      actor_user_id TEXT,
      actor_label TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    )
  `);
  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_qke_admin_settings_category ON qke_admin_settings(category, setting_key)`
  );
  await db.query(
    `CREATE INDEX IF NOT EXISTS idx_qke_admin_setting_events_created ON qke_admin_setting_events(created_at DESC)`
  );
  tablesInitialized = true;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function validateSettingValue(
  valueType: SettingValueType,
  rawValue: unknown,
  def?: BuiltinSettingDefinition
): { ok: true; value: unknown } | { ok: false; error: string } {
  if (valueType === 'boolean') {
    if (typeof rawValue === 'boolean') return { ok: true, value: rawValue };
    if (rawValue === 'true' || rawValue === 1) return { ok: true, value: true };
    if (rawValue === 'false' || rawValue === 0) return { ok: true, value: false };
    return { ok: false, error: 'Value must be a boolean.' };
  }

  if (valueType === 'number') {
    const num = typeof rawValue === 'number' ? rawValue : Number(rawValue);
    if (!Number.isFinite(num)) return { ok: false, error: 'Value must be a finite number.' };
    if (def?.min !== undefined && num < def.min) {
      return { ok: false, error: `Value must be at least ${def.min}.` };
    }
    if (def?.max !== undefined && num > def.max) {
      return { ok: false, error: `Value must not exceed ${def.max}.` };
    }
    return { ok: true, value: num };
  }

  if (valueType === 'string') {
    if (typeof rawValue !== 'string') return { ok: false, error: 'Value must be a string.' };
    if (rawValue.length > 8000) return { ok: false, error: 'String value exceeds 8000 characters.' };
    if (def?.options && def.options.length > 0) {
      const allowed = def.options.map((o) => o.value);
      if (!allowed.includes(rawValue)) {
        return { ok: false, error: `Value must be one of: ${allowed.join(', ')}.` };
      }
    }
    return { ok: true, value: rawValue };
  }

  // json
  if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (!trimmed) return { ok: false, error: 'JSON value cannot be empty.' };
    try {
      const parsed = JSON.parse(trimmed);
      return { ok: true, value: parsed };
    } catch {
      return { ok: false, error: 'Value must be valid JSON.' };
    }
  }
  if (rawValue === undefined) {
    return { ok: false, error: 'JSON value is required.' };
  }
  try {
    JSON.stringify(rawValue);
    return { ok: true, value: rawValue };
  } catch {
    return { ok: false, error: 'Value must be serializable JSON.' };
  }
}

export function isValidCustomSettingKey(key: string): boolean {
  return /^[a-z][a-z0-9_.-]{1,78}$/.test(key);
}

interface SettingDbRow {
  setting_key: string;
  category: string;
  value_type: string;
  value_json: string;
  description_en: string;
  description_ar: string;
  is_builtin: number;
  updated_by_user_id: string | null;
  updated_by_label: string | null;
  updated_at: string;
}

interface SettingEventDbRow {
  id: string;
  setting_key: string;
  action: string;
  previous_value_json: string | null;
  new_value_json: string | null;
  actor_user_id: string | null;
  actor_label: string | null;
  note: string | null;
  created_at: string;
}

function valuesEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export async function listAdminSettings(): Promise<{
  settings: AdminSettingRecord[];
  events: AdminSettingEventRecord[];
  diagnostics: RuntimeDiagnostics;
}> {
  const db = getDb();
  await ensureSettingsTables(db);

  const [rowsRes, eventsRes, diagnostics] = await Promise.all([
    db.query<SettingDbRow>(
      `SELECT setting_key, category, value_type, value_json, description_en, description_ar,
              is_builtin, updated_by_user_id, updated_by_label, updated_at
       FROM qke_admin_settings
       ORDER BY setting_key ASC`
    ),
    db.query<SettingEventDbRow>(
      `SELECT id, setting_key, action, previous_value_json, new_value_json,
              actor_user_id, actor_label, note, created_at
       FROM qke_admin_setting_events
       ORDER BY created_at DESC
       LIMIT 100`
    ),
    getRuntimeDiagnostics()
  ]);

  const storedMap = new Map<string, SettingDbRow>(rowsRes.rows.map((r) => [r.setting_key, r]));
  const settings: AdminSettingRecord[] = [];

  for (const def of BUILTIN_SETTING_DEFINITIONS) {
    const stored = storedMap.get(def.key);
    const parsed = stored ? safeParseJson<unknown>(stored.value_json, def.defaultValue) : def.defaultValue;
    settings.push({
      key: def.key,
      category: def.category,
      valueType: def.valueType,
      value: parsed,
      defaultValue: def.defaultValue,
      isBuiltin: true,
      isModified: Boolean(stored && !valuesEqual(parsed, def.defaultValue)),
      labelEn: def.labelEn,
      labelAr: def.labelAr,
      descriptionEn: def.descriptionEn,
      descriptionAr: def.descriptionAr,
      control: def.control,
      options: def.options,
      min: def.min,
      max: def.max,
      step: def.step,
      unitEn: def.unitEn,
      unitAr: def.unitAr,
      requiresRestart: def.requiresRestart,
      updatedByUserId: stored?.updated_by_user_id ?? null,
      updatedByLabel: stored?.updated_by_label ?? null,
      updatedAt: stored?.updated_at ?? null
    });
  }

  for (const row of rowsRes.rows) {
    if (BUILTIN_MAP.has(row.setting_key)) continue;
    const category = ALLOWED_CATEGORIES.has(row.category as SettingCategory)
      ? (row.category as SettingCategory)
      : 'custom';
    const valueType = ALLOWED_VALUE_TYPES.has(row.value_type as SettingValueType)
      ? (row.value_type as SettingValueType)
      : 'string';
    const parsed = safeParseJson<unknown>(row.value_json, null);
    settings.push({
      key: row.setting_key,
      category,
      valueType,
      value: parsed,
      defaultValue: null,
      isBuiltin: false,
      isModified: false,
      labelEn: row.setting_key,
      labelAr: row.setting_key,
      descriptionEn: row.description_en || 'Custom configuration key.',
      descriptionAr: row.description_ar || 'مفتاح تهيئة مخصص.',
      control: valueType === 'boolean' ? 'boolean' : valueType === 'number' ? 'number' : valueType === 'json' ? 'json' : 'text',
      updatedByUserId: row.updated_by_user_id,
      updatedByLabel: row.updated_by_label,
      updatedAt: row.updated_at
    });
  }

  const events: AdminSettingEventRecord[] = eventsRes.rows.map((ev) => ({
    id: ev.id,
    settingKey: ev.setting_key,
    action: ev.action as AdminSettingEventRecord['action'],
    previousValue: ev.previous_value_json !== null ? safeParseJson<unknown>(ev.previous_value_json, null) : null,
    newValue: ev.new_value_json !== null ? safeParseJson<unknown>(ev.new_value_json, null) : null,
    actorUserId: ev.actor_user_id,
    actorLabel: ev.actor_label,
    note: ev.note,
    createdAt: ev.created_at
  }));

  return { settings, events, diagnostics };
}

export async function getPublicSettingsSummary(): Promise<{
  siteNameEn: string;
  siteNameAr: string;
  maintenanceMode: boolean;
  maintenanceBannerEn: string;
  maintenanceBannerAr: string;
  defaultLocale: 'ar' | 'en';
}> {
  const fallback = {
    siteNameEn: 'Midad — Quranic Knowledge Engine',
    siteNameAr: 'مِداد — محرك المعرفة القرآنية',
    maintenanceMode: false,
    maintenanceBannerEn: 'Scheduled scholarly corpus verification is in progress. Read access remains available.',
    maintenanceBannerAr: 'تُجرى حالياً أعمال صيانة ومراجعة للمدوّنة القرآنية. القراءة والبحث متاحان.',
    defaultLocale: 'ar' as const
  };
  try {
    const db = getDb();
    await ensureSettingsTables(db);
    const res = await db.query<{ setting_key: string; value_json: string }>(
      `SELECT setting_key, value_json
       FROM qke_admin_settings
       WHERE setting_key IN (
         'site_name_en', 'site_name_ar', 'maintenance_mode',
         'maintenance_banner_en', 'maintenance_banner_ar', 'default_locale'
       )`
    );
    const map = new Map<string, unknown>(
      res.rows.map((r) => [r.setting_key, safeParseJson<unknown>(r.value_json, null)])
    );
    return {
      siteNameEn: typeof map.get('site_name_en') === 'string' ? (map.get('site_name_en') as string) : fallback.siteNameEn,
      siteNameAr: typeof map.get('site_name_ar') === 'string' ? (map.get('site_name_ar') as string) : fallback.siteNameAr,
      maintenanceMode: map.get('maintenance_mode') === true,
      maintenanceBannerEn:
        typeof map.get('maintenance_banner_en') === 'string'
          ? (map.get('maintenance_banner_en') as string)
          : fallback.maintenanceBannerEn,
      maintenanceBannerAr:
        typeof map.get('maintenance_banner_ar') === 'string'
          ? (map.get('maintenance_banner_ar') as string)
          : fallback.maintenanceBannerAr,
      defaultLocale: map.get('default_locale') === 'en' ? 'en' : 'ar'
    };
  } catch {
    return fallback;
  }
}

export async function getRuntimeDiagnostics(): Promise<RuntimeDiagnostics> {
  const db = getDb();
  await ensureSettingsTables(db);
  const healthy = await db.health().catch(() => false);
  const nowIso = new Date().toISOString();

  const scalar = async (sql: string, params: readonly unknown[] = []): Promise<number> => {
    try {
      const r = await db.query<{ c: number | string }>(sql, params);
      return Number(r.rows[0]?.c ?? 0);
    } catch {
      return 0;
    }
  };

  const [users, activeSessions, topics, mutashabihat, qulDatasets, settingsStored] = await Promise.all([
    scalar('SELECT COUNT(*) AS c FROM qke_users'),
    scalar('SELECT COUNT(*) AS c FROM qke_auth_sessions WHERE revoked_at IS NULL AND expires_at > $1', [nowIso]),
    scalar("SELECT COUNT(*) AS c FROM qke_topics WHERE status = 'published'"),
    scalar("SELECT COUNT(*) AS c FROM qke_mutashabihat_phrases WHERE status = 'published'"),
    scalar('SELECT COUNT(*) AS c FROM qke_qul_datasets'),
    scalar('SELECT COUNT(*) AS c FROM qke_admin_settings')
  ]);

  let sqlitePath: string | null = null;
  let sqliteSizeBytes: number | null = null;
  if (db.driver === 'sqlite') {
    const resolved = resolveSqliteFilePath();
    sqlitePath = resolved;
    if (resolved !== ':memory:') {
      try {
        sqliteSizeBytes = fs.statSync(resolved).size;
      } catch {
        sqliteSizeBytes = null;
      }
    }
  }

  const maskSecret = (raw: string | undefined): { configured: boolean; maskedValue: string } => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return { configured: false, maskedValue: 'Unset' };
    return { configured: true, maskedValue: `Configured (${trimmed.length} chars)` };
  };

  const envVars: RuntimeEnvVarStatus[] = [
    {
      name: 'DATABASE_DRIVER',
      scope: 'database',
      configured: Boolean((process.env.DATABASE_DRIVER ?? '').trim()),
      maskedValue: (process.env.DATABASE_DRIVER ?? '').trim() || `auto (${db.driver})`,
      descriptionEn: 'Explicit database driver override (sqlite or postgres).',
      descriptionAr: 'تحديد محرك قاعدة البيانات صراحةً (sqlite أو postgres).'
    },
    {
      name: 'DATABASE_URL',
      scope: 'database',
      ...maskSecret(process.env.DATABASE_URL),
      descriptionEn: 'PostgreSQL connection string (masked for security).',
      descriptionAr: 'رابط اتصال PostgreSQL (محجوب لحماية البيانات السرية).'
    },
    {
      name: 'SQLITE_PATH',
      scope: 'database',
      configured: Boolean((process.env.SQLITE_PATH ?? '').trim()),
      maskedValue: (process.env.SQLITE_PATH ?? '').trim() || 'auto (data/qke-dev.sqlite)',
      descriptionEn: 'Filesystem path for local SQLite WAL database.',
      descriptionAr: 'مسار ملف قاعدة بيانات SQLite المحلية.'
    },
    {
      name: 'QKE_REVIEWER_EMAIL',
      scope: 'auth',
      ...maskSecret(process.env.QKE_REVIEWER_EMAIL),
      descriptionEn: 'Optional bootstrap administrator email for initial setup.',
      descriptionAr: 'بريد المدير التمهيدي للإعداد الأولي عند تفعيله.'
    },
    {
      name: 'QKE_API_INTERNAL_URL',
      scope: 'runtime',
      configured: Boolean((process.env.QKE_API_INTERNAL_URL ?? '').trim()),
      maskedValue: (process.env.QKE_API_INTERNAL_URL ?? '').trim() || 'http://127.0.0.1:3000',
      descriptionEn: 'Internal Next.js SSR origin used for authenticated proxy fetches.',
      descriptionAr: 'العنوان الداخلي لخادم Next.js المستخدم في طلبات الخادم.'
    },
    {
      name: 'NEXT_PUBLIC_SITE_URL',
      scope: 'runtime',
      configured: Boolean((process.env.NEXT_PUBLIC_SITE_URL ?? '').trim()),
      maskedValue: (process.env.NEXT_PUBLIC_SITE_URL ?? '').trim() || 'Request host fallback',
      descriptionEn: 'Canonical public base URL for links, OAuth discovery, and SEO metadata.',
      descriptionAr: 'الرابط العام الأساسي للمنصة وبيانات اكتشاف OAuth ومحركات البحث.'
    }
  ];

  return {
    nodeVersion: process.version,
    platform: `${process.platform} (${process.arch})`,
    driver: db.driver,
    sqlitePath,
    sqliteSizeBytes,
    healthy,
    uptimeSeconds: Math.round(process.uptime()),
    counts: {
      users,
      activeSessions,
      topics,
      mutashabihat,
      qulDatasets,
      settingsStored
    },
    envVars,
    checkedAt: nowIso
  };
}

export async function updateSettingsBatch(args: {
  updates: Array<{ key: string; value: unknown }>;
  actorUserId: string;
  actorLabel: string;
  note?: string;
  action?: 'update' | 'import';
}): Promise<{ updatedCount: number; unchangedCount: number }> {
  const db = getDb();
  await ensureSettingsTables(db);
  if (!Array.isArray(args.updates) || args.updates.length === 0) {
    throw Object.assign(new Error('At least one setting update is required.'), { status: 400 });
  }
  if (args.updates.length > 100) {
    throw Object.assign(new Error('Batch size cannot exceed 100 settings.'), { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const cleanNote = args.note?.trim() ? args.note.trim().slice(0, 500) : null;
  const eventAction = args.action ?? 'update';

  let updatedCount = 0;
  let unchangedCount = 0;

  await db.withTransaction(async (tx) => {
    for (const item of args.updates) {
      const key = String(item.key ?? '').trim();
      if (!key) {
        throw Object.assign(new Error('Setting key cannot be empty.'), { status: 400 });
      }

      const builtin = BUILTIN_MAP.get(key);
      const existingRes = await tx.query<SettingDbRow>(
        `SELECT setting_key, category, value_type, value_json, description_en, description_ar,
                is_builtin, updated_by_user_id, updated_by_label, updated_at
         FROM qke_admin_settings
         WHERE setting_key = $1`,
        [key]
      );
      const existing = existingRes.rows[0];

      if (!builtin && !existing) {
        throw Object.assign(new Error(`Unknown setting key "${key}". Create it as a custom key first.`), {
          status: 404
        });
      }

      const valueType: SettingValueType = builtin
        ? builtin.valueType
        : ALLOWED_VALUE_TYPES.has((existing?.value_type ?? '') as SettingValueType)
          ? (existing!.value_type as SettingValueType)
          : 'string';

      const validated = validateSettingValue(valueType, item.value, builtin);
      if (!validated.ok) {
        throw Object.assign(new Error(`${key}: ${validated.error}`), { status: 400 });
      }

      const previousValue = existing
        ? safeParseJson<unknown>(existing.value_json, null)
        : builtin
          ? builtin.defaultValue
          : null;

      if (valuesEqual(previousValue, validated.value) && existing) {
        unchangedCount += 1;
        continue;
      }

      const valueJson = JSON.stringify(validated.value);
      const category = builtin ? builtin.category : existing!.category;
      const descEn = builtin ? builtin.descriptionEn : existing!.description_en;
      const descAr = builtin ? builtin.descriptionAr : existing!.description_ar;
      const isBuiltinInt = builtin ? 1 : 0;

      if (existing) {
        await tx.query(
          `UPDATE qke_admin_settings
           SET value_json = $1,
               updated_by_user_id = $2,
               updated_by_label = $3,
               updated_at = $4
           WHERE setting_key = $5`,
          [valueJson, args.actorUserId, args.actorLabel, nowIso, key]
        );
      } else {
        await tx.query(
          `INSERT INTO qke_admin_settings (
             setting_key, category, value_type, value_json,
             description_en, description_ar, is_builtin,
             updated_by_user_id, updated_by_label, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            key,
            category,
            valueType,
            valueJson,
            descEn,
            descAr,
            isBuiltinInt,
            args.actorUserId,
            args.actorLabel,
            nowIso
          ]
        );
      }

      await tx.query(
        `INSERT INTO qke_admin_setting_events (
           id, setting_key, action, previous_value_json, new_value_json,
           actor_user_id, actor_label, note, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          newUuid(),
          key,
          builtin ? eventAction : eventAction === 'import' ? 'import' : 'update_custom',
          JSON.stringify(previousValue),
          valueJson,
          args.actorUserId,
          args.actorLabel,
          cleanNote,
          nowIso
        ]
      );

      updatedCount += 1;
    }
  });

  return { updatedCount, unchangedCount };
}

export async function upsertCustomSetting(args: {
  key: string;
  category?: SettingCategory;
  valueType: SettingValueType;
  value: unknown;
  descriptionEn?: string;
  descriptionAr?: string;
  actorUserId: string;
  actorLabel: string;
  note?: string;
}): Promise<{ created: boolean }> {
  const db = getDb();
  await ensureSettingsTables(db);

  const key = args.key.trim();
  if (!isValidCustomSettingKey(key)) {
    throw Object.assign(
      new Error('Key must start with a lowercase letter and contain only a-z, 0-9, _, -, or . (2-80 chars).'),
      { status: 400 }
    );
  }
  if (BUILTIN_MAP.has(key)) {
    throw Object.assign(new Error(`"${key}" is a built-in setting and cannot be overwritten as custom.`), {
      status: 400
    });
  }
  if (!ALLOWED_VALUE_TYPES.has(args.valueType)) {
    throw Object.assign(new Error('Invalid valueType. Expected string, number, boolean, or json.'), { status: 400 });
  }

  const category: SettingCategory =
    args.category && ALLOWED_CATEGORIES.has(args.category) ? args.category : 'custom';

  const validated = validateSettingValue(args.valueType, args.value);
  if (!validated.ok) {
    throw Object.assign(new Error(validated.error), { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const valueJson = JSON.stringify(validated.value);
  const descEn = (args.descriptionEn ?? '').trim().slice(0, 500);
  const descAr = (args.descriptionAr ?? '').trim().slice(0, 500);
  const cleanNote = args.note?.trim() ? args.note.trim().slice(0, 500) : null;

  let created = false;

  await db.withTransaction(async (tx) => {
    const existingRes = await tx.query<SettingDbRow>(
      `SELECT setting_key, value_json FROM qke_admin_settings WHERE setting_key = $1`,
      [key]
    );
    const existing = existingRes.rows[0];
    created = !existing;

    if (existing) {
      await tx.query(
        `UPDATE qke_admin_settings
         SET category = $1,
             value_type = $2,
             value_json = $3,
             description_en = $4,
             description_ar = $5,
             updated_by_user_id = $6,
             updated_by_label = $7,
             updated_at = $8
         WHERE setting_key = $9`,
        [category, args.valueType, valueJson, descEn, descAr, args.actorUserId, args.actorLabel, nowIso, key]
      );
    } else {
      await tx.query(
        `INSERT INTO qke_admin_settings (
           setting_key, category, value_type, value_json,
           description_en, description_ar, is_builtin,
           updated_by_user_id, updated_by_label, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7, $8, $9)`,
        [key, category, args.valueType, valueJson, descEn, descAr, args.actorUserId, args.actorLabel, nowIso]
      );
    }

    await tx.query(
      `INSERT INTO qke_admin_setting_events (
         id, setting_key, action, previous_value_json, new_value_json,
         actor_user_id, actor_label, note, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        newUuid(),
        key,
        existing ? 'update_custom' : 'create_custom',
        existing ? existing.value_json : null,
        valueJson,
        args.actorUserId,
        args.actorLabel,
        cleanNote,
        nowIso
      ]
    );
  });

  return { created };
}

export async function deleteCustomSetting(args: {
  key: string;
  actorUserId: string;
  actorLabel: string;
  note?: string;
}): Promise<void> {
  const db = getDb();
  await ensureSettingsTables(db);
  const key = args.key.trim();
  if (!key) {
    throw Object.assign(new Error('Setting key is required.'), { status: 400 });
  }
  if (BUILTIN_MAP.has(key)) {
    throw Object.assign(new Error('Built-in settings cannot be deleted; use reset instead.'), { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const cleanNote = args.note?.trim() ? args.note.trim().slice(0, 500) : null;

  await db.withTransaction(async (tx) => {
    const existingRes = await tx.query<{ setting_key: string; value_json: string; is_builtin: number }>(
      `SELECT setting_key, value_json, is_builtin FROM qke_admin_settings WHERE setting_key = $1`,
      [key]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw Object.assign(new Error(`Custom setting "${key}" was not found.`), { status: 404 });
    }
    if (existing.is_builtin === 1) {
      throw Object.assign(new Error('Built-in settings cannot be deleted.'), { status: 400 });
    }

    await tx.query(`DELETE FROM qke_admin_settings WHERE setting_key = $1`, [key]);
    await tx.query(
      `INSERT INTO qke_admin_setting_events (
         id, setting_key, action, previous_value_json, new_value_json,
         actor_user_id, actor_label, note, created_at
       ) VALUES ($1, $2, 'delete_custom', $3, NULL, $4, $5, $6, $7)`,
      [newUuid(), key, existing.value_json, args.actorUserId, args.actorLabel, cleanNote, nowIso]
    );
  });
}

export async function resetSettingsScope(args: {
  key?: string;
  category?: BuiltinSettingCategory | 'all';
  actorUserId: string;
  actorLabel: string;
  note?: string;
}): Promise<{ resetCount: number }> {
  const db = getDb();
  await ensureSettingsTables(db);
  const nowIso = new Date().toISOString();
  const cleanNote = args.note?.trim() ? args.note.trim().slice(0, 500) : null;

  let targets: BuiltinSettingDefinition[] = [];
  if (args.key) {
    const def = BUILTIN_MAP.get(args.key.trim());
    if (!def) {
      throw Object.assign(new Error(`Unknown built-in setting "${args.key}".`), { status: 404 });
    }
    targets = [def];
  } else if (args.category && args.category !== 'all') {
    targets = BUILTIN_SETTING_DEFINITIONS.filter((d) => d.category === args.category);
    if (targets.length === 0) {
      throw Object.assign(new Error(`Unknown category "${args.category}".`), { status: 400 });
    }
  } else {
    targets = [...BUILTIN_SETTING_DEFINITIONS];
  }

  let resetCount = 0;

  await db.withTransaction(async (tx) => {
    for (const def of targets) {
      const existingRes = await tx.query<{ value_json: string }>(
        `SELECT value_json FROM qke_admin_settings WHERE setting_key = $1`,
        [def.key]
      );
      const existing = existingRes.rows[0];
      if (!existing) continue;

      await tx.query(`DELETE FROM qke_admin_settings WHERE setting_key = $1`, [def.key]);
      await tx.query(
        `INSERT INTO qke_admin_setting_events (
           id, setting_key, action, previous_value_json, new_value_json,
           actor_user_id, actor_label, note, created_at
         ) VALUES ($1, $2, 'reset', $3, $4, $5, $6, $7, $8)`,
        [
          newUuid(),
          def.key,
          existing.value_json,
          JSON.stringify(def.defaultValue),
          args.actorUserId,
          args.actorLabel,
          cleanNote,
          nowIso
        ]
      );
      resetCount += 1;
    }
  });

  return { resetCount };
}
