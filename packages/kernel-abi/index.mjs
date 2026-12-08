// Aster Kernel SLOT ABI v1 — Single Source of Truth (mirrors include/aster/slot_abi.h)

export const ASTER_SLOT_ABI_VERSION = 1;

export const NodeKind = Object.freeze({
  HTML: 0,
  SVG: 1,
  TEXT: 2,
  COMMENT: 3,
});

export const ActionMask = Object.freeze({
  CLICK:        1 << 0,
  POINTER_DOWN: 1 << 1,
  POINTER_MOVE: 1 << 2,
  POINTER_UP:   1 << 3,
  INPUT:        1 << 4,
  CHANGE:       1 << 5,
  KEY_DOWN:     1 << 6,
});

export const Op = Object.freeze({
  NOP:           0,
  SET_TEXT:      1,
  SET_TEXT_I32:  2,
  SET_TEXT_FMT:  3,
  SET_CLASS:     4,
  TOGGLE_CLASS:  5,
  SET_ATTR:      6,
  SET_STYLE_F32: 7,
  SET_STYLE_VAR: 8,
  SET_SVG_F32:   9,
  SET_CTRL_VAL:  10,
  SET_VISIBLE:   11,
  SET_STYLE_STR: 12,
});

export const StyleProp = Object.freeze({
  OPACITY:     0,
  WIDTH_PX:    1,
  HEIGHT_PX:   2,
  LEFT_PX:     3,
  TOP_PX:      4,
  TRANSLATE_X: 5,
  TRANSLATE_Y: 6,
  ROTATE_DEG:  7,
  TX_ROTATE:   8,
  TX_TY:       9,
  SCALE:       10,
});

export const Unit = Object.freeze({
  NONE: 0,
  PX:   1,
  PCT:  2,
  DEG:  3,
});

export const SvgAttr = Object.freeze({
  STROKE_DASHOFFSET: 0,
  ROTATE_3:          1,
  CX:                2,
  CY:                3,
  R:                 4,
  X:                 5,
  Y:                 6,
  WIDTH:             7,
  HEIGHT:            8,
});

export const BranchMode = Object.freeze({
  DISPOSE: 0,
  KEEP:    1,
});

export const EVENT_NAME_TO_MASK = Object.freeze({
  click:       ActionMask.CLICK,
  pointerdown: ActionMask.POINTER_DOWN,
  pointermove: ActionMask.POINTER_MOVE,
  pointerup:   ActionMask.POINTER_UP,
  input:       ActionMask.INPUT,
  change:      ActionMask.CHANGE,
  keydown:     ActionMask.KEY_DOWN,
});

/**
 * Encode a Blueprint specification into a compact ASTB v1 binary Uint8Array.
 * Header (20 bytes):
 *   0..3   "ASTB"
 *   4..5   u16 version = 1
 *   6..7   u16 flags = 0
 *   8..9   u16 node_count
 *   10..11 u16 slot_count
 *   12..13 u16 str_count
 *   14..17 u32 str_bytes
 *   18..19 u16 reserved = 0
 */
