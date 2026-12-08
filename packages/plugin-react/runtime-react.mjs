// Aster @asteros/plugin-react/runtime — Zero-VDOM React Hooks + SlotBlock Runtime over Kernel SLOT ABI v1
import { NodeKind, BranchMode, encodeAstb } from '@asteros/kernel-abi';
import { createSlotRuntime } from '@asteros/compiler-core/runtime';

let sharedRt = null;
export function getSharedSlotRuntime() {
  if (!sharedRt) sharedRt = createSlotRuntime();
  return sharedRt;
}

// ── Unitless CSS properties (React auto-px convention) ───────────────────────
const UNITLESS_CSS = new Set([
  'animationIterationCount', 'aspectRatio', 'borderImageOutset', 'borderImageSlice',
  'borderImageWidth', 'boxFlex', 'boxFlexGroup', 'boxOrdinalGroup', 'columnCount',
  'columns', 'flex', 'flexGrow', 'flexPositive', 'flexShrink', 'flexNegative',
  'flexOrder', 'gridArea', 'gridRow', 'gridRowEnd', 'gridRowSpan', 'gridRowStart',
  'gridColumn', 'gridColumnEnd', 'gridColumnSpan', 'gridColumnStart', 'fontWeight',
  'lineClamp', 'lineHeight', 'opacity', 'order', 'orphans', 'scale', 'tabSize',
  'widows', 'zIndex', 'zoom', 'fillOpacity', 'floodOpacity', 'stopOpacity',
  'strokeDasharray', 'strokeDashoffset', 'strokeMiterlimit', 'strokeOpacity', 'strokeWidth',
]);

export function normalizeReactStyle(styleObj) {
  if (!styleObj || typeof styleObj !== 'object') return styleObj;
  let out = null;
  for (const k in styleObj) {
    const v = styleObj[k];
    if (typeof v === 'number' && v !== 0 && !k.startsWith('--') && !UNITLESS_CSS.has(k)) {
      if (!out) out = Object.assign({}, styleObj);
      out[k] = v + 'px';
    }
  }
  return out || styleObj;
}

// ── Built-in 1-node text blueprint (lazy) ────────────────────────────────────
let textBpId = 0;
function getTextBpId(rt) {
  if (!textBpId) {
    const bytes = encodeAstb({
      nodes: [{ kind: NodeKind.TEXT, parent: null, name: '' }],
      slots: [0],
    });
    textBpId = rt.defineBlueprint(bytes);
  }
  return textBpId;
}

const dynamicTagBps = new Map();
function getDynamicTagBp(rt, tag) {
  let id = dynamicTagBps.get(tag);
  if (!id) {
    const bytes = encodeAstb({
      nodes: [{ kind: NodeKind.HTML, parent: null, name: tag }],
      slots: [0],
    });
    id = rt.defineBlueprint(bytes);
    dynamicTagBps.set(tag, id);
  }
  return id;
}

// ── Block / Element / Component descriptors ──────────────────────────────────
export function defineBlock(bytes, slotCount, patch) {
  return { bytes, bpId: 0, slotCount, patch };
}

function ensureBp(rt, def) {
  if (!def.bpId) def.bpId = rt.defineBlueprint(def.bytes);
  return def.bpId;
}

export function __blk(def, key, values, children) {
  return { $$b: def, key: key ?? null, v: values, c: children };
}

export function __cmp(Comp, key, props) {
  if (Comp === Fragment) return __frag(key, props ? props.children : null);
  return { $$c: Comp, key: key ?? null, p: props };
}

export const Fragment = Symbol.for('aster.react.fragment');

export function __frag(key, children) {
  return { $$f: true, key: key ?? null, c: children };
}

export function createElement(type, props, ...children) {
  const p = props ? Object.assign({}, props) : {};
  const key = p.key !== undefined ? p.key : null;
  delete p.key;
  if (children.length === 1) p.children = children[0];
  else if (children.length > 1) p.children = children;
  if (type === Fragment) return __frag(key, p.children);
  if (typeof type === 'function' || (typeof type === 'object' && type && type.$$memo)) {
    return __cmp(type, key, p);
  }
  return { $$dyn: String(type), key, p };
}

