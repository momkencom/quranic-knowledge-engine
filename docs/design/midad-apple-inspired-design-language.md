# Midad Apple-inspired Design Language

## Intent
Create a calm, precise, mobile-first interface for Quranic reading and research. This is an Apple-inspired design language, not a reproduction of Apple UI. Midad retains its Arabic-first identity, Quran-specific typography, and blue interaction accent.

## Design principles
- Content before chrome: Quranic text remains the visual and semantic focal point. Never apply blur, translucency, gradients, or decorative overlays to ayah text.
- Layered neutral surfaces: distinguish page, secondary, elevated, and overlay surfaces with restrained contrast.
- Clear hierarchy: use spacing, typography, and grouping before borders or shadows.
- Quiet interaction: short, purposeful transitions; visible keyboard focus; respect reduced-motion preferences.
- Ergonomic controls: primary touch controls target at least 44 CSS pixels; dense secondary controls may remain compact only when their hit area is expanded.
- Direction-aware layout: use logical CSS properties and validate Arabic RTL and English LTR.

## Tokens
- Typography: IBM Plex Sans Arabic for interface text; Noto Naskh Arabic for Quranic text. Preserve existing font loading and `.quran-text` line-height.
- Accent: retain Midad blue (`--primary`) for actionable and selected states.
- Surfaces: `--background`, `--surface-secondary`, `--surface-tertiary`, and `--surface-elevated`.
- Shape: `--radius-control`, `--radius-card`, and `--radius-overlay`.
- Elevation: use `--shadow-2` and `--shadow-4` sparingly; avoid heavy shadows on content surfaces.
- Themes: every semantic surface must have a readable dark-mode value.

## Scope and sequence
1. Foundation tokens and compatibility aliases.
2. App shell, navigation, mobile tab bar, and drawer.
3. Dashboard and shared cards/actions.
4. Quran reader controls and reading canvas.
5. Search, topics, and discovery flows.
6. RTL/LTR, light/dark, keyboard, reduced-motion, and narrow viewport verification.

## Acceptance criteria
- No loss of Quran text, recitation marks, or reading legibility.
- No horizontal overflow at narrow mobile widths.
- Keyboard focus remains visible and controls remain operable without a pointer.
- Contrast meets WCAG 2.1 AA for normal text and controls.
- Touch targets are at least 44px where practical, including mobile navigation.
- Existing Fluent-named utility classes remain compatible until call sites are migrated.
- Build and typecheck pass before merge; verify the deployed commit and public health after release.

## Implementation note
Phase 1 introduces additive semantic tokens and `.surface-card` / `.material-glass` primitives. Existing classes remain intact for safe incremental migration. Glass materials are reserved for navigation or transient chrome, never Quranic content.
