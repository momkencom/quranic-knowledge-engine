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

test("search and topics keep primary mobile actions at accessible touch sizes", async () => {
  const search = await read("../apps/web/src/components/search/search-panel.tsx");
  const topics = await read("../apps/web/src/components/knowledge/topics-explorer.tsx");
  assert.match(search, /size-11[^\"]*items-center/);
  assert.match(search, /className=\{query \? 'pe-12' : undefined\}/);
  assert.match(search, /h-11 flex-1 sm:h-10/);
  assert.match(search, /h-11 w-full md:h-9/);
  assert.match(topics, /h-11 whitespace-nowrap shrink-0 sm:h-9/);
  assert.match(topics, /hover:bg-surface-secondary\/70 focus-visible:bg-surface-secondary/);
  assert.match(topics, /rounded-\[var\(--radius-card\)\]/);
});

test("search and topic Quran quotations retain their dedicated Arabic text styles", async () => {
  const search = await read("../apps/web/src/components/search/search-panel.tsx");
  const topics = await read("../apps/web/src/components/knowledge/topics-explorer.tsx");
  const reader = await read("../apps/web/src/components/quran/quran-reader.tsx");
  assert.match(search, /quran-text text-xl leading-\[2\.2\] text-foreground/);
  assert.match(topics, /quran-text text-lg leading-\[2\.15\] text-foreground/);
  assert.match(reader, /quran-text/);
  assert.doesNotMatch(reader, /material-glass/);
});

test("Quran reader uses semantic control surfaces without glass over sacred text", async () => {
  const reader = await read("../apps/web/src/components/quran/quran-reader.tsx");
  assert.match(reader, /rounded-\[var\(--radius-control\)\][^\n]*bg-surface-secondary/);
  assert.match(reader, /bg-surface-secondary p-4 shadow-none/);
  assert.match(reader, /quran-text text-xl leading-\[2\.1\] text-foreground/);
  assert.match(reader, /quran-text leading-\[2\.3\] text-foreground/);
  assert.doesNotMatch(reader, /material-glass/);
});

test("dashboard keeps a balanced mobile KPI grid and shared card composition", async () => {
  const dashboard = await read("../apps/web/src/components/dashboard/dashboard-overview.tsx");
  assert.match(dashboard, /container-shell space-y-5 py-5 sm:space-y-6 sm:py-7 md:py-9/);
  assert.match(dashboard, /grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4/);
  assert.match(dashboard, /<Card className=\"flex flex-col justify-between gap-2 p-4\">/);
});