export function encodeAstb(spec) {
  const strs = [];
  const strMap = Object.create(null);
  function intern(s) {
    const str = String(s ?? '');
    if (str in strMap) return strMap[str];
    const idx = strs.length;
    strs.push(str);
    strMap[str] = idx;
    return idx;
  }

  const nodes = spec.nodes.map((n) => ({
    kind: n.kind ?? NodeKind.HTML,
    parent: n.parent == null ? 0xffff : n.parent,
    name: intern(n.name ?? ''),
    cls: n.cls != null ? intern(n.cls) : 0xffff,
    am: n.am ?? 0,
    aid: n.aid ?? 0,
    attrs: (n.attrs ?? []).map(([k, v]) => [intern(k), intern(v)]),
  }));
  const slotMap = spec.slots ?? [];

  // Encode UTF-8 string table (works in Node, Bun, QuickJS, and browsers)
  const enc = [];
  const offs = new Uint32Array(strs.length + 1);
  let totalBytes = 0;
  for (let i = 0; i < strs.length; i++) {
    offs[i] = totalBytes;
    const str = strs[i];
    for (let j = 0; j < str.length; j++) {
      let c = str.charCodeAt(j);
      if (c >= 0xd800 && c <= 0xdbff && j + 1 < str.length) {
        const lo = str.charCodeAt(j + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          c = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00);
          j++;
        }
      }
      if (c < 0x80) enc.push(c);
      else if (c < 0x800) enc.push(0xc0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) enc.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else enc.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    totalBytes = enc.length;
  }
  offs[strs.length] = totalBytes;

  let nodeBytes = 0;
  for (let i = 0; i < nodes.length; i++) nodeBytes += 12 + nodes[i].attrs.length * 4;
  const total = 20 + offs.byteLength + totalBytes + nodeBytes + slotMap.length * 2;
  const buf = new ArrayBuffer(total);
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);

  u8[0] = 65; u8[1] = 83; u8[2] = 84; u8[3] = 66; // "ASTB"
  dv.setUint16(4, ASTER_SLOT_ABI_VERSION, true);
  dv.setUint16(6, 0, true);
  dv.setUint16(8, nodes.length, true);
  dv.setUint16(10, slotMap.length, true);
  dv.setUint16(12, strs.length, true);
  dv.setUint32(14, totalBytes, true);
  dv.setUint16(18, 0, true);

  let p = 20;
  for (let i = 0; i < offs.length; i++) { dv.setUint32(p, offs[i], true); p += 4; }
  for (let i = 0; i < enc.length; i++) u8[p++] = enc[i];

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    u8[p] = n.kind;
    u8[p + 1] = n.attrs.length;
    dv.setUint16(p + 2, n.parent, true);
    dv.setUint16(p + 4, n.name, true);
    dv.setUint16(p + 6, n.cls, true);
    dv.setUint16(p + 8, n.am, true);
    dv.setUint16(p + 10, n.aid, true);
    p += 12;
    for (let k = 0; k < n.attrs.length; k++) {
      dv.setUint16(p, n.attrs[k][0], true);
      dv.setUint16(p + 2, n.attrs[k][1], true);
      p += 4;
    }
  }
  for (let i = 0; i < slotMap.length; i++) { dv.setUint16(p, slotMap[i], true); p += 2; }
  return u8;
}

/**
 * Decode an ASTB v1 binary buffer back into a human-readable Blueprint spec (for aster inspect / tests).
 */
export function decodeAstb(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length < 20 || u8[0] !== 65 || u8[1] !== 83 || u8[2] !== 84 || u8[3] !== 66) {
    throw new Error('Invalid ASTB magic');
  }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const version = dv.getUint16(4, true);
  const nodeCount = dv.getUint16(8, true);
  const slotCount = dv.getUint16(10, true);
  const strCount = dv.getUint16(12, true);
  const strBytes = dv.getUint32(14, true);

  let p = 20;
  const offs = [];
  for (let i = 0; i <= strCount; i++) { offs.push(dv.getUint32(p, true)); p += 4; }
  const decoder = new TextDecoder();
  const blob = u8.subarray(p, p + strBytes);
  const strs = [];
  for (let i = 0; i < strCount; i++) strs.push(decoder.decode(blob.subarray(offs[i], offs[i + 1])));
  p += strBytes;

  const nodes = [];
  for (let i = 0; i < nodeCount; i++) {
    const kind = u8[p];
    const ac = u8[p + 1];
    const parent = dv.getUint16(p + 2, true);
    const name = strs[dv.getUint16(p + 4, true)];
    const clsIdx = dv.getUint16(p + 6, true);
    const am = dv.getUint16(p + 8, true);
    const aid = dv.getUint16(p + 10, true);
    p += 12;
    const attrs = [];
    for (let k = 0; k < ac; k++) {
      attrs.push([strs[dv.getUint16(p, true)], strs[dv.getUint16(p + 2, true)]]);
      p += 4;
    }
    nodes.push({ kind, parent: parent === 0xffff ? null : parent, name, cls: clsIdx === 0xffff ? null : strs[clsIdx], am, aid, attrs });
  }
  const slots = [];
  for (let i = 0; i < slotCount; i++) { slots.push(dv.getUint16(p, true)); p += 2; }
  return { version, nodes, slots, byteLength: u8.byteLength };
}

export function astbToBase64(u8) {
  if (typeof Buffer !== 'undefined') return Buffer.from(u8).toString('base64');
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
