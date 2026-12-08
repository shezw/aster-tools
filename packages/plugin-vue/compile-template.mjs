// Aster @asteros/plugin-vue — Vue 3 Template AST -> Unified Slot IR (.astb + Fine-Grained Effects)
import ts from 'typescript';
import { ActionMask, EVENT_NAME_TO_MASK, BranchMode } from '@asteros/kernel-abi';
import { BlueprintBuilder, SVG_TAGS, bytesToJsExpr } from '@asteros/compiler-core';

// Vue compiler-core NodeTypes constants
const NT_ROOT = 0;
const NT_ELEMENT = 1;
const NT_TEXT = 2;
const NT_COMMENT = 3;
const NT_SIMPLE_EXPRESSION = 4;
const NT_INTERPOLATION = 5;
const NT_ATTRIBUTE = 6;
const NT_DIRECTIVE = 7;

const GLOBALS = new Set([
  'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
  'Math', 'String', 'Number', 'Boolean', 'Object', 'Array', 'Date', 'JSON',
  'Map', 'Set', 'RegExp', 'Error', 'Promise', 'Symbol', 'BigInt',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent',
  'console', 'window', 'document', 'globalThis', 'setTimeout', 'clearTimeout',
  '$event', '$props', '$emit',
]);

/**
 * Rewrite a JS expression from a Vue template using TypeScript's lexer so identifiers
 * bound in <script setup> resolve against `__s` (with `.value` / `__u()` unwrapping),
 * while respecting strings, template literals, member properties (`.foo`), object keys,
 * and local `v-for` / arrow-function parameter scopes.
 */
export function rewriteVueExpr(code, bindings, localVars) {
  const wrapped = `(${code})`;
  const sf = ts.createSourceFile('expr.ts', wrapped, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const replacements = [];

  function visit(node, scope) {
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      const nextScope = new Set(scope);
      for (const p of node.parameters) collectBindingNames(p.name, nextScope);
      ts.forEachChild(node, (ch) => {
        if (!node.parameters.includes(ch)) visit(ch, nextScope);
      });
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      visit(node.expression, scope);
      return; // Do NOT rewrite `.name`
    }
    if (ts.isPropertyAssignment(node)) {
      if (ts.isComputedPropertyName(node.name)) visit(node.name.expression, scope);
      visit(node.initializer, scope);
      return;
    }
    if (ts.isShorthandPropertyAssignment(node)) {
      const id = node.name.text;
      const rw = resolveId(id, bindings, scope);
      if (rw !== id) {
        replacements.push({ start: node.getStart(sf), end: node.getEnd(), text: `${id}: ${rw}` });
      }
      return;
    }
    if (ts.isIdentifier(node)) {
      const id = node.text;
      const rw = resolveId(id, bindings, scope);
      if (rw !== id) {
        replacements.push({ start: node.getStart(sf), end: node.getEnd(), text: rw });
      }
      return;
    }
    ts.forEachChild(node, (ch) => visit(ch, scope));
  }

  function collectBindingNames(nameNode, out) {
    if (ts.isIdentifier(nameNode)) out.add(nameNode.text);
    else if (ts.isObjectBindingPattern(nameNode) || ts.isArrayBindingPattern(nameNode)) {
      for (const el of nameNode.elements) {
        if (ts.isBindingElement(el)) collectBindingNames(el.name, out);
      }
    }
  }

  visit(sf, localVars);
  if (!replacements.length) return code;
  replacements.sort((a, b) => b.start - a.start);
  let out = wrapped;
  for (const r of replacements) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
  }
  return out.slice(1, -1);
}

function resolveId(id, bindings, localVars) {
  if (localVars.has(id) || GLOBALS.has(id)) return id;
  if (!(id in bindings)) return id;
  const kind = bindings[id];
  if (kind === 'setup-ref') return `__s.${id}.value`;
  if (kind === 'setup-maybe-ref' || kind === 'setup-let') return `__u(__s.${id})`;
  if (kind === 'props') return `__p.${id}`;
  return `__s.${id}`;
}