export function cloneElement(el, props, ...children) {
  if (!el || typeof el !== 'object') return el;
  if (el.$$c) {
    const nextProps = Object.assign({}, el.p, props);
    if (children.length === 1) nextProps.children = children[0];
    else if (children.length > 1) nextProps.children = children;
    const key = props && props.key !== undefined ? props.key : el.key;
    delete nextProps.key;
    return __cmp(el.$$c, key, nextProps);
  }
  return el;
}

export function memo(Comp, compare) {
  return { $$memo: true, Comp, compare: compare || shallowEqualProps };
}

export function forwardRef(renderFn) {
  return function ForwardRef(props) {
    return renderFn(props, props ? props.ref : null);
  };
}

function shallowEqualProps(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  let ka = 0;
  for (const k in a) {
    if (!Object.is(a[k], b[k])) return false;
    ka++;
  }
  let kb = 0;
  for (const _ in b) kb++;
  return ka === kb;
}

// ── Hook Engine & Microtask Scheduler ────────────────────────────────────────
let currentComp = null;
const dirtyComps = new Set();
const pendingLayoutEffects = [];
const pendingEffects = [];
let flushScheduled = false;

function scheduleCompUpdate(inst) {
  if (inst.unmounted) return;
  inst.dirty = true;
  dirtyComps.add(inst);
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(flushUpdates);
  }
}

function runEffectsQueue(queue) {
  if (queue.length === 0) return;
  const list = queue.splice(0, queue.length);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e.inst.unmounted) continue;
    if (typeof e.cleanup === 'function') {
      const fn = e.cleanup;
      e.cleanup = null;
      fn();
    }
    const ret = e.create();
    if (typeof ret === 'function') e.cleanup = ret;
  }
}

function flushUpdates() {
  flushScheduled = false;
  const rt = getSharedSlotRuntime();
  let guard = 0;
  while (dirtyComps.size > 0 && guard++ < 16) {
    // Render ancestors before descendants (sort by depth)
    const batch = Array.from(dirtyComps).sort((a, b) => a.depth - b.depth);
    dirtyComps.clear();
    for (let i = 0; i < batch.length; i++) {
      const inst = batch[i];
      if (!inst.unmounted && inst.dirty) {
        updateCompInstance(rt, inst);
      }
    }
    rt.flush();
    runEffectsQueue(pendingLayoutEffects);
  }
  rt.flush();
  runEffectsQueue(pendingEffects);
  rt.flush();
}

