<script setup lang="ts">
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
