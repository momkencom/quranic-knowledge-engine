import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("Midad design tokens expose semantic light and dark surface layers", async () => {
  const css = await read("../apps/web/src/app/globals.css");
  assert.match(css, /--surface-secondary:\s*#[0-9a-f]{6}/i);
  assert.match(css, /--surface-tertiary:\s*#[0-9a-f]{6}/i);
  assert.match(css, /--surface-elevated:\s*#[0-9a-f]{6}/i);
  assert.match(css, /--radius-control:\s*0\.75rem/);
  assert.match(css, /--radius-card:\s*1rem/);
  assert.match(css, /--radius-overlay:\s*1\.25rem/);
  assert.match(css, /\.dark\s*\{[\s\S]*--surface-secondary:/);
  assert.match(css, /@theme inline\s*\{[\s\S]*--color-surface-secondary:/);
});

test("shared cards and controls consume semantic design tokens", async () => {
  const card = await read("../apps/web/src/components/ui/card.tsx");
  const button = await read("../apps/web/src/components/ui/button.tsx");
  assert.match(card, /rounded-\[var\(--radius-card\)\]/);
  assert.match(card, /shadow-\[var\(--shadow-2\)\]/);
  assert.match(button, /rounded-\[var\(--radius-control\)\]/);
  assert.match(button, /default: "h-11[^\"]*sm:h-9/);
});

test("translucent material is restricted to persistent app navigation chrome", async () => {
  const shell = await read("../apps/web/src/components/layout/cloud-shell.tsx");
  const tabs = await read("../apps/web/src/components/layout/mobile-tab-bar.tsx");
  assert.match(shell, /material-glass sticky top-0/);
  assert.match(tabs, /material-glass pb-safe fixed/);
});