function depsChanged(prev, next) {
  if (!prev || !next) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

export function useState(initial) {
  const inst = currentComp;
  const idx = inst.hookIdx++;
  if (idx >= inst.hooks.length) {
    const val = typeof initial === 'function' ? initial() : initial;
    const hook = {
      v: val,
      set(next) {
        const nv = typeof next === 'function' ? next(hook.v) : next;
        if (!Object.is(hook.v, nv)) {
          hook.v = nv;
          scheduleCompUpdate(inst);
        }
      },
    };
    inst.hooks.push(hook);
  }
  const h = inst.hooks[idx];
  return [h.v, h.set];
}

export function useReducer(reducer, initialArg, init) {
  const inst = currentComp;
  const idx = inst.hookIdx++;
  if (idx >= inst.hooks.length) {
    const val = init ? init(initialArg) : initialArg;
    const hook = {
      v: val,
      dispatch(action) {
        const nv = reducer(hook.v, action);
        if (!Object.is(hook.v, nv)) {
          hook.v = nv;
          scheduleCompUpdate(inst);
        }
      },
    };
    inst.hooks.push(hook);
  }
  const h = inst.hooks[idx];
  return [h.v, h.dispatch];
}

export function useRef(initial) {
  const inst = currentComp;
  const idx = inst.hookIdx++;
  if (idx >= inst.hooks.length) {
    inst.hooks.push({ current: initial });
  }
  return inst.hooks[idx];
}

export function useMemo(factory, deps) {
  const inst = currentComp;
  const idx = inst.hookIdx++;
  if (idx >= inst.hooks.length) {
    const h = { v: factory(), deps };
    inst.hooks.push(h);
    return h.v;
  }
  const h = inst.hooks[idx];
  if (depsChanged(h.deps, deps)) {
    h.v = factory();
    h.deps = deps;
  }
  return h.v;
}

export function useCallback(fn, deps) {
  return useMemo(() => fn, deps);
}

function registerEffect(create, deps, queue) {
  const inst = currentComp;
  const idx = inst.hookIdx++;
  if (idx >= inst.hooks.length) {
    const e = { inst, create, deps, cleanup: null };
    inst.hooks.push(e);
    inst.allEffects.push(e);
    queue.push(e);
    return;
  }
  const e = inst.hooks[idx];
  if (depsChanged(e.deps, deps)) {
    e.create = create;
    e.deps = deps;
    queue.push(e);
  }
}

export function useEffect(create, deps) {
  registerEffect(create, deps, pendingEffects);
}

export function useLayoutEffect(create, deps) {
  registerEffect(create, deps, pendingLayoutEffects);
}

export function createContext(defaultValue) {
  const ctx = {
    _currentValue: defaultValue,
    Provider({ value, children }) {
      ctx._currentValue = value;
      return children ?? null;
    },
  };
  return ctx;
}

export function useContext(ctx) {
  return ctx._currentValue;
}

let nextUseId = 1;
export function useId() {
  const ref = useRef(null);
  if (ref.current === null) ref.current = ':r' + (nextUseId++) + ':';
  return ref.current;
}

// ── Helper: Escape Hatch Ref & DOM Event attachment inside compiled blocks ───
export function bindRef(rt, slotId, refVal, cleanups) {
  if (!refVal) return;
  const el = rt.getNode(slotId);
  if (typeof refVal === 'function') {
    refVal(el);
    cleanups.push(() => refVal(null));
  } else if (typeof refVal === 'object') {
    refVal.current = el;
    cleanups.push(() => { refVal.current = null; });
  }
}

export function bindDomEvent(rt, slotId, evName, handler, cleanups, prevRef) {
  const el = rt.getNode(slotId);
  if (!el) return null;
  if (prevRef) {
    prevRef.fn = handler;
    return prevRef;
  }
  const holder = { fn: handler };
  const listener = (e) => {
    if (holder.fn) holder.fn(e);
  };
  el.addEventListener(evName, listener);
  cleanups.push(() => el.removeEventListener(evName, listener));
  return holder;
}

// ── Reconciler over Kernel SLOT ABI v1 ───────────────────────────────────────
function flattenChildren(input, out) {
  if (input == null || input === false || input === true) return;
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i++) flattenChildren(input[i], out);
  } else if (typeof input === 'object' && input.$$f) {
    flattenChildren(input.c, out);
  } else {
    out.push(input);
  }
}

function isUniformBlockArray(arr) {
  if (arr.length === 0) return null;
  const first = arr[0];
  if (!first || typeof first !== 'object' || !first.$$b) return null;
  const def = first.$$b;
  for (let i = 1; i < arr.length; i++) {
    const it = arr[i];
    if (!it || typeof it !== 'object' || it.$$b !== def) return null;
  }
  return def;
}

function mountNode(rt, vnode, parentSlot, anchorSlot, depth) {
  if (vnode == null || vnode === false || vnode === true) {
    return { kind: 'empty', parentSlot, anchorSlot, depth };
  }
  if (typeof vnode === 'string' || typeof vnode === 'number') {
    const bpId = getTextBpId(rt);
    const baseSlot = rt.instantiate(bpId, parentSlot, anchorSlot);
    rt.setText(baseSlot, vnode);
    return { kind: 'text', bpId, baseSlot, val: vnode, parentSlot, anchorSlot, depth };
  }
  if (Array.isArray(vnode) || vnode.$$f) {
    return mountList(rt, vnode, parentSlot, anchorSlot, depth);
  }
  if (vnode.$$b) {
    return mountBlock(rt, vnode, parentSlot, anchorSlot, depth);
  }
  if (vnode.$$c) {
    return mountComp(rt, vnode, parentSlot, anchorSlot, depth);
  }
  if (vnode.$$dyn) {
    return mountDynElem(rt, vnode, parentSlot, anchorSlot, depth);
  }
  return { kind: 'empty', parentSlot, anchorSlot, depth };
}

