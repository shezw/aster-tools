import './styles.css';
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
