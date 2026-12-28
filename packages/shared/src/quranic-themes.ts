export type ThemeNodeKind = 'domain' | 'category' | 'theme' | 'concept' | 'other';
export type ThemeLabelType = 'preferred' | 'alternate' | 'transliteration' | 'keyword';
export type ThemeAssertionKind = 'explicit' | 'implicit';
export type ThemeAnnotationMethod = 'human' | 'llm_suggested' | 'imported_original';

export interface CreateThemeInput {
  slug: string;
  nodeKind: ThemeNodeKind;
  parentId: string | null;
  definition: string | null;
  scopeNote: string | null;
  sortOrder: number;
  labels: Array<{ locale: string; label: string; normalizedLabel: string; labelType: ThemeLabelType }>;
}

export interface CreateThemeAssignmentInput {
  themeId: string;
  surahNumber: number;
  ayahNumber: number;
  spanStartWord: number | null;
  spanEndWord: number | null;
  assertionKind: ThemeAssertionKind;
  evidenceNote: string;
  annotationMethod: ThemeAnnotationMethod;
  confidence: number | null;
  sources: Array<{ sourceReferenceId: string; supportType: 'supports' | 'contradicts' | 'contextualizes' | 'quotes'; note: string | null }>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NODE_KINDS = new Set<ThemeNodeKind>(['domain', 'category', 'theme', 'concept', 'other']);
const LABEL_TYPES = new Set<ThemeLabelType>(['preferred', 'alternate', 'transliteration', 'keyword']);
const ASSERTIONS = new Set<ThemeAssertionKind>(['explicit', 'implicit']);
const METHODS = new Set<ThemeAnnotationMethod>(['human', 'llm_suggested', 'imported_original']);
const SUPPORT_TYPES = new Set(['supports', 'contradicts', 'contextualizes', 'quotes']);

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Request body must be an object.');
  return value as Record<string, unknown>;
}
function requiredText(value: unknown, field: string, max = 4000): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new Error(`${field} is required and must be at most ${max} characters.`);
  return value.trim();
}
function optionalText(value: unknown, field: string, max = 4000): string | null {
  if (value === undefined || value === null || value === '') return null;
  return requiredText(value, field, max);
}
function integer(value: unknown, field: string, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${field} must be an integer between ${min} and ${max}.`);
  return n;
}

export function validateCreateThemeInput(value: unknown): CreateThemeInput {
  const input = record(value);
  const slug = requiredText(input.slug, 'slug', 120).toLowerCase();
  if (!SLUG.test(slug)) throw new Error('slug must contain lowercase letters, numbers, and single hyphens only.');
  const nodeKind = input.nodeKind as ThemeNodeKind;
  if (!NODE_KINDS.has(nodeKind)) throw new Error('nodeKind is invalid.');
  const parentId = input.parentId === undefined || input.parentId === null || input.parentId === '' ? null : requiredText(input.parentId, 'parentId', 36);
  if (parentId && !UUID.test(parentId)) throw new Error('parentId must be a UUID.');
  const sortOrder = input.sortOrder === undefined ? 0 : integer(input.sortOrder, 'sortOrder', 0, 1000000);
  const rawLabels = input.labels === undefined ? [] : input.labels;
  if (!Array.isArray(rawLabels) || rawLabels.length > 100) throw new Error('labels must be an array with at most 100 entries.');
  const labels = rawLabels.map((item, index) => {
    const label = record(item);
    const locale = requiredText(label.locale, `labels[${index}].locale`, 16).toLowerCase();
    if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/.test(locale)) throw new Error('Label locale is invalid.');
    const text = requiredText(label.label, `labels[${index}].label`, 240);
    const labelType = (label.labelType ?? 'preferred') as ThemeLabelType;
    if (!LABEL_TYPES.has(labelType)) throw new Error('labelType is invalid.');
    return { locale, label: text, normalizedLabel: text.normalize('NFKC').replace(/\s+/g, ' ').trim(), labelType };
  });
  const preferred = new Set<string>();
  for (const label of labels) {
    if (label.labelType !== 'preferred') continue;
    if (preferred.has(label.locale)) throw new Error('Only one preferred label per locale is allowed.');
    preferred.add(label.locale);
  }
  return {
    slug, nodeKind, parentId,
    definition: optionalText(input.definition, 'definition'),
    scopeNote: optionalText(input.scopeNote, 'scopeNote'),
    sortOrder, labels
  };
}

export function validateThemeAssignmentInput(value: unknown): CreateThemeAssignmentInput {
  const input = record(value);
  const themeId = requiredText(input.themeId, 'themeId', 36);
  if (!UUID.test(themeId)) throw new Error('themeId must be a UUID.');
  const surahNumber = integer(input.surahNumber, 'surahNumber', 1, 114);
  const ayahNumber = integer(input.ayahNumber, 'ayahNumber', 1, 300);
  const hasStart = input.spanStartWord !== undefined && input.spanStartWord !== null;
  const hasEnd = input.spanEndWord !== undefined && input.spanEndWord !== null;
  if (hasStart !== hasEnd) throw new Error('Both spanStartWord and spanEndWord must be provided together.');
  const spanStartWord = hasStart ? integer(input.spanStartWord, 'spanStartWord', 1, 500) : null;
  const spanEndWord = hasEnd ? integer(input.spanEndWord, 'spanEndWord', spanStartWord!, 500) : null;
  const assertionKind = input.assertionKind as ThemeAssertionKind;
  if (!ASSERTIONS.has(assertionKind)) throw new Error('assertionKind must be explicit or implicit.');
  const evidenceNote = requiredText(input.evidenceNote, 'evidenceNote', 8000);
  const annotationMethod = (input.annotationMethod ?? 'human') as ThemeAnnotationMethod;
  if (!METHODS.has(annotationMethod)) throw new Error('annotationMethod is invalid.');
  const confidence = input.confidence === undefined || input.confidence === null ? null : Number(input.confidence);
  if (confidence !== null && (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)) throw new Error('confidence must be between 0 and 1.');
  const rawSources = input.sources === undefined ? [] : input.sources;
  if (!Array.isArray(rawSources) || rawSources.length > 30) throw new Error('sources must be an array with at most 30 entries.');
  const sources = rawSources.map((item, index) => {
    const source = record(item);
    const sourceReferenceId = requiredText(source.sourceReferenceId, `sources[${index}].sourceReferenceId`, 36);
    if (!UUID.test(sourceReferenceId)) throw new Error('sourceReferenceId must be a UUID.');
    const supportType = String(source.supportType ?? 'supports');
    if (!SUPPORT_TYPES.has(supportType)) throw new Error('source supportType is invalid.');
    return { sourceReferenceId, supportType: supportType as 'supports' | 'contradicts' | 'contextualizes' | 'quotes', note: optionalText(source.note, 'source note', 2000) };
  });
  if (annotationMethod === 'llm_suggested' && input.status === 'published') throw new Error('LLM-suggested annotations cannot be published at creation.');
  return { themeId, surahNumber, ayahNumber, spanStartWord, spanEndWord, assertionKind, evidenceNote, annotationMethod, confidence, sources };
}

/** Validate a partial draft-theme update without silently defaulting omitted fields. */
export function validateThemePatchInput(value: unknown): Partial<CreateThemeInput> {
  const input=record(value);
  const patch: Partial<CreateThemeInput> = {};
  if(input.slug!==undefined){
    const slug=requiredText(input.slug,'slug',120).toLowerCase();
    if(!SLUG.test(slug)) throw new Error('slug must contain lowercase letters, numbers, and single hyphens only.');
    patch.slug=slug;
  }
  if(input.nodeKind!==undefined){
    const kind=input.nodeKind as ThemeNodeKind;
    if(!NODE_KINDS.has(kind)) throw new Error('nodeKind is invalid.');
    patch.nodeKind=kind;
  }
  if(input.parentId!==undefined){
    const parentId=input.parentId===null||input.parentId===''?null:requiredText(input.parentId,'parentId',36);
    if(parentId&&!UUID.test(parentId)) throw new Error('parentId must be a UUID.');
    patch.parentId=parentId;
  }
  if(input.definition!==undefined) patch.definition=optionalText(input.definition,'definition');
  if(input.scopeNote!==undefined) patch.scopeNote=optionalText(input.scopeNote,'scopeNote');
  if(input.sortOrder!==undefined) patch.sortOrder=integer(input.sortOrder,'sortOrder',0,1000000);
  if(!Object.keys(patch).length) throw new Error('No editable fields supplied.');
  return patch;
}