function mountBlock(rt, vnode, parentSlot, anchorSlot, depth) {
  const def = vnode.$$b;
  const bpId = ensureBp(rt, def);
  const baseSlot = rt.instantiate(bpId, parentSlot, anchorSlot);
  const inst = {
    kind: 'block',
    def,
    bpId,
    baseSlot,
    prevV: vnode.v,
    childMounts: [],
    cleanups: [],
    domEvents: null,
    parentSlot,
    anchorSlot,
    depth,
  };
  if (def.patch) def.patch(rt, baseSlot, vnode.v, null, inst);
  const holes = vnode.c;
  if (holes && holes.length) {
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      const pSlot = baseSlot + h[0];
      const aSlot = h[1] >= 0 ? (baseSlot + h[1]) : 0;
      inst.childMounts.push(mountNode(rt, h[2], pSlot, aSlot, depth + 1));
    }
  }
  return inst;
}

function patchBlock(rt, inst, vnode) {
  if (inst.def.patch) inst.def.patch(rt, inst.baseSlot, vnode.v, inst.prevV, inst);
  inst.prevV = vnode.v;
  const holes = vnode.c;
  if (holes && holes.length) {
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      inst.childMounts[i] = reconcileNode(rt, inst.childMounts[i], h[2]);
    }
  }
  return inst;
}

function mountComp(rt, vnode, parentSlot, anchorSlot, depth) {
  const rawComp = vnode.$$c;
  const isMemo = !!(rawComp && rawComp.$$memo);
  const fn = isMemo ? rawComp.Comp : rawComp;
  const inst = {
    kind: 'comp',
    rawComp,
    fn,
    compare: isMemo ? rawComp.compare : null,
    props: vnode.p,
    hooks: [],
    hookIdx: 0,
    allEffects: [],
    child: null,
    parentSlot,
    anchorSlot,
    depth,
    dirty: false,
    unmounted: false,
  };
  const prevComp = currentComp;
  currentComp = inst;
  inst.hookIdx = 0;
  let rendered;
  try {
    rendered = fn(inst.props);
  } finally {
    currentComp = prevComp;
  }
  inst.child = mountNode(rt, rendered, parentSlot, anchorSlot, depth + 1);
  return inst;
}

function updateCompInstance(rt, inst) {
  inst.dirty = false;
  const prevComp = currentComp;
  currentComp = inst;
  inst.hookIdx = 0;
  let rendered;
  try {
    rendered = inst.fn(inst.props);
  } finally {
    currentComp = prevComp;
  }
  inst.child = reconcileNode(rt, inst.child, rendered);
}

function mountDynElem(rt, vnode, parentSlot, anchorSlot, depth) {
  const bpId = getDynamicTagBp(rt, vnode.$$dyn);
  const baseSlot = rt.instantiate(bpId, parentSlot, anchorSlot);
  const inst = { kind: 'dyn', tag: vnode.$$dyn, bpId, baseSlot, props: vnode.p, child: null, cleanups: [], parentSlot, anchorSlot, depth };
  applyDynProps(rt, baseSlot, vnode.p, null, inst);
  inst.child = mountNode(rt, vnode.p.children, baseSlot, 0, depth + 1);
  return inst;
}

function applyDynProps(rt, sid, next, prev, inst) {
  if (!next) return;
  if (next.className !== undefined) rt.setClass(sid, '', next.className);
  if (next.style !== undefined) rt.setStyle(sid, normalizeReactStyle(next.style), '');
  if (next.ref && !prev) bindRef(rt, sid, next.ref, inst.cleanups);
  for (const k in next) {
    if (k === 'children' || k === 'className' || k === 'style' || k === 'ref' || k === 'key') continue;
    const v = next[k];
    if (k.startsWith('on') && typeof v === 'function') {
      const ev = k.slice(2).toLowerCase();
      if (!inst.domEvents) inst.domEvents = {};
      inst.domEvents[ev] = bindDomEvent(rt, sid, ev, v, inst.cleanups, inst.domEvents[ev]);
    } else {
      rt.setAttr(sid, k, v);
    }
  }
}

