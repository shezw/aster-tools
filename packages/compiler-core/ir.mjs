// Aster @asteros/compiler-core — Framework-Agnostic Unified Slot IR & Blueprint Builder
import { NodeKind, encodeAstb } from '@asteros/kernel-abi';

export const SVG_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath',
  'mask', 'use', 'symbol', 'defs', 'pattern', 'filter',
]);

export class BlueprintBuilder {
  constructor(name = 'bp') {
    this.name = name;
    this.nodes = [];
    this.slots = [];
    this.nodeToSlot = new Map();
  }

  addNode({ kind = NodeKind.HTML, parent = null, name = '', cls = null, attrs = [], am = 0, aid = 0 }) {
    const idx = this.nodes.length;
    this.nodes.push({ kind, parent, name, cls, attrs: attrs.slice(), am, aid });
    return idx;
  }

  addElement(tag, parent, opts = {}) {
    const isSvg = opts.svg || SVG_TAGS.has(tag);
    return this.addNode({
      kind: isSvg ? NodeKind.SVG : NodeKind.HTML,
      parent,
      name: tag,
      cls: opts.cls ?? null,
      attrs: opts.attrs ?? [],
      am: opts.am ?? 0,
      aid: opts.aid ?? 0,
    });
  }

  addText(text, parent) {
    return this.addNode({ kind: NodeKind.TEXT, parent, name: text });
  }

  addComment(text, parent) {
    return this.addNode({ kind: NodeKind.COMMENT, parent, name: text });
  }

  setAction(nodeIdx, mask, actionId) {
    const n = this.nodes[nodeIdx];
    n.am |= mask;
    n.aid = actionId;
    return this.exportSlot(nodeIdx);
  }

  exportSlot(nodeIdx) {
    if (this.nodeToSlot.has(nodeIdx)) return this.nodeToSlot.get(nodeIdx);
    const slotOffset = this.slots.length;
    this.slots.push(nodeIdx);
    this.nodeToSlot.set(nodeIdx, slotOffset);
    return slotOffset;
  }

  encode() {
    return encodeAstb({ nodes: this.nodes, slots: this.slots });
  }

  stats() {
    return {
      name: this.name,
      nodeCount: this.nodes.length,
      slotCount: this.slots.length,
      staticNodes: this.nodes.length - this.slots.length,
    };
  }
}

/**
 * Serialize a Uint8Array into a compact JS literal expression that decodes with zero deps
 * inside QuickJS / Aster without needing fetch().
 */
export function bytesToJsExpr(u8) {
  let out = 'new Uint8Array([';
  for (let i = 0; i < u8.length; i++) {
    if (i) out += ',';
    out += u8[i];
  }
  out += '])';
  return out;
}