/**
 * Parse a Vue v-for expression: "item in list", "(d, i) in DRINKS", "lvl in 5"
 */
function parseVFor(exp) {
  const m = exp.match(/^\s*(?:\(([^)]+)\)|([A-Za-z_$][\w$]*))\s+(?:in|of)\s+([\s\S]+)$/);
  if (!m) return null;
  let itemVar = '_item', idxVar = '_idx';
  if (m[1]) {
    const parts = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    if (parts[0]) itemVar = parts[0];
    if (parts[1]) idxVar = parts[1];
  } else {
    itemVar = m[2].trim();
  }
  return { itemVar, idxVar, sourceExpr: m[3].trim() };
}

function isComponentTag(tag, bindings) {
  if (!tag) return false;
  if (tag[0] >= 'A' && tag[0] <= 'Z') return true;
  if (bindings && (tag in bindings)) return true;
  return false;
}

function getDirective(el, name) {
  return (el.props || []).find((p) => p.type === NT_DIRECTIVE && p.name === name) || null;
}

function getKeyExpr(el) {
  const bind = (el.props || []).find(
    (p) => p.type === NT_DIRECTIVE && p.name === 'bind' && p.arg && p.arg.content === 'key'
  );
  if (bind && bind.exp) return bind.exp.content;
  const attr = (el.props || []).find((p) => p.type === NT_ATTRIBUTE && p.name === 'key');
  if (attr && attr.value) return JSON.stringify(attr.value.content);
  return null;
}

/**
 * Compile a Vue <template> AST into:
 *   - blueprints[]: Uint8Array (.astb)
 *   - mountCode: JS function body `(__hostEl, __s, __p, __ctx) => disposeFn`
 *   - stats: diagnostic report metrics
 */