function canKeepNode(inst) {
  if (!inst || inst.kind === 'empty' || inst.kind === 'text') return true;
  if (inst.kind === 'block') {
    if (inst.cleanups.length > 0 || inst.domEvents) return false;
    for (let i = 0; i < inst.childMounts.length; i++) {
      if (!canKeepNode(inst.childMounts[i])) return false;
    }
    return true;
  }
  if (inst.kind === 'comp') {
    if (inst.hooks.length > 0 || inst.allEffects.length > 0) return false;
    return canKeepNode(inst.child);
  }
  if (inst.kind === 'slot-list') {
    for (const rInst of inst.rowInsts.values()) {
      if (!canKeepNode(rInst)) return false;
    }
    return true;
  }
  return false;
}

function disposeKeepBranch(rt, keepBranch, parentSlot, anchorSlot) {
  if (!keepBranch) return;
  for (const bInst of keepBranch.cache.values()) {
    cleanupRowInst(rt, bInst, false);
    rt.clearSlotMemo(bInst.baseSlot, bInst.def.slotCount);
  }
  keepBranch.cache.clear();
  rt.switchBranch(keepBranch.branchId, parentSlot, anchorSlot, 0, BranchMode.DISPOSE);
}

function mountBlockInBranch(rt, vnode, parentSlot, anchorSlot, depth, keepBranch) {
  const def = vnode.$$b;
  const bpId = ensureBp(rt, def);
  const cached = keepBranch.cache.get(def);
  if (cached) {
    rt.switchBranch(keepBranch.branchId, parentSlot, anchorSlot, bpId, BranchMode.KEEP);
    cached.keepBranch = keepBranch;
    patchBlock(rt, cached, vnode);
    return cached;
  }
  const baseSlot = rt.switchBranch(keepBranch.branchId, parentSlot, anchorSlot, bpId, BranchMode.KEEP);
  const inst = {
    kind: 'block',
    def,
    bpId,
    baseSlot,
    prevV: vnode.v,
    childMounts: [],
    cleanups: [],
    domEvents: null,
    keepBranch,
    parentSlot,
    anchorSlot,
    depth,
  };
  if (def.patch) def.patch(rt, baseSlot, vnode.v, null, inst);
  const holes = vnode.c;
  if (holes && holes.length) {
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      const pSlot = baseSlot + h[0];
      const aSlot = h[1] >= 0 ? (baseSlot + h[1]) : 0;
      inst.childMounts.push(mountNode(rt, h[2], pSlot, aSlot, depth + 1));
    }
  }
  return inst;
}

function mountList(rt, vnode, parentSlot, anchorSlot, depth) {
  const items = [];
  flattenChildren(vnode, items);
  const uniformDef = isUniformBlockArray(items);
  if (uniformDef) {
    const bpId = ensureBp(rt, uniformDef);
    const rowInsts = new Map();
    const inst = {
      kind: 'slot-list',
      def: uniformDef,
      bpId,
      rowInsts,
      parentSlot,
      anchorSlot,
      depth,
    };
    syncUniformList(rt, inst, items);
    return inst;
  }
  // General array / heterogeneous list
  const mounts = [];
  for (let i = 0; i < items.length; i++) {
    mounts.push(mountNode(rt, items[i], parentSlot, anchorSlot, depth + 1));
  }
  return { kind: 'gen-list', items, mounts, parentSlot, anchorSlot, depth };
}

function syncUniformList(rt, inst, items) {
  const def = inst.def;
  const bpId = inst.bpId;
  const gen = (inst.syncGen = (inst.syncGen || 0) + 1);
  const changed = rt.syncList(
    inst.parentSlot,
    bpId,
    def.slotCount,
    items,
    (it, i) => (it.key != null ? it.key : i),
    (it, _i, baseSlot, isNew) => {
      let rInst = inst.rowInsts.get(baseSlot);
      if (isNew || !rInst) {
        if (rInst) cleanupRowInst(rt, rInst, false);
        rInst = {
          kind: 'block',
          def,
          bpId,
          baseSlot,
          prevV: it.v,
          childMounts: [],
          cleanups: [],
          domEvents: null,
          gen,
          parentSlot: inst.parentSlot,
          anchorSlot: 0,
          depth: inst.depth + 1,
        };
        inst.rowInsts.set(baseSlot, rInst);
        if (def.patch) def.patch(rt, baseSlot, it.v, null, rInst);
        const holes = it.c;
        if (holes && holes.length) {
          for (let k = 0; k < holes.length; k++) {
            const h = holes[k];
            const pSlot = baseSlot + h[0];
            const aSlot = h[1] >= 0 ? (baseSlot + h[1]) : 0;
            rInst.childMounts.push(mountNode(rt, h[2], pSlot, aSlot, inst.depth + 2));
          }
        }
      } else {
        rInst.gen = gen;
        patchBlock(rt, rInst, it);
      }
    },
    inst.anchorSlot,
  );
  // Clean up unmounted/pooled rows' child mounts & refs only if list membership changed
  if (changed && inst.rowInsts.size > items.length) {
    for (const [bs, rInst] of inst.rowInsts) {
      if (rInst.gen !== gen) {
        cleanupRowInst(rt, rInst, false);
        inst.rowInsts.delete(bs);
      }
    }
  }
}

