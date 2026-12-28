import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCreateThemeInput, validateThemeAssignmentInput } from '../apps/api/src/themes/themes.validation.ts';

test('theme creation requires a stable slug and supported node kind', () => {
  assert.throws(() => validateCreateThemeInput({ slug: 'Bad Slug', nodeKind: 'theme' }), /slug/i);
  assert.throws(() => validateCreateThemeInput({ slug: 'good-slug', nodeKind: 'unknown' }), /nodeKind/i);
});

test('theme creation normalizes localized labels and accepts an optional parent', () => {
  const result = validateCreateThemeInput({
    slug: 'prayer-times',
    nodeKind: 'concept',
    parentId: '8b1f2f7e-32d2-4b1a-8b0e-4f6c1c8d2f11',
    labels: [{ locale: 'ar', label: 'أوقات الصلاة', labelType: 'preferred' }]
  });
  assert.equal(result.slug, 'prayer-times');
  assert.equal(result.labels[0]?.normalizedLabel, 'أوقات الصلاة');
});

test('assignment requires paired positive inclusive word span and evidence rationale', () => {
  assert.throws(() => validateThemeAssignmentInput({
    themeId: '8b1f2f7e-32d2-4b1a-8b0e-4f6c1c8d2f11',
    surahNumber: 2, ayahNumber: 255, spanStartWord: 2,
    assertionKind: 'explicit', evidenceNote: 'Direct wording'
  }), /span/i);
  assert.throws(() => validateThemeAssignmentInput({
    themeId: '8b1f2f7e-32d2-4b1a-8b0e-4f6c1c8d2f11',
    surahNumber: 2, ayahNumber: 255,
    assertionKind: 'implicit', evidenceNote: '   '
  }), /evidence/i);
});

test('assignment accepts verse-level and explicit/implicit annotations with bounded confidence', () => {
  const result = validateThemeAssignmentInput({
    themeId: '8b1f2f7e-32d2-4b1a-8b0e-4f6c1c8d2f11',
    surahNumber: 2, ayahNumber: 255,
    assertionKind: 'implicit', evidenceNote: 'Meaning inferred from the complete verse.',
    confidence: 0.72, annotationMethod: 'llm_suggested'
  });
  assert.equal(result.assertionKind, 'implicit');
  assert.equal(result.annotationMethod, 'llm_suggested');
});
