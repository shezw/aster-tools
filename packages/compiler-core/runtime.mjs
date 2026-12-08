// Aster @asteros/compiler-core/runtime — Zero-Wrapper Typed Commit Runtime (Framework-Agnostic)
import { Op, StyleProp, Unit, BranchMode } from '@asteros/kernel-abi';

const MAX_OPS = 4096;
const MAX_F32 = 2048;

const kebabCache = Object.create(null);
function toKebab(prop) {
  if (prop.charCodeAt(0) === 45) return prop; // CSS --var
  let k = kebabCache[prop];
  if (k !== undefined) return k;
  k = prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
  kebabCache[prop] = k;
  return k;
}

export function normalizeClass(val) {
  if (!val) return '';
  if (typeof val === 'string') return val;
  let out = '';
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      const part = normalizeClass(val[i]);
      if (part) out = out ? out + ' ' + part : part;
    }
    return out;
  }
  if (typeof val === 'object') {
    for (const key in val) {
      if (val[key]) out = out ? out + ' ' + key : key;
    }
  }
  return out;
}

export function mergeClass(staticCls, dynVal) {
  const dyn = normalizeClass(dynVal);
  if (!staticCls) return dyn;
  if (!dyn) return staticCls;
  return staticCls + ' ' + dyn;
}

function parseStyleString(str, target) {
  const parts = str.split(';');
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].trim();
    if (!p) continue;
    const colon = p.indexOf(':');
    if (colon <= 0) continue;
    target[p.slice(0, colon).trim()] = p.slice(colon + 1).trim();
  }
}

function normalizeStyleObj(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    const out = Object.create(null);
    parseStyleString(val, out);
    return out;
  }
  if (Array.isArray(val)) {
    const out = Object.create(null);
    for (let i = 0; i < val.length; i++) {
      const sub = normalizeStyleObj(val[i]);
      if (sub) {
        for (const k in sub) out[k] = sub[k];
      }
    }
    return out;
  }
  if (typeof val === 'object') return val;
  return null;
}

/**
 * Create a framework-agnostic SLOT runtime instance bound to globalThis.aster.slot.
 */