function cleanupRowInst(rt, rInst, destroySelf) {
  for (let i = rInst.cleanups.length - 1; i >= 0; i--) rInst.cleanups[i]();
  rInst.cleanups.length = 0;
  for (let i = 0; i < rInst.childMounts.length; i++) unmountNode(rt, rInst.childMounts[i]);
  rInst.childMounts.length = 0;
  if (destroySelf) rt.destroyInstance(rInst.bpId, rInst.baseSlot, rInst.def.slotCount);
}

function reconcileNode(rt, prev, next) {
  const { parentSlot, anchorSlot, depth } = prev;
  if (next == null || next === false || next === true) {
    if (prev.kind === 'empty') return prev;
    if (prev.kind === 'block' && prev.keepBranch && canKeepNode(prev)) {
      const kb = prev.keepBranch;
      rt.switchBranch(kb.branchId, parentSlot, anchorSlot, 0, BranchMode.KEEP);
      kb.cache.set(prev.def, prev);
      return { kind: 'empty', parentSlot, anchorSlot, depth, keepBranch: kb };
    }
    unmountNode(rt, prev);
    return { kind: 'empty', parentSlot, anchorSlot, depth };
  }
  if (typeof next === 'string' || typeof next === 'number') {
    if (prev.kind === 'text') {
      if (prev.val !== next) {
        prev.val = next;
        rt.setText(prev.baseSlot, next);
      }
      return prev;
    }
    unmountNode(rt, prev);
    return mountNode(rt, next, parentSlot, anchorSlot, depth);
  }
  if (Array.isArray(next) || next.$$f) {
    const items = [];
    flattenChildren(next, items);
    const uniformDef = isUniformBlockArray(items);
    if (prev.kind === 'slot-list') {
      if (items.length === 0 || uniformDef === prev.def) {
        syncUniformList(rt, prev, items);
        return prev;
      }
    }
    if (prev.kind === 'gen-list' && !uniformDef && prev.mounts.length === items.length) {
      let sameKeys = true;
      for (let i = 0; i < items.length; i++) {
        const pk = prev.items[i] && typeof prev.items[i] === 'object' ? prev.items[i].key : null;
        const nk = items[i] && typeof items[i] === 'object' ? items[i].key : null;
        if (pk !== nk) { sameKeys = false; break; }
      }
      if (sameKeys) {
        for (let i = 0; i < items.length; i++) {
          prev.mounts[i] = reconcileNode(rt, prev.mounts[i], items[i]);
        }
        prev.items = items;
        return prev;
      }
    }
    unmountNode(rt, prev);
    return mountList(rt, next, parentSlot, anchorSlot, depth);
  }
  if (next.$$b) {
    if (prev.kind === 'block' && prev.def === next.$$b) {
      return patchBlock(rt, prev, next);
    }
    if (prev.kind === 'empty') {
      const kb = prev.keepBranch || { branchId: rt.allocBranchId(), cache: new Map() };
      return mountBlockInBranch(rt, next, parentSlot, anchorSlot, depth, kb);
    }
    if (prev.kind === 'block') {
      if (prev.keepBranch && canKeepNode(prev)) {
        const kb = prev.keepBranch;
        kb.cache.set(prev.def, prev);
        return mountBlockInBranch(rt, next, parentSlot, anchorSlot, depth, kb);
      }
      unmountNode(rt, prev);
      const kb = { branchId: rt.allocBranchId(), cache: new Map() };
      return mountBlockInBranch(rt, next, parentSlot, anchorSlot, depth, kb);
    }
    unmountNode(rt, prev);
    return mountBlock(rt, next, parentSlot, anchorSlot, depth);
  }
  if (next.$$c) {
    if (prev.kind === 'comp' && prev.rawComp === next.$$c) {
      // Automatic shallow-equality skip for pure primitive-prop components (e.g. <Icon name="flame" size={14} />)
      // or explicit React.memo components!
      if (prev.compare ? prev.compare(prev.props, next.p) : (prev.hooks.length === 0 && shallowEqualProps(prev.props, next.p))) {
        return prev;
      }
      prev.props = next.p;
      updateCompInstance(rt, prev);
      return prev;
    }
    unmountNode(rt, prev);
    return mountComp(rt, next, parentSlot, anchorSlot, depth);
  }
  if (next.$$dyn) {
    if (prev.kind === 'dyn' && prev.tag === next.$$dyn) {
      applyDynProps(rt, prev.baseSlot, next.p, prev.props, prev);
      prev.props = next.p;
      prev.child = reconcileNode(rt, prev.child, next.p.children);
      return prev;
    }
    unmountNode(rt, prev);
    return mountDynElem(rt, next, parentSlot, anchorSlot, depth);
  }
  unmountNode(rt, prev);
  return { kind: 'empty', parentSlot, anchorSlot, depth };
}

