#!/usr/bin/env node
// Aster create-aster-app — npm, pnpm & bun project scaffold for Vue 3, React & Vanilla JS/CSS apps
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { readFileSync, realpathSync } from 'node:fs';
import { resolve, join, basename, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
const DEFAULT_PKG_VER = `^${JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8')).version}`;

export function detectPm(flagPm) {
  if (flagPm === 'bun' || flagPm === 'pnpm' || flagPm === 'npm') return flagPm;
  const ua = process.env.npm_config_user_agent || '';
  if (ua.includes('pnpm/')) return 'pnpm';
  if (ua.includes('bun/') || typeof globalThis.Bun !== 'undefined') return 'bun';
  return 'npm';
}

function parseArgs(argv) {
  const opts = { dir: '', template: 'vue', pm: '', localPackages: '', force: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') opts.help = true;
    else if (a === '-f' || a === '--force') opts.force = true;
    else if (a === '-t' || a === '--template') opts.template = argv[++i] || 'vue';
    else if (a.startsWith('--template=')) opts.template = a.slice('--template='.length);
    else if (a === '--pm') opts.pm = argv[++i] || '';
    else if (a.startsWith('--pm=')) opts.pm = a.slice('--pm='.length);
    else if (a === '--local-packages') opts.localPackages = argv[++i] || '';
    else if (a.startsWith('--local-packages=')) opts.localPackages = a.slice('--local-packages='.length);
    else if (!a.startsWith('-') && !opts.dir) opts.dir = a;
  }
  return opts;
}

function usage() {
  console.log(`Usage:
  npm create aster-app <project-dir> -- --template <vue|react|vanilla|slot>
  pnpm create aster-app <project-dir> --template <vue|react|vanilla|slot>
  bun create aster-app <project-dir> --template <vue|react|vanilla|slot>
  npx create-aster-app <project-dir> [--template vue|react|vanilla|slot] [--pm npm|pnpm|bun]

Options:
  -t, --template <vue|react|vanilla|slot>  Project template (default: vue)
  --pm <npm|pnpm|bun>                      Package manager hints (auto-detected)
  --local-packages <dir>                   Link @asteros/* packages from a local packages/ dir (file:...)
  -f, --force                              Allow scaffolding into an existing directory
  -h, --help                               Show this help`);
}

function makePkgRef(localPkgsDir, targetDir, pkgFolder, defaultVer = DEFAULT_PKG_VER) {
  if (!localPkgsDir) return defaultVer;
  const abs = resolve(localPkgsDir, pkgFolder);
  let rel = relative(targetDir, abs);
  if (!rel.startsWith('.')) rel = './' + rel;
  return `file:${rel}`;
}

function generateIndexHtml(title) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${title}</title>
  <!-- app-css -->
</head>
<body>
  <div id="app"></div>
  <script src="app.js"></script>
</body>
</html>
`;
}

function generateStylesCss() {
  return `* { box-sizing: border-box; }
html, body, #app {
  margin: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #0d0f12;
  color: #f2f4f8;
  font-family: "Noto Sans", system-ui, sans-serif;
  user-select: none;
}
.shell {
  width: 1280px;
  height: 720px;
  display: flex;
  flex-direction: column;
  padding: 28px 36px;
  gap: 20px;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  padding-bottom: 16px;
}
.brand { display: flex; align-items: center; gap: 12px; }
.brand h1 { margin: 0; font-size: 22px; font-weight: 600; letter-spacing: 0.4px; }
.badge {
  font-size: 11px;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(86, 182, 247, 0.16);
  color: #7cc9ff;
}
.tabs { display: flex; gap: 8px; }
.tab {
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #171b22;
  color: #b4becd;
  padding: 8px 18px;
  border-radius: 999px;
  font-size: 13px;
  cursor: pointer;
}
.tab.active {
  background: #253447;
  color: #ffffff;
  border-color: #56b6f7;
}
.body {
  flex: 1;
  display: flex;
  gap: 24px;
  min-height: 0;
}
.panel {
  flex: 1;
  background: #141820;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 16px;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.panel h2 {
  margin: 0;
  font-size: 14px;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #8b96a8;
}
.list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: auto;
}
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-radius: 12px;
  background: #1b202b;
  border: 1px solid transparent;
  cursor: pointer;
}
.row.selected {
  background: #223044;
  border-color: #56b6f7;
}
.row-title { font-size: 15px; font-weight: 500; }
.row-sub { font-size: 12px; color: #8c96a7; }
.pill {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #d6deeb;
}
.controls { display: flex; gap: 10px; }
.btn {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #1f2633;
  color: #f2f4f8;
  padding: 9px 16px;
  border-radius: 10px;
  font-size: 13px;
  cursor: pointer;
}
.btn.primary {
  background: #2f7bd6;
  border-color: #56b6f7;
}
.card-big {
  font-size: 32px;
  font-weight: 600;
  color: #7cc9ff;
}
.card-meta { font-size: 13px; color: #96a2b5; }
`;
}

function generateVueApp() {
  return `<script setup lang="ts">
import { ref, computed } from 'vue';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const tab = ref<'devices' | 'telemetry'>('devices');
const selectedId = ref(1);
const tick = ref(0);
const items = ref<DeviceItem[]>([
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
]);

const selected = computed(() => items.value.find((x) => x.id === selectedId.value) ?? items.value[0]);

function selectItem(id: number) {
  selectedId.value = id;
}

function toggleActive() {
  items.value = items.value.map((x) => (x.id === selectedId.value ? { ...x, active: !x.active } : x));
}

function reverseOrder() {
  items.value = [...items.value].reverse();
}

function bumpTemp() {
  tick.value++;
  items.value = items.value.map((x) => (x.id === selectedId.value ? { ...x, temp: x.temp + 1 } : x));
}
</script>

<template>
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <h1>Aster Embedded Panel</h1>
        <span class="badge">Vue 3 · SLOT ABI v1</span>
      </div>
      <div class="tabs">
        <button class="tab" :class="{ active: tab === 'devices' }" @click="tab = 'devices'">Devices</button>
        <button class="tab" :class="{ active: tab === 'telemetry' }" @click="tab = 'telemetry'">Telemetry</button>
      </div>
    </header>

    <main class="body">
      <section class="panel" v-if="tab === 'devices'">
        <h2>Connected Nodes ({{ items.length }})</h2>
        <div class="list">
          <div
            v-for="item in items"
            :key="item.id"
            class="row"
            :class="{ selected: item.id === selectedId }"
            @click="selectItem(item.id)"
          >
            <div>
              <div class="row-title">{{ item.name }}</div>
              <div class="row-sub">{{ item.zone }}</div>
            </div>
            <span class="pill">{{ item.active ? 'ON' : 'OFF' }} · {{ item.temp }}°C</span>
          </div>
        </div>
        <div class="controls">
          <button class="btn primary" @click="toggleActive">Toggle Power</button>
          <button class="btn" @click="bumpTemp">+1°C</button>
          <button class="btn" @click="reverseOrder">Reverse List (C LIS)</button>
        </div>
      </section>

      <section class="panel" v-else>
        <h2>Live Telemetry</h2>
        <div class="card-big">{{ selected.temp }}°C</div>
        <div class="card-meta">Active target: {{ selected.name }} ({{ selected.zone }})</div>
        <div class="card-meta">Updates committed via typed batch buffer: {{ tick }}</div>
      </section>

      <aside class="panel">
        <h2>Selected Detail</h2>
        <div class="card-big">{{ selected.name }}</div>
        <div class="card-meta">Zone: {{ selected.zone }} · Power: {{ selected.active ? 'Online' : 'Standby' }}</div>
        <div class="card-meta">Compiled via @asteros/plugin-vue -> .astb Blueprint + Fine-Grained SLOT Effects (0 DOM Wrappers)</div>
      </aside>
    </main>
  </div>
</template>
`;
}

function generateVueMain() {
  return `import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';

createApp(App).mount('#app');
`;
}

function generateReactApp() {
  return `import React, { useMemo, useState } from 'react';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const INITIAL_ITEMS: DeviceItem[] = [
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
];

export function App() {
  const [tab, setTab] = useState<'devices' | 'telemetry'>('devices');
  const [selectedId, setSelectedId] = useState(1);
  const [tick, setTick] = useState(0);
  const [items, setItems] = useState<DeviceItem[]>(INITIAL_ITEMS);

  const selected = useMemo(
    () => items.find((x) => x.id === selectedId) ?? items[0],
    [items, selectedId]
  );

  function toggleActive() {
    setItems((prev) => prev.map((x) => (x.id === selectedId ? { ...x, active: !x.active } : x)));
  }

  function reverseOrder() {
    setItems((prev) => [...prev].reverse());
  }

  function bumpTemp() {
    setTick((t) => t + 1);
    setItems((prev) => prev.map((x) => (x.id === selectedId ? { ...x, temp: x.temp + 1 } : x)));
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <h1>Aster Embedded Panel</h1>
          <span className="badge">React · SLOT ABI v1</span>
        </div>
        <div className="tabs">
          <button
            className={tab === 'devices' ? 'tab active' : 'tab'}
            onClick={() => setTab('devices')}
          >
            Devices
          </button>
          <button
            className={tab === 'telemetry' ? 'tab active' : 'tab'}
            onClick={() => setTab('telemetry')}
          >
            Telemetry
          </button>
        </div>
      </header>

      <main className="body">
        {tab === 'devices' ? (
          <section className="panel">
            <h2>Connected Nodes ({items.length})</h2>
            <div className="list">
              {items.map((item) => (
                <div
                  key={item.id}
                  className={item.id === selectedId ? 'row selected' : 'row'}
                  onClick={() => setSelectedId(item.id)}
                >
                  <div>
                    <div className="row-title">{item.name}</div>
                    <div className="row-sub">{item.zone}</div>
                  </div>
                  <span className="pill">
                    {item.active ? 'ON' : 'OFF'} · {item.temp}°C
                  </span>
                </div>
              ))}
            </div>
            <div className="controls">
              <button className="btn primary" onClick={toggleActive}>
                Toggle Power
              </button>
              <button className="btn" onClick={bumpTemp}>
                +1°C
              </button>
              <button className="btn" onClick={reverseOrder}>
                Reverse List (C LIS)
              </button>
            </div>
          </section>
        ) : (
          <section className="panel">
            <h2>Live Telemetry</h2>
            <div className="card-big">{selected.temp}°C</div>
            <div className="card-meta">
              Active target: {selected.name} ({selected.zone})
            </div>
            <div className="card-meta">Updates committed via typed batch buffer: {tick}</div>
          </section>
        )}

        <aside className="panel">
          <h2>Selected Detail</h2>
          <div className="card-big">{selected.name}</div>
          <div className="card-meta">
            Zone: {selected.zone} · Power: {selected.active ? 'Online' : 'Standby'}
          </div>
          <div className="card-meta">
            Compiled via @asteros/plugin-react -&gt; .astb SlotBlocks + Zero-VDOM Hooks (0 DOM Wrappers)
          </div>
        </aside>
      </main>
    </div>
  );
}
`;
}

function generateReactMain() {
  return `import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('app')!).render(<App />);
`;
}

function generateVanillaMain() {
  return `import './styles.css';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const items: DeviceItem[] = [
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
];

let selectedId = 1;
let tick = 0;

function formatTemp(t: number): string {
  return t + '°C';
}

function formatState(on: boolean): string {
  return on ? 'ON' : 'OFF';
}

function getSelected(): DeviceItem {
  return items.find((x) => x.id === selectedId) ?? items[0];
}

function render(): void {
  const root = document.getElementById('app');
  if (!root) return;
  const sel = getSelected();

  const rowsHtml = items
    .map((item) => {
      const cls = item.id === selectedId ? 'row selected' : 'row';
      return (
        '<div class="' + cls + '" data-id="' + item.id + '">' +
        '<div><div class="row-title">' + item.name + '</div>' +
        '<div class="row-sub">' + item.zone + '</div></div>' +
        '<span class="pill">' + formatState(item.active) + ' · ' + formatTemp(item.temp) + '</span>' +
        '</div>'
      );
    })
    .join('');

  root.innerHTML =
    '<div class="shell">' +
      '<header class="topbar">' +
        '<div class="brand"><h1>Aster Embedded Panel</h1><span class="badge">Vanilla JS · -O2 Optimized</span></div>' +
      '</header>' +
      '<main class="body">' +
        '<section class="panel">' +
          '<h2>Connected Nodes (' + items.length + ')</h2>' +
          '<div class="list">' + rowsHtml + '</div>' +
          '<div class="controls">' +
            '<button class="btn primary" id="btn-power">Toggle Power</button>' +
            '<button class="btn" id="btn-temp">+1°C</button>' +
          '</div>' +
        '</section>' +
        '<aside class="panel">' +
          '<h2>Selected Detail</h2>' +
          '<div class="card-big">' + sel.name + '</div>' +
          '<div class="card-meta">Zone: ' + sel.zone + ' · Temp: ' + formatTemp(sel.temp) + ' · Updates: ' + tick + '</div>' +
          '<div class="card-meta">Built with @asteros/optimizer (JS -O2 function inlining + CSS minification &amp; MCU diagnostics)</div>' +
        '</aside>' +
      '</main>' +
    '</div>';

  root.querySelectorAll<HTMLElement>('.row').forEach((el) => {
    el.addEventListener('click', () => {
      selectedId = Number(el.dataset.id || 1);
      render();
    });
  });
  root.querySelector('#btn-power')?.addEventListener('click', () => {
    const target = getSelected();
    target.active = !target.active;
    render();
  });
  root.querySelector('#btn-temp')?.addEventListener('click', () => {
    const target = getSelected();
    target.temp += 1;
    tick += 1;
    render();
  });
}

render();
`;
}

function generateSlotAbiMain() {
  return `import './styles.css';
import { ActionMask, StyleProp } from '@asteros/kernel-abi';
import { BlueprintBuilder } from '@asteros/compiler-core';
import { createSlotRuntime } from '@asteros/compiler-core/runtime';

interface DeviceItem {
  id: number;
  name: string;
  zone: string;
  temp: number;
  active: boolean;
}

const ACTION_SELECT_ROW = 1;
const ACTION_TOGGLE_POWER = 2;
const ACTION_BUMP_TEMP = 3;
const ACTION_REVERSE_LIST = 4;

/* 1. Define static DOM blueprints encoded directly to Aster .astb v1 binary format. */
function buildShellBlueprint() {
  const bp = new BlueprintBuilder('shell');
  const shell = bp.addElement('div', null, { cls: 'shell' });

  const topbar = bp.addElement('header', shell, { cls: 'topbar' });
  const brand = bp.addElement('div', topbar, { cls: 'brand' });
  const h1 = bp.addElement('h1', brand);
  bp.addText('Aster Embedded Panel', h1);
  const badge = bp.addElement('span', brand, { cls: 'badge' });
  bp.addText('Kernel SLOT ABI v1 · Native', badge);

  const body = bp.addElement('main', shell, { cls: 'body' });
  const left = bp.addElement('section', body, { cls: 'panel' });
  const h2 = bp.addElement('h2', left);
  const headingText = bp.addText('', h2);
  const listEl = bp.addElement('div', left, { cls: 'list' });

  const controls = bp.addElement('div', left, { cls: 'controls' });
  const btnPower = bp.addElement('button', controls, { cls: 'btn primary' });
  bp.addText('Toggle Power', btnPower);
  const btnTemp = bp.addElement('button', controls, { cls: 'btn' });
  bp.addText('+1°C', btnTemp);
  const btnRev = bp.addElement('button', controls, { cls: 'btn' });
  bp.addText('Reverse List (C LIS)', btnRev);

  const aside = bp.addElement('aside', body, { cls: 'panel' });
  const asideH2 = bp.addElement('h2', aside);
  bp.addText('Selected Detail', asideH2);
  const detailName = bp.addElement('div', aside, { cls: 'card-big' });
  const detailNameText = bp.addText('', detailName);
  const detailMeta = bp.addElement('div', aside, { cls: 'card-meta' });
  const detailMetaText = bp.addText('', detailMeta);
  const footerMeta = bp.addElement('div', aside, { cls: 'card-meta' });
  bp.addText('Direct @asteros/kernel-abi + @asteros/compiler-core (0 framework, 0 DOM wrappers)', footerMeta);

  return {
    bytes: bp.encode(),
    slots: {
      headingText: bp.exportSlot(headingText),
      list: bp.exportSlot(listEl),
      btnPower: bp.setAction(btnPower, ActionMask.CLICK, ACTION_TOGGLE_POWER),
      btnTemp: bp.setAction(btnTemp, ActionMask.CLICK, ACTION_BUMP_TEMP),
      btnRev: bp.setAction(btnRev, ActionMask.CLICK, ACTION_REVERSE_LIST),
      detailName: bp.exportSlot(detailNameText),
      detailMeta: bp.exportSlot(detailMetaText),
      detailBox: bp.exportSlot(detailName),
    },
  };
}

function buildRowBlueprint() {
  const bp = new BlueprintBuilder('row');
  const row = bp.addElement('div', null, { cls: 'row' });
  const info = bp.addElement('div', row);
  const titleEl = bp.addElement('div', info, { cls: 'row-title' });
  const titleText = bp.addText('', titleEl);
  const subEl = bp.addElement('div', info, { cls: 'row-sub' });
  const subText = bp.addText('', subEl);
  const pillEl = bp.addElement('span', row, { cls: 'pill' });
  const pillText = bp.addText('', pillEl);

  return {
    bytes: bp.encode(),
    slotCount: 4,
    slots: {
      row: bp.setAction(row, ActionMask.CLICK, ACTION_SELECT_ROW),
      title: bp.exportSlot(titleText),
      sub: bp.exportSlot(subText),
      pill: bp.exportSlot(pillText),
    },
  };
}

/* 2. Mount directly onto Aster C-side globalThis.aster.slot with typed batch commits. */
const rt = createSlotRuntime();
const shellSpec = buildShellBlueprint();
const rowSpec = buildRowBlueprint();

const shellBpId = rt.defineBlueprint(shellSpec.bytes);
const rowBpId = rt.defineBlueprint(rowSpec.bytes);
const rootSlot = rt.mountRoot(document.getElementById('app')!);
const shellBase = rt.instantiate(shellBpId, rootSlot);

let items: DeviceItem[] = [
  { id: 1, name: 'Studio Monitor', zone: 'Desk', temp: 36, active: true },
  { id: 2, name: 'Air Purifier', zone: 'Living Room', temp: 24, active: true },
  { id: 3, name: 'Brew Kettle', zone: 'Kitchen', temp: 92, active: false },
  { id: 4, name: 'Thermal Lamp', zone: 'Bedroom', temp: 41, active: true },
];
let selectedId = 1;
let tick = 0;

function render(): void {
  const sel = items.find((x) => x.id === selectedId) ?? items[0];
  rt.setText(shellBase + shellSpec.slots.headingText, 'Connected Nodes (' + items.length + ')');
  rt.setText(shellBase + shellSpec.slots.detailName, sel.name);
  rt.setText(
    shellBase + shellSpec.slots.detailMeta,
    'Zone: ' + sel.zone + ' · Power: ' + (sel.active ? 'Online' : 'Standby') + ' · ' + sel.temp + '°C · Commits: ' + tick
  );
  rt.setStyleF32(shellBase + shellSpec.slots.detailBox, StyleProp.OPACITY, sel.active ? 1.0 : 0.55);

  /* Keyed list reconciled natively in C via O(N log N) LIS + detached instance pool. */
  rt.syncList(
    shellBase + shellSpec.slots.list,
    rowBpId,
    rowSpec.slotCount,
    items,
    (item) => item.id,
    (item, _idx, rowBase, isNew, itemKey) => {
      if (isNew) {
        rt.S.setAction(rowBase + rowSpec.slots.row, ActionMask.CLICK, ACTION_SELECT_ROW, itemKey);
        rt.bindItemAction(ACTION_SELECT_ROW, itemKey, () => {
          selectedId = item.id;
          render();
        });
      }
      rt.toggleClass(rowBase + rowSpec.slots.row, 'selected', item.id === selectedId);
      rt.setText(rowBase + rowSpec.slots.title, item.name);
      rt.setText(rowBase + rowSpec.slots.sub, item.zone);
      rt.setText(rowBase + rowSpec.slots.pill, (item.active ? 'ON' : 'OFF') + ' · ' + item.temp + '°C');
    }
  );

  /* Flush all dirty text/class/style ops across the JS->C boundary in one call. */
  rt.flush();
}

rt.bindAction(ACTION_TOGGLE_POWER, () => {
  items = items.map((x) => (x.id === selectedId ? { ...x, active: !x.active } : x));
  tick++;
  render();
});
rt.bindAction(ACTION_BUMP_TEMP, () => {
  items = items.map((x) => (x.id === selectedId ? { ...x, temp: x.temp + 1 } : x));
  tick++;
  render();
});
rt.bindAction(ACTION_REVERSE_LIST, () => {
  items = [...items].reverse();
  tick++;
  render();
});

render();
`;
}

function generateConfig(template) {
  const entry = template === 'react' ? 'src/main.tsx' : 'src/main.ts';
  return `// Aster Web Optimization & Build Configuration
export default {
  framework: ${JSON.stringify(template)},
  entry: ${JSON.stringify(entry)},
  html: 'index.html',
  outDir: 'dist',
  minify: true,
  optimize: true,
  pruneCss: ${template === 'vanilla' ? 'true' : 'false'},
};
`;
}

function generateReadme(name, template, pm) {
  const run = pm === 'bun' ? 'bun run' : pm === 'pnpm' ? 'pnpm' : 'npm run';
  const install = pm === 'bun' ? 'bun install' : pm === 'pnpm' ? 'pnpm install' : 'npm install';
  const pkgHint = template === 'vue'
    ? '@asteros/plugin-vue + @asteros/optimizer'
    : template === 'react'
      ? '@asteros/plugin-react + @asteros/optimizer'
      : template === 'slot'
        ? '@asteros/kernel-abi + @asteros/compiler-core + @asteros/optimizer'
        : '@asteros/optimizer';

  const howItWorks = template === 'vanilla'
    ? '- Bundles pure TypeScript/JS + CSS with zero framework runtime overhead.\n- Runs `@asteros/optimizer` JS `-O2` closed-world small-function inlining, `hasOwnProperty` -> `Object.hasOwn`, constant folding, CSS dead-rule pruning, and embedded MCU CSS diagnostics.'
    : template === 'slot'
      ? '- Uses Aster-native Kernel SLOT ABI v1 directly via `@asteros/kernel-abi` and `@asteros/compiler-core` (`BlueprintBuilder`, `createSlotRuntime`, `syncList`, `bindAction`, `flush`).\n- Zero framework runtime and zero JS DOM wrappers; all DOM updates batch across JS->C in a single typed `Uint32Array` commit.'
      : '- Write standard ' + (template === 'vue' ? 'Vue 3 SFC' : 'React TSX') + ' code with zero Aster-specific APIs.\n- At build time, `' + (template === 'vue' ? '@asteros/plugin-vue' : '@asteros/plugin-react') + '` automatically compiles templates/JSX into Aster `.astb` blueprints and runs `@asteros/optimizer` over the final bundle.';

  return `# ${name}

Built with **Aster Web Tools** (\`${pkgHint}\`).

## Quick Start (${pm})

\`\`\`bash
# Install dependencies
${install}

# Inspect build coverage & embedded CSS diagnostics
${run} inspect

# Build optimized offline Aster bundle (dist/index.html + dist/app.js)
${run} build
\`\`\`

## How It Works
${howItWorks}
`;
}

export async function scaffoldProject(opts) {
  if (!['vue', 'react', 'vanilla', 'slot'].includes(opts.template)) {
    throw new Error(`Unsupported template "${opts.template}". Use "vue", "react", "vanilla", or "slot".`);
  }
  const targetDir = resolve(process.cwd(), opts.dir);
  const projectName = basename(targetDir);
  const pm = detectPm(opts.pm);

  if (!opts.force) {
    try {
      await stat(targetDir);
      throw new Error(`Directory already exists: ${targetDir} (pass --force to overwrite)`);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
  }

  await mkdir(join(targetDir, 'src'), { recursive: true });

  const localDir = opts.localPackages ? resolve(process.cwd(), opts.localPackages) : '';
  const deps = opts.template === 'vue'
    ? {
        vue: '^3.5.0',
        '@asteros/kernel-abi': makePkgRef(localDir, targetDir, 'kernel-abi'),
        '@asteros/compiler-core': makePkgRef(localDir, targetDir, 'compiler-core'),
        '@asteros/plugin-vue': makePkgRef(localDir, targetDir, 'plugin-vue'),
      }
    : opts.template === 'react'
      ? {
          '@asteros/kernel-abi': makePkgRef(localDir, targetDir, 'kernel-abi'),
          '@asteros/compiler-core': makePkgRef(localDir, targetDir, 'compiler-core'),
          '@asteros/plugin-react': makePkgRef(localDir, targetDir, 'plugin-react'),
        }
      : opts.template === 'slot'
        ? {
            '@asteros/kernel-abi': makePkgRef(localDir, targetDir, 'kernel-abi'),
            '@asteros/compiler-core': makePkgRef(localDir, targetDir, 'compiler-core'),
          }
        : {};

  const pkgJson = {
    name: projectName,
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: {
      build: 'aster build',
      inspect: 'aster inspect',
      'build:dev': 'aster build --no-minify --no-optimize',
    },
    ...(Object.keys(deps).length > 0 ? { dependencies: deps } : {}),
    devDependencies: {
      esbuild: '^0.25.0',
      typescript: '^5.9.0',
      '@asteros/optimizer': makePkgRef(localDir, targetDir, 'optimizer'),
      'create-aster-app': makePkgRef(localDir, targetDir, 'create-aster-app'),
      ...(opts.template === 'vue' ? { '@vue/compiler-sfc': '^3.5.0', '@vue/compiler-dom': '^3.5.0' } : {}),
    },
  };

  await writeFile(join(targetDir, 'package.json'), JSON.stringify(pkgJson, null, 2) + '\n');
  await writeFile(join(targetDir, 'aster.config.mjs'), generateConfig(opts.template));
  await writeFile(join(targetDir, 'index.html'), generateIndexHtml(`${projectName} · Aster`));
  await writeFile(join(targetDir, 'src', 'styles.css'), generateStylesCss());
  await writeFile(join(targetDir, 'README.md'), generateReadme(projectName, opts.template, pm));

  if (opts.template === 'vue') {
    await writeFile(join(targetDir, 'src', 'App.vue'), generateVueApp());
    await writeFile(join(targetDir, 'src', 'main.ts'), generateVueMain());
  } else if (opts.template === 'react') {
    await writeFile(join(targetDir, 'src', 'App.tsx'), generateReactApp());
    await writeFile(join(targetDir, 'src', 'main.tsx'), generateReactMain());
  } else if (opts.template === 'slot') {
    await writeFile(join(targetDir, 'src', 'main.ts'), generateSlotAbiMain());
  } else {
    await writeFile(join(targetDir, 'src', 'main.ts'), generateVanillaMain());
  }

  return { targetDir, projectName, template: opts.template, pm };
}

const isMain = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.dir) {
    usage();
    process.exit(opts.help ? 0 : 1);
  }
  const res = await scaffoldProject(opts);
  const run = res.pm === 'bun' ? 'bun run' : res.pm === 'pnpm' ? 'pnpm' : 'npm run';
  const install = res.pm === 'bun' ? 'bun install' : res.pm === 'pnpm' ? 'pnpm install' : 'npm install';
  console.log(`\nCreated Aster (${res.template}) app in ${res.targetDir}\n`);
  console.log('Next steps:');
  console.log(`  cd ${opts.dir}`);
  console.log(`  ${install}`);
  console.log(`  ${run} inspect`);
  console.log(`  ${run} build\n`);
}
