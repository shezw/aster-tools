<script setup lang="ts">
import { ref } from 'vue';

const count = ref(1);
function double(n: number) {
  return n * 2;
}
function increment() {
  count.value = double(count.value) > 64 ? 1 : count.value + 1;
}
</script>

<template>
  <div class="card">
    <h1>Vite + Aster SLOT + Optimizer</h1>
    <p class="metric">Count: {{ count }}</p>
    <button class="action" @click="increment">Increment</button>
  </div>
</template>

<style scoped>
.card {
  padding: 24px;
  background: #141820;
  color: #f2f4f8;
  border-radius: 12px;
}
.metric {
  font-size: 24px;
  color: #7cc9ff;
}
.action {
  padding: 8px 16px;
  background: #2f7bd6;
  color: #ffffff;
  border: none;
  border-radius: 8px;
}
.unused-legacy-banner {
  color: red;
  padding: 99px;
}
</style>