function unmountNode(rt, inst) {
  if (!inst) return;
  if (inst.kind === 'empty') {
    if (inst.keepBranch) disposeKeepBranch(rt, inst.keepBranch, inst.parentSlot, inst.anchorSlot);
    return;
  }
  if (inst.kind === 'text') {
    rt.destroyInstance(inst.bpId, inst.baseSlot, 1);
    return;
  }
  if (inst.kind === 'block') {
    if (inst.keepBranch) {
      inst.keepBranch.cache.set(inst.def, inst);
      disposeKeepBranch(rt, inst.keepBranch, inst.parentSlot, inst.anchorSlot);
      return;
    }
    cleanupRowInst(rt, inst, true);
    return;
  }
  if (inst.kind === 'dyn') {
    for (let i = inst.cleanups.length - 1; i >= 0; i--) inst.cleanups[i]();
    unmountNode(rt, inst.child);
    rt.destroyInstance(inst.bpId, inst.baseSlot, 1);
    return;
  }
  if (inst.kind === 'comp') {
    inst.unmounted = true;
    dirtyComps.delete(inst);
    for (let i = inst.allEffects.length - 1; i >= 0; i--) {
      const e = inst.allEffects[i];
      if (typeof e.cleanup === 'function') {
        const fn = e.cleanup;
        e.cleanup = null;
        fn();
      }
    }
    unmountNode(rt, inst.child);
    return;
  }
  if (inst.kind === 'slot-list') {
    for (const rInst of inst.rowInsts.values()) cleanupRowInst(rt, rInst, false);
    inst.rowInsts.clear();
    rt.syncList(inst.parentSlot, inst.bpId, inst.def.slotCount, [], () => 0, () => {}, inst.anchorSlot);
    return;
  }
  if (inst.kind === 'gen-list') {
    for (let i = 0; i < inst.mounts.length; i++) unmountNode(rt, inst.mounts[i]);
    inst.mounts.length = 0;
  }
}

// ── createRoot (react-dom/client compatible) ─────────────────────────────────
export function createRoot(containerEl) {
  const rt = getSharedSlotRuntime();
  const rootSlot = rt.mountRoot(containerEl);
  let mounted = null;
  return {
    render(vnode) {
      if (!mounted) {
        mounted = mountNode(rt, vnode, rootSlot, 0, 0);
      } else {
        mounted = reconcileNode(rt, mounted, vnode);
      }
      rt.flush();
      runEffectsQueue(pendingLayoutEffects);
      rt.flush();
      runEffectsQueue(pendingEffects);
      rt.flush();
    },
    unmount() {
      if (mounted) {
        unmountNode(rt, mounted);
        mounted = null;
        rt.flush();
      }
    },
  };
}

const ReactDefault = {
  Fragment,
  createElement,
  cloneElement,
  memo,
  forwardRef,
  createContext,
  useState,
  useReducer,
  useRef,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useContext,
  useId,
};

export default ReactDefault;
