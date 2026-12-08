// Aster @asteros/plugin-vue/runtime — Fine-grained Vue Reactivity -> Kernel SLOT ABI v1
import { effect, stop, unref, h, render, onUnmounted } from 'vue';
import { createSlotRuntime } from '@asteros/compiler-core/runtime';

let sharedRuntime = null;
export function getSharedSlotRuntime() {
  if (!sharedRuntime) sharedRuntime = createSlotRuntime();
  return sharedRuntime;
}

// Microtask-batched effect scheduler: runs all dirty fine-grained effects once, then 1 C commit()
const dirtyQueue = new Set();
let flushing = false;

function flushQueue() {
  flushing = false;
  const rt = getSharedSlotRuntime();
  // Drain including effects triggered during flush
  let guard = 0;
  while (dirtyQueue.size > 0 && guard++ < 16) {
    const batch = Array.from(dirtyQueue);
    dirtyQueue.clear();
    for (let i = 0; i < batch.length; i++) {
      const runner = batch[i];
      if (runner.__asterActive) runner();
    }
  }
  rt.flush();
}

function scheduleRunner(runner) {
  dirtyQueue.add(runner);
  if (!flushing) {
    flushing = true;
    queueMicrotask(flushQueue);
  }
}

export function createScope() {
  const runners = [];
  const cleanups = [];
  return {
    watchEffect(fn) {
      let runner;
      runner = effect(fn, {
        scheduler() {
          if (runner.__asterActive) scheduleRunner(runner);
        },
      });
      runner.__asterActive = true;
      runners.push(runner);
      return runner;
    },
    onCleanup(fn) {
      cleanups.push(fn);
    },
    dispose() {
      for (let i = 0; i < runners.length; i++) {
        runners[i].__asterActive = false;
        dirtyQueue.delete(runners[i]);
        stop(runners[i]);
      }
      runners.length = 0;
      for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]();
      cleanups.length = 0;
    },
  };
}

function shallowPropsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) {
    const k = ka[i];
    const va = a[k], vb = b[k];
    // Event handler closures (onClick, onBrew, etc.) re-allocate per call; skip identity diff on handlers
    if (typeof va === 'function' && typeof vb === 'function' && k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110) {
      continue;
    }
    if (!Object.is(va, vb)) return false;
  }
  return true;
}

const escapeCache = new Map();

/**
 * Mount/update a legacy Vue component (e.g. h() render function component) into an Escape Hatch slot.
 * Deduplicates renders by shallow-comparing non-event props, and safely handles calls inside v-for rows.
 */
export function mountEscapeComponent(rt, scope, slotId, Comp, getProps, reactive = true) {
  if (!reactive) {
    let entry = escapeCache.get(slotId);
    const nextProps = getProps ? getProps() : null;
    if (entry && entry.Comp === Comp && shallowPropsEqual(entry.props, nextProps)) {
      return;
    }
    const container = entry ? entry.container : rt.getNode(slotId);
    if (!container) return;
    if (!entry) {
      entry = { container, Comp, props: nextProps };
      escapeCache.set(slotId, entry);
      scope.onCleanup(() => {
        escapeCache.delete(slotId);
        render(null, container);
      });
    } else {
      entry.Comp = Comp;
      entry.props = nextProps;
    }
    render(h(Comp, nextProps), container);
    return;
  }
  const container = rt.getNode(slotId);
  if (!container) return;
  let mounted = false;
  let prevProps = null;
  scope.watchEffect(() => {
    const props = getProps ? getProps() : null;
    if (mounted && shallowPropsEqual(prevProps, props)) return;
    mounted = true;
    prevProps = props;
    render(h(Comp, props), container);
  });
  scope.onCleanup(() => {
    render(null, container);
  });
}

/**
 * Wrap a compiled SFC so its <script setup> runs natively under Vue while its template
 * renders 100% through Aster Kernel SLOT ABI v1 (zero VDOM, zero wrappers).
 */
export function wrapSlotSfc(sfc, mountSlotFn) {
  const origSetup = sfc.setup;
  sfc.setup = function (props, ctx) {
    const returned = origSetup ? origSetup(props, ctx) : {};
    let dispose = null;
    onUnmounted(() => {
      if (dispose) {
        dispose();
        dispose = null;
      }
    });
    return () =>
      h('span', {
        style: 'display:none',
        ref(el) {
          if (el && !dispose) {
            const host = el.parentNode || el;
            dispose = mountSlotFn(host, returned, props, ctx);
          }
        },
      });
  };
  return sfc;
}

export { unref };