export function createSlotRuntime(bridge) {
  const S = bridge ?? (globalThis.aster && globalThis.aster.slot);
  if (!S) throw new Error('Aster Kernel SLOT ABI (globalThis.aster.slot) is not available');

  const ops = new Uint32Array(MAX_OPS * 4);
  const f32 = new Float32Array(MAX_F32);
  const strs = [];
  let opCount = 0;
  let f32Count = 0;
  let strCount = 0;
  let flushScheduled = false;

  // Per-slot dirty memoization caches (prevents redundant C commits & CSS --var churn!)
  const prevText = new Map();
  const prevClass = new Map();
  const prevToggleClass = new Map(); // slotId -> Object(token -> bool)
  const prevAttrs = new Map();       // slotId -> Object(attrName -> value)
  const prevStyles = new Map();      // slotId -> Object(kebabProp -> stringValue)
  const prevStyleF32 = new Map();    // slotId -> Object(propId -> number)
  const prevCtrl = new Map();
  const prevVis = new Map();

  // Unified Action Router: static actions + keyed-list item actions + zero-closure React actions
  const staticActions = new Map(); // actionId -> fn(x, y, slotId)
  const slotActions = new Map();   // slotId -> fn(x, y, slotId)
  const reactActions = new Map();  // slotId -> fn(syntheticEvent)
  const itemActions = new Map();   // actionId -> Map<itemKey, fn(x, y, slotId)>

  // Keyed list state (maps string/number keys to stable int32 IDs + reusable buffers)
  const listStates = new Map();
  const strKeyToInt = new Map();
  let nextStrKeyId = 1000000;

  let nextBranchId = 1;

  function internKey(k) {
    if (typeof k === 'number' && (k | 0) === k && k >= -1000000 && k < 1000000) return k;
    const s = String(k);
    let id = strKeyToInt.get(s);
    if (id === undefined) {
      id = nextStrKeyId++;
      strKeyToInt.set(s, id);
    }
    return id;
  }

  function noop() {}

  S.setActionHandler(function (actionId, itemKey, x, y, slotId) {
    const rfn = reactActions.get(slotId);
    if (rfn) {
      rfn({
        clientX: x,
        clientY: y,
        pageX: x,
        pageY: y,
        get currentTarget() { return S.getNode(slotId); },
        get target() { return S.getNode(slotId); },
        preventDefault: noop,
        stopPropagation: noop,
      });
      return true;
    }
    const sfn = slotActions.get(slotId);
    if (sfn) {
      sfn(x, y, slotId, itemKey);
      return true;
    }
    const imap = itemActions.get(actionId);
    if (imap) {
      const fn = imap.get(itemKey);
      if (fn) {
        fn(x, y, slotId, itemKey);
        return true;
      }
    }
    const fn = staticActions.get(actionId);
    if (fn) {
      fn(x, y, slotId, itemKey);
      return true;
    }
    return false;
  });

  function pushStr(s) {
    const idx = strCount++;
    strs[idx] = s;
    return idx;
  }

  function pushOp(hdr, sid, a, b) {
    if (opCount >= MAX_OPS) flush();
    const o = opCount * 4;
    ops[o] = hdr;
    ops[o + 1] = sid;
    ops[o + 2] = a;
    ops[o + 3] = b;
    opCount++;
  }

  function flush() {
    flushScheduled = false;
    if (opCount === 0) return;
    S.commit(ops, f32, strs, opCount);
    opCount = 0;
    f32Count = 0;
    strCount = 0;
  }

  function scheduleFlush() {
    if (!flushScheduled) {
      flushScheduled = true;
      queueMicrotask(flush);
    }
  }

  function clearSlotMemo(baseSlot, count) {
    for (let i = 0; i < count; i++) {
      const sid = baseSlot + i;
      prevText.delete(sid);
      prevClass.delete(sid);
      prevToggleClass.delete(sid);
      prevAttrs.delete(sid);
      prevStyles.delete(sid);
      prevStyleF32.delete(sid);
      prevCtrl.delete(sid);
      prevVis.delete(sid);
      slotActions.delete(sid);
      reactActions.delete(sid);
      listStates.delete(sid);
    }
  }

  function setText(slotId, val) {
    if (typeof val === 'number' && (val | 0) === val) {
      if (prevText.get(slotId) === val) return;
      prevText.set(slotId, val);
      pushOp(Op.SET_TEXT_I32, slotId, val >>> 0, 0);
      return;
    }
    const s = val == null ? '' : String(val);
    if (prevText.get(slotId) === s) return;
    prevText.set(slotId, s);
    pushOp(Op.SET_TEXT, slotId, pushStr(s), 0);
  }

  function setClass(slotId, staticCls, dynVal) {
    const s = staticCls ? mergeClass(staticCls, dynVal) : normalizeClass(dynVal);
    if (prevClass.get(slotId) === s) return;
    prevClass.set(slotId, s);
    pushOp(Op.SET_CLASS, slotId, pushStr(s), 0);
  }

  function toggleClass(slotId, token, on) {
    const b = !!on;
    let map = prevToggleClass.get(slotId);
    if (!map) {
      map = Object.create(null);
      prevToggleClass.set(slotId, map);
    }
    if (map[token] === b) return;
    map[token] = b;
    pushOp(Op.TOGGLE_CLASS, slotId, pushStr(token), b ? 1 : 0);
  }

  function setStyleF32(slotId, propId, val) {
    const num = Number(val);
    if (Number.isNaN(num)) return;
    let map = prevStyleF32.get(slotId);
    if (!map) {
      map = Object.create(null);
      prevStyleF32.set(slotId, map);
    }
    if (map[propId] === num) return;
    map[propId] = num;
    if (f32Count + 1 > MAX_F32) flush();
    const fi = f32Count++;
    f32[fi] = num;
    pushOp(Op.SET_STYLE_F32, slotId, propId, fi);
  }

  function setStyleProp(slotId, kebabKey, val) {
    let prev = prevStyles.get(slotId);
    if (!prev) {
      prev = Object.create(null);
      prevStyles.set(slotId, prev);
    }
    const sv = (val == null || val === false) ? '' : String(val);
    if (prev[kebabKey] === sv) return;
    prev[kebabKey] = sv;
    emitSingleStyle(slotId, kebabKey, sv);
  }

  function setAttr(slotId, name, val) {
    let map = prevAttrs.get(slotId);
    if (!map) {
      map = Object.create(null);
      prevAttrs.set(slotId, map);
    }
    const remove = val === undefined || val === null || val === false;
    const strVal = remove ? null : (val === true ? '' : String(val));
    if (map[name] === strVal) return;
    map[name] = strVal;
    const nIdx = pushStr(name);
    if (remove) pushOp(Op.SET_ATTR, slotId, nIdx, 0xffffffff);
    else pushOp(Op.SET_ATTR, slotId, nIdx, pushStr(strVal));
  }

  function emitSingleStyle(slotId, k, sv) {
    if (k === 'opacity') {
      const num = Number(sv);
      if (!Number.isNaN(num)) {
        if (f32Count + 1 > MAX_F32) flush();
        const fi = f32Count++;
        f32[fi] = num;
        pushOp(Op.SET_STYLE_F32, slotId, StyleProp.OPACITY, fi);
        return;
      }
    }
    if (k.charCodeAt(0) === 45 && k.charCodeAt(1) === 45) {
      // CSS custom property (--var): use numeric fast path when pure number
      const num = Number(sv);
      if (sv !== '' && !Number.isNaN(num)) {
        if (f32Count + 1 > MAX_F32) flush();
        const fi = f32Count++;
        f32[fi] = num;
        pushOp(Op.SET_STYLE_VAR | (Unit.NONE << 8), slotId, pushStr(k), fi);
        return;
      }
    }
    pushOp(Op.SET_STYLE_STR, slotId, pushStr(k), pushStr(sv));
  }

  function setStyle(slotId, dynVal, staticStr) {
    let prev = prevStyles.get(slotId);
    if (!prev) {
      prev = Object.create(null);
      prevStyles.set(slotId, prev);
    }
    const next = normalizeStyleObj(dynVal);
    // Clear keys removed from previous style
    for (const pk in prev) {
      if (!next || next[pk] == null) {
        // Also check camelCase equivalent wasn't provided
        let stillPresent = false;
        if (next) {
          for (const nk in next) {
            if (toKebab(nk) === pk && next[nk] != null) { stillPresent = true; break; }
          }
        }
        if (!stillPresent && prev[pk] !== '') {
          prev[pk] = '';
          pushOp(Op.SET_STYLE_STR, slotId, pushStr(pk), pushStr(''));
        }
      }
    }
    if (staticStr) {
      const base = Object.create(null);
      parseStyleString(staticStr, base);
      for (const bk in base) {
        const sv = base[bk];
        if (prev[bk] !== sv) {
          prev[bk] = sv;
          emitSingleStyle(slotId, bk, sv);
        }
      }
    }
    if (next) {
      for (const rawKey in next) {
        const v = next[rawKey];
        if (v == null || v === false) continue;
        const k = toKebab(rawKey);
        const sv = (typeof v === 'number' && (k === 'left' || k === 'top' || k === 'width' || k === 'height'))
          ? v + 'px'
          : String(v);
        if (prev[k] === sv) continue; // ZERO-CHURN SHORT-CIRCUIT!
        prev[k] = sv;
        emitSingleStyle(slotId, k, sv);
      }
    }
  }

  function setCtrlVal(slotId, val) {
    const s = val == null ? '' : String(val);
    if (prevCtrl.get(slotId) === s) return;
    prevCtrl.set(slotId, s);
    pushOp(Op.SET_CTRL_VAL, slotId, pushStr(s), 0);
  }

  function setVisible(slotId, visible) {
    const b = !!visible;
    if (prevVis.get(slotId) === b) return;
    prevVis.set(slotId, b);
    pushOp(Op.SET_VISIBLE, slotId, b ? 1 : 0, 0);
  }

  function syncList(listSlot, bpId, slotCount, source, keyFn, updateRow, anchorSlot = 0) {
    const stateKey = anchorSlot ? (listSlot * 4294967296 + anchorSlot) : listSlot;
    let st = listStates.get(stateKey);
    if (!st) {
      st = {
        keys: new Int32Array(64),
        bases: new Uint32Array(64),
        flags: new Uint8Array(64),
        cap: 64,
        prevCount: 0,
      };
      listStates.set(stateKey, st);
    }
    let isNum = typeof source === 'number';
    const count = isNum ? Math.max(0, source | 0) : (source ? source.length : 0);
    if (count > st.cap) {
      let ncap = st.cap;
      while (ncap < count) ncap *= 2;
      const oldKeys = st.keys;
      st.keys = new Int32Array(ncap);
      st.keys.set(oldKeys);
      st.bases = new Uint32Array(ncap);
      st.flags = new Uint8Array(ncap);
      st.cap = ncap;
      st.mounted = false;
    }
    let sameOrder = st.mounted === true && count === st.prevCount;
    for (let i = 0; i < count; i++) {
      const item = isNum ? (i + 1) : source[i];
      const rawKey = keyFn ? keyFn(item, i) : i;
      const k = internKey(rawKey);
      if (sameOrder && st.keys[i] !== k) sameOrder = false;
      st.keys[i] = k;
    }
    if (!sameOrder) {
      if (anchorSlot) S.listSync(listSlot, bpId, st.keys, count, st.bases, st.flags, anchorSlot);
      else S.listSync(listSlot, bpId, st.keys, count, st.bases, st.flags);
      st.mounted = true;
      for (let i = 0; i < count; i++) {
        const bs = st.bases[i];
        const isNew = st.flags[i] !== 0;
        if (isNew && slotCount > 0) clearSlotMemo(bs, slotCount);
        const item = isNum ? (i + 1) : source[i];
        updateRow(item, i, bs, isNew, st.keys[i]);
      }
    } else {
      for (let i = 0; i < count; i++) {
        const item = isNum ? (i + 1) : source[i];
        updateRow(item, i, st.bases[i], false, st.keys[i]);
      }
    }
    st.prevCount = count;
    return !sameOrder;
  }

  function allocBranchId() {
    return nextBranchId++;
  }

  function switchBranch(branchId, parentSlot, anchorSlot, bpId, mode = BranchMode.DISPOSE) {
    return S.branchSwitch(branchId, parentSlot, anchorSlot, bpId, mode);
  }

  function bindAction(actionId, fn) {
    staticActions.set(actionId, fn);
  }

  function bindSlotAction(slotId, fn) {
    slotActions.set(slotId, fn);
  }

  function bindReactAction(slotId, fn) {
    if (fn) reactActions.set(slotId, fn);
    else reactActions.delete(slotId);
  }

  function bindItemAction(actionId, itemKey, fn) {
    let m = itemActions.get(actionId);
    if (!m) {
      m = new Map();
      itemActions.set(actionId, m);
    }
    m.set(itemKey, fn);
  }

  return {
    S,
    defineBlueprint: (u8) => S.defineBlueprint(u8),
    mountRoot: (el) => S.mountRoot(el),
    instantiate: (bpId, parentSlot, anchorSlot = 0) => S.instantiate(bpId, parentSlot, anchorSlot),
    destroyInstance: (bpId, baseSlot, slotCount = 0) => {
      if (slotCount > 0) clearSlotMemo(baseSlot, slotCount);
      S.destroyInstance(bpId, baseSlot);
    },
    setText,
    setClass,
    toggleClass,
    setAttr,
    setStyle,
    setStyleF32,
    setStyleProp,
    setCtrlVal,
    setVisible,
    syncList,
    allocBranchId,
    switchBranch,
    bindAction,
    bindSlotAction,
    bindReactAction,
    bindItemAction,
    clearSlotMemo,
    readRectCached: (sid, out) => S.readRectCached(sid, out),
    getNode: (sid) => S.getNode(sid),
    flush,
    scheduleFlush,
  };
}