export function compileVueTemplateToSlot(templateAst, bindings, filename = 'Component.vue') {
  const blueprints = []; // { id, name, bytes, slotCount, nodeCount }
  let nextActionId = 1;
  const stats = {
    file: filename,
    framework: 'vue',
    blueprints: 0,
    totalNodes: 0,
    staticNodes: 0,
    dynamicSlots: 0,
    lists: 0,
    branches: 0,
    actions: 0,
    escapeHatches: [],
    bailouts: [],
  };

  function registerBp(builder) {
    const bytes = builder.encode();
    const st = builder.stats();
    const idx = blueprints.length;
    blueprints.push({ idx, name: st.name, bytes, slotCount: st.slotCount, nodeCount: st.nodeCount });
    stats.blueprints++;
    stats.totalNodes += st.nodeCount;
    stats.staticNodes += st.staticNodes;
    stats.dynamicSlots += st.slotCount;
    return idx;
  }

  /**
   * Compile a subtree rooted at `el` (or a single element) into its own Blueprint + mount/update generator.
   * Returns { bpIdx, slotCount, emitSetup(baseExpr, scopeExpr, localVars, isRowItem) -> string }
   */
  let uidCounter = 0;

  function compileRegion(rootEl, regionName, inheritedLocals) {
    const bp = new BlueprintBuilder(regionName);
    const ops = []; // deferred codegen records referencing local slot offsets inside `bp`

    function walkElement(el, parentIdx, inSvg, locals) {
      const tag = el.tag;
      const line = el.loc?.start?.line;

      // Component Escape Hatch (e.g. <HistoryVirtualList :entries="..." @brew="..." />)
      if (isComponentTag(tag, bindings)) {
        const hostIdx = bp.addElement('div', parentIdx, { attrs: [['style', 'display:contents']] });
        const slotOff = bp.exportSlot(hostIdx);
        const propEntries = [];
        for (const p of el.props || []) {
          if (p.type === NT_ATTRIBUTE) {
            propEntries.push(`${JSON.stringify(p.name)}: ${JSON.stringify(p.value ? p.value.content : '')}`);
          } else if (p.type === NT_DIRECTIVE && p.name === 'bind' && p.arg && p.exp) {
            const rw = rewriteVueExpr(p.exp.content, bindings, locals);
            propEntries.push(`${JSON.stringify(p.arg.content)}: (${rw})`);
          } else if (p.type === NT_DIRECTIVE && p.name === 'on' && p.arg && p.exp) {
            const evName = 'on' + p.arg.content[0].toUpperCase() + p.arg.content.slice(1);
            const evLocals = new Set(locals);
            evLocals.add('$event');
            const rw = rewriteVueExpr(p.exp.content, bindings, evLocals);
            propEntries.push(`${JSON.stringify(evName)}: ($event) => { ${rw}; }`);
          }
        }
        const compExpr = resolveId(tag, bindings, locals);
        stats.escapeHatches.push({ line, reason: `Child component <${tag}> mounted via Escape Hatch` });
        ops.push({ kind: 'escape-component', slotOff, compExpr, propsCode: `{ ${propEntries.join(', ')} }` });
        return hostIdx;
      }

      const isSvg = inSvg || tag === 'svg' || SVG_TAGS.has(tag);
      let staticClass = null;
      let staticStyle = null;
      const staticAttrs = [];
      const dynBindings = [];
      const events = [];
      let refName = null;

      for (const p of el.props || []) {
        if (p.type === NT_ATTRIBUTE) {
          if (p.name === 'class') staticClass = p.value ? p.value.content : '';
          else if (p.name === 'style') staticStyle = p.value ? p.value.content : '';
          else if (p.name === 'ref') refName = p.value ? p.value.content : null;
          else if (p.name === 'key') { /* skip */ }
          else staticAttrs.push([p.name, p.value ? p.value.content : '']);
        } else if (p.type === NT_DIRECTIVE) {
          if (p.name === 'for' || p.name === 'if' || p.name === 'else-if' || p.name === 'else') continue;
          if (p.name === 'bind') {
            if (!p.arg || !p.exp) continue;
            const attrName = p.arg.content;
            if (attrName === 'key') continue;
            const rw = rewriteVueExpr(p.exp.content, bindings, locals);
            dynBindings.push({ name: attrName, expr: rw });
          } else if (p.name === 'on') {
            if (!p.arg || !p.exp) continue;
            const evName = p.arg.content;
            const mask = EVENT_NAME_TO_MASK[evName] || 0;
            const evLocals = new Set(locals);
            evLocals.add('$event');
            const rawExp = p.exp.content.trim();
            // Detect whether expression is a bare function reference vs statement
            const isIdent = /^[A-Za-z_$][\w$.]*$/.test(rawExp);
            const rw = rewriteVueExpr(rawExp, bindings, evLocals);
            const body = isIdent ? `(${rw})($event)` : rw;
            events.push({ evName, mask, body, line });
          } else if (p.name === 'show' && p.exp) {
            const rw = rewriteVueExpr(p.exp.content, bindings, locals);
            dynBindings.push({ name: '__v_show', expr: rw });
          } else if (p.name === 'model' && p.exp) {
            const rw = rewriteVueExpr(p.exp.content, bindings, locals);
            dynBindings.push({ name: 'value', expr: rw });
          }
        }
      }

      const hasDynClass = dynBindings.some((b) => b.name === 'class');
      const hasDynStyle = dynBindings.some((b) => b.name === 'style');
      if (staticStyle && !hasDynStyle) staticAttrs.push(['style', staticStyle]);

      const nodeIdx = bp.addElement(tag, parentIdx, {
        svg: isSvg,
        cls: hasDynClass ? (staticClass ?? '') : staticClass,
        attrs: staticAttrs,
      });

      if (refName) {
        const slotOff = bp.exportSlot(nodeIdx);
        stats.escapeHatches.push({ line, reason: `Template ref="${refName}" uses getNode() Escape Hatch` });
        ops.push({ kind: 'ref', slotOff, refName });
      }

      for (const b of dynBindings) {
        const slotOff = bp.exportSlot(nodeIdx);
        if (b.name === 'class') ops.push({ kind: 'class', slotOff, staticClass: staticClass ?? '', expr: b.expr });
        else if (b.name === 'style') ops.push({ kind: 'style', slotOff, staticStyle: staticStyle ?? '', expr: b.expr });
        else if (b.name === '__v_show') ops.push({ kind: 'visible', slotOff, expr: b.expr });
        else if (b.name === 'value' && (tag === 'input' || tag === 'textarea')) ops.push({ kind: 'ctrl-val', slotOff, expr: b.expr });
        else ops.push({ kind: 'attr', slotOff, attrName: b.name, expr: b.expr });
      }

      for (const ev of events) {
        if (ev.mask) {
          const aid = nextActionId++;
          const slotOff = bp.setAction(nodeIdx, ev.mask, aid);
          stats.actions++;
          ops.push({ kind: 'action', slotOff, aid, body: ev.body });
        } else {
          // Non-kernel event (e.g. wheel/submit/focus): attach via Escape Hatch
          const slotOff = bp.exportSlot(nodeIdx);
          stats.escapeHatches.push({ line: ev.line, reason: `Event @${ev.evName} attached via getNode() Escape Hatch` });
          ops.push({ kind: 'dom-event', slotOff, evName: ev.evName, body: ev.body });
        }
      }

      walkChildren(el.children || [], nodeIdx, isSvg, locals);
      return nodeIdx;
    }

    function walkChildren(children, parentIdx, inSvg, locals) {
      // Group consecutive text/interpolation siblings cleanly, and group v-if / v-else-if / v-else chains
      let i = 0;
      while (i < children.length) {
        const ch = children[i];
        if (ch.type === NT_COMMENT) { i++; continue; }

        // Handle text + interpolation runs
        if (ch.type === NT_TEXT || ch.type === NT_INTERPOLATION) {
          const parts = [];
          let hasInterp = false;
          while (i < children.length && (children[i].type === NT_TEXT || children[i].type === NT_INTERPOLATION)) {
            const c = children[i];
            if (c.type === NT_TEXT) {
              parts.push({ dyn: false, text: c.content });
            } else {
              hasInterp = true;
              parts.push({ dyn: true, expr: rewriteVueExpr(c.content.content, bindings, locals) });
            }
            i++;
          }
          if (!hasInterp) {
            const combined = parts.map((p) => p.text).join('');
            if (combined.trim().length > 0 || children.length === 1) {
              bp.addText(combined, parentIdx);
            }
          } else {
            const txtIdx = bp.addText('', parentIdx);
            const slotOff = bp.exportSlot(txtIdx);
            const exprParts = parts.map((p) => (p.dyn ? `(${p.expr})` : JSON.stringify(p.text)));
            const fullExpr = exprParts.length === 1 ? exprParts[0] : `'' + ${exprParts.join(' + ')}`;
            ops.push({ kind: 'text', slotOff, expr: fullExpr });
          }
          continue;
        }

        if (ch.type === NT_ELEMENT) {
          const vFor = getDirective(ch, 'for');
          if (vFor && vFor.exp) {
            const parsed = parseVFor(vFor.exp.content);
            if (parsed) {
              stats.lists++;
              const listSlotOff = bp.exportSlot(parentIdx);
              const rowLocals = new Set(locals);
              rowLocals.add(parsed.itemVar);
              rowLocals.add(parsed.idxVar);
              const sourceRw = rewriteVueExpr(parsed.sourceExpr, bindings, locals);
              const keyRaw = getKeyExpr(ch);
              const keyRw = keyRaw ? rewriteVueExpr(keyRaw, bindings, rowLocals) : parsed.idxVar;
              const rowRegion = compileRegion(ch, `${regionName}_row${stats.lists}`, rowLocals);
              ops.push({
                kind: 'list',
                listSlotOff,
                sourceExpr: sourceRw,
                itemVar: parsed.itemVar,
                idxVar: parsed.idxVar,
                keyExpr: keyRw,
                rowRegion,
              });
              i++;
              continue;
            }
          }

          const vIf = getDirective(ch, 'if');
          if (vIf && vIf.exp) {
            stats.branches++;
            const parentSlotOff = bp.exportSlot(parentIdx);
            const anchorIdx = bp.addComment('if', parentIdx);
            const anchorSlotOff = bp.exportSlot(anchorIdx);
            const chain = [];
            chain.push({
              condExpr: rewriteVueExpr(vIf.exp.content, bindings, locals),
              region: compileRegion(ch, `${regionName}_br${stats.branches}_0`, locals),
            });
            i++;
            while (i < children.length) {
              const nxt = children[i];
              if (nxt.type === NT_TEXT && !nxt.content.trim()) { i++; continue; }
              if (nxt.type === NT_COMMENT) { i++; continue; }
              if (nxt.type === NT_ELEMENT) {
                const vElseIf = getDirective(nxt, 'else-if');
                const vElse = getDirective(nxt, 'else');
                if (vElseIf && vElseIf.exp) {
                  chain.push({
                    condExpr: rewriteVueExpr(vElseIf.exp.content, bindings, locals),
                    region: compileRegion(nxt, `${regionName}_br${stats.branches}_${chain.length}`, locals),
                  });
                  i++;
                  continue;
                }
                if (vElse) {
                  chain.push({
                    condExpr: null,
                    region: compileRegion(nxt, `${regionName}_br${stats.branches}_${chain.length}`, locals),
                  });
                  i++;
                  break;
                }
              }
              break;
            }
            ops.push({ kind: 'branch', parentSlotOff, anchorSlotOff, chain });
            continue;
          }

          walkElement(ch, parentIdx, inSvg, locals);
          i++;
          continue;
        }

        i++;
      }
    }

    // Ensure root node of blueprint is always exported at slot offset 0 so destroyInstance works cleanly
    const rootNodeIdx = walkElement(rootEl, null, false, inheritedLocals);
    bp.exportSlot(rootNodeIdx);

    const bpIdx = registerBp(bp);
    const slotCount = bp.slots.length;

    /**
     * Emit JS code that attaches/updates all dynamic bindings inside this region.
     * - When `reactive === true` (top-level or branch mount): wraps each binding in a fine-grained `scope.watchEffect(...)`
     * - When `reactive === false` (inside `syncList` row update): runs directly inside the list's reactive effect!
     */
    function emitBindings(baseVar, scopeVar, reactive) {
      const lines = [];
      const wrap = (body) => (reactive ? `${scopeVar}.watchEffect(() => { ${body} });` : body);

      for (const op of ops) {
        const sid = `${baseVar} + ${op.slotOff}`;
        switch (op.kind) {
        case 'ref':
          lines.push(`if (__s.${op.refName}) { __s.${op.refName}.value = __rt.getNode(${sid}); ${scopeVar}.onCleanup(() => { if (__s.${op.refName}) __s.${op.refName}.value = null; }); }`);
          break;
        case 'text':
          lines.push(wrap(`__rt.setText(${sid}, ${op.expr});`));
          break;
        case 'class':
          lines.push(wrap(`__rt.setClass(${sid}, ${JSON.stringify(op.staticClass)}, ${op.expr});`));
          break;
        case 'style':
          lines.push(wrap(`__rt.setStyle(${sid}, ${op.expr}, ${JSON.stringify(op.staticStyle)});`));
          break;
        case 'visible':
          lines.push(wrap(`__rt.setVisible(${sid}, ${op.expr});`));
          break;
        case 'ctrl-val':
          lines.push(wrap(`__rt.setCtrlVal(${sid}, ${op.expr});`));
          break;
        case 'attr':
          lines.push(wrap(`__rt.setAttr(${sid}, ${JSON.stringify(op.attrName)}, ${op.expr});`));
          break;
        case 'action':
          lines.push(`{ const __sid = ${sid}; __rt.bindSlotAction(__sid, (__x, __y) => { const $event = { clientX: __x, clientY: __y, pageX: __x, pageY: __y, get currentTarget() { return __rt.getNode(__sid); }, get target() { return __rt.getNode(__sid); }, preventDefault(){}, stopPropagation(){} }; ${op.body}; }); }`);
          break;
        case 'dom-event':
          lines.push(`{ const __el = __rt.getNode(${sid}); if (__el) { const __h = ($event) => { ${op.body}; }; __el.addEventListener(${JSON.stringify(op.evName)}, __h); ${scopeVar}.onCleanup(() => __el.removeEventListener(${JSON.stringify(op.evName)}, __h)); } }`);
          break;
        case 'escape-component':
          lines.push(`__mountEscape(__rt, ${scopeVar}, ${sid}, ${op.compExpr}, () => (${op.propsCode}), ${reactive ? 'true' : 'false'});`);
          break;
        case 'list': {
          const lid = ++uidCounter;
          const rBaseVar = `__rBase_${lid}`;
          const rNewVar = `__rNew_${lid}`;
          const rowInner = op.rowRegion.emitBindings(rBaseVar, scopeVar, false);
          const body = `__rt.syncList(${baseVar} + ${op.listSlotOff}, __bps[${op.rowRegion.bpIdx}], ${op.rowRegion.slotCount}, ${op.sourceExpr}, (${op.itemVar}, ${op.idxVar}) => (${op.keyExpr}), (${op.itemVar}, ${op.idxVar}, ${rBaseVar}, ${rNewVar}) => {\n${rowInner}\n});`;
          lines.push(wrap(body));
          break;
        }
        case 'branch': {
          const bid = ++uidCounter;
          const bBaseVar = `__bBase_${bid}`;
          const bScopeVar = `__bScope_${bid}`;
          const brIdVar = `__brId_${bid}`;
          const brBpsVar = `__brBps_${bid}`;
          const curIdxVar = `__curIdx_${bid}`;
          const nextIdxVar = `__nextIdx_${bid}`;
          const condLines = [];
          for (let ci = 0; ci < op.chain.length; ci++) {
            const c = op.chain[ci];
            if (c.condExpr != null) {
              condLines.push(`${ci === 0 ? 'if' : 'else if'} (${c.condExpr}) ${nextIdxVar} = ${ci};`);
            } else {
              condLines.push(`else ${nextIdxVar} = ${ci};`);
            }
          }
          const bpIdsExpr = `[${op.chain.map((c) => `__bps[${c.region.bpIdx}]`).join(', ')}]`;
          const bpScExpr = `[${op.chain.map((c) => c.region.slotCount).join(', ')}]`;
          const branchCases = op.chain.map((c, ci) => {
            if (reactive) {
              const inner = c.region.emitBindings(bBaseVar, bScopeVar, true);
              return `if (${nextIdxVar} === ${ci}) {\n${inner}\n}`;
            } else {
              const inner = c.region.emitBindings(bBaseVar, scopeVar, false);
              return `if (${nextIdxVar} === ${ci}) {\n${inner}\n}`;
            }
          }).join('\n');

          if (reactive) {
            const curBaseVar = `__curBase_${bid}`;
            lines.push(`{
  const ${brIdVar} = __rt.allocBranchId();
  const ${brBpsVar} = ${bpIdsExpr};
  const __brSc_${bid} = ${bpScExpr};
  let ${curIdxVar} = -1, ${curBaseVar} = 0, ${bScopeVar} = null;
  ${scopeVar}.onCleanup(() => { if (${bScopeVar}) { ${bScopeVar}.dispose(); ${bScopeVar} = null; } if (${curIdxVar} >= 0 && ${curBaseVar}) { __rt.clearSlotMemo(${curBaseVar}, __brSc_${bid}[${curIdxVar}]); ${curBaseVar} = 0; } });
  ${scopeVar}.watchEffect(() => {
    let ${nextIdxVar} = -1;
    ${condLines.join('\n    ')}
    if (${nextIdxVar} !== ${curIdxVar}) {
      if (${bScopeVar}) { ${bScopeVar}.dispose(); ${bScopeVar} = null; }
      if (${curIdxVar} >= 0 && ${curBaseVar}) { __rt.clearSlotMemo(${curBaseVar}, __brSc_${bid}[${curIdxVar}]); }
      const ${bBaseVar} = __rt.switchBranch(${brIdVar}, ${baseVar} + ${op.parentSlotOff}, ${baseVar} + ${op.anchorSlotOff}, ${nextIdxVar} >= 0 ? ${brBpsVar}[${nextIdxVar}] : 0, ${BranchMode.DISPOSE});
      ${curIdxVar} = ${nextIdxVar};
      ${curBaseVar} = ${bBaseVar};
      if (${nextIdxVar} >= 0) {
        ${bScopeVar} = __createScope();
        ${branchCases}
      }
    }
  });
}`);
          } else {
            const stVar = `__st_${bid}`;
            lines.push(`{
  let ${stVar} = __rowBranches.get(${baseVar} + ${op.anchorSlotOff});
  if (!${stVar}) { ${stVar} = { id: __rt.allocBranchId(), idx: -1, base: 0 }; __rowBranches.set(${baseVar} + ${op.anchorSlotOff}, ${stVar}); }
  const ${brBpsVar} = ${bpIdsExpr};
  const __brSc_${bid} = ${bpScExpr};
  let ${nextIdxVar} = -1;
  ${condLines.join('\n  ')}
  if (${nextIdxVar} !== ${stVar}.idx) {
    if (${stVar}.idx >= 0 && ${stVar}.base) __rt.clearSlotMemo(${stVar}.base, __brSc_${bid}[${stVar}.idx]);
    ${stVar}.base = __rt.switchBranch(${stVar}.id, ${baseVar} + ${op.parentSlotOff}, ${baseVar} + ${op.anchorSlotOff}, ${nextIdxVar} >= 0 ? ${brBpsVar}[${nextIdxVar}] : 0, ${BranchMode.DISPOSE});
    ${stVar}.idx = ${nextIdxVar};
  }
  if (${nextIdxVar} >= 0) {
    const ${bBaseVar} = ${stVar}.base;
    ${branchCases}
  }
}`);
          }
          break;
        }
        }
      }
      return lines.join('\n');
    }

    return { bpIdx, slotCount, emitBindings };
  }

  // Find root element(s) of <template>
  const rootEls = (templateAst.children || []).filter((c) => c.type === NT_ELEMENT);
  if (rootEls.length !== 1) {
    stats.bailouts.push({ line: 1, reason: `Multi-root or empty template (${rootEls.length} roots)` });
    return { bailedOut: true, stats };
  }

  const rootRegion = compileRegion(rootEls[0], 'root', new Set());
  const bpInitCode = blueprints.map((b, i) => `const __bpBytes_${i} = ${bytesToJsExpr(b.bytes)};`).join('\n');
  const bpDefineCode = `const __bps = [${blueprints.map((_, i) => `__rt.defineBlueprint(__bpBytes_${i})`).join(', ')}];`;
  const rootMountBody = rootRegion.emitBindings('__rootBase', '__scope', true);

  const code = `
${bpInitCode}
function __mountSlot(__hostEl, __s, __p, __ctx) {
  const __rt = __getSlotRt();
  const __bpsCache = __mountSlot.__bps || (__mountSlot.__bps = (${bpDefineCode.replace(/^const __bps = /, '').replace(/;$/, '')}));
  const __bps = __bpsCache;
  const __hostSlot = __rt.mountRoot(__hostEl);
  const __rootBase = __rt.instantiate(__bps[${rootRegion.bpIdx}], __hostSlot, 0);
  const __scope = __createScope();
  const __rowBranches = new Map();
  ${rootMountBody}
  __rt.flush();
  return () => {
    __scope.dispose();
    __rt.destroyInstance(__bps[${rootRegion.bpIdx}], __rootBase, ${rootRegion.slotCount});
    __rt.flush();
  };
}
`;

  return { bailedOut: false, code, blueprints, stats };
}
