// Aster @asteros/plugin-react — TypeScript AST JSX -> Unified Slot IR (.astb SlotBlocks)
import ts from 'typescript';
import { ActionMask, StyleProp } from '@asteros/kernel-abi';
import { BlueprintBuilder, SVG_TAGS, bytesToJsExpr } from '@asteros/compiler-core';

function camelToKebab(name) {
  if (name.startsWith('--')) return name;
  return name.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

function isStaticPropExpr(expr) {
  if (!expr) return false;
  if (ts.isParenthesizedExpression(expr)) return isStaticPropExpr(expr.expression);
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) || ts.isNumericLiteral(expr)) return true;
  if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword || expr.kind === ts.SyntaxKind.NullKeyword) return true;
  if (ts.isPrefixUnaryExpression(expr) && (expr.operator === ts.SyntaxKind.MinusToken || expr.operator === ts.SyntaxKind.PlusToken)) {
    return ts.isNumericLiteral(expr.operand);
  }
  return false;
}

/**
 * Match template literal like `translateX(${expr}px)` / `translateY(${expr}px)` / `scale(${expr})` / `${expr}px`.
 */
function matchSingleSpanTemplate(expr, prefix, suffix) {
  if (!ts.isTemplateExpression(expr) || expr.templateSpans.length !== 1) return null;
  if (expr.head.text !== prefix) return null;
  const sp = expr.templateSpans[0];
  if (sp.literal.text !== suffix) return null;
  return sp.expression;
}

/**
 * Match `'base' + (cond ? ' tok' : '')` or `'base' + (cond ? ' a' : ' b')`.
 */
function matchConditionalClassExpr(expr) {
  if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null;
  if (!ts.isStringLiteral(expr.left)) return null;
  const baseCls = expr.left.text.trim();
  let rhs = expr.right;
  while (ts.isParenthesizedExpression(rhs)) rhs = rhs.expression;
  if (!ts.isConditionalExpression(rhs)) return null;
  if (!ts.isStringLiteral(rhs.whenTrue) || !ts.isStringLiteral(rhs.whenFalse)) return null;
  const t = rhs.whenTrue.text.trim();
  const f = rhs.whenFalse.text.trim();
  // Single toggle token (no spaces inside token)
  if (t && !f && !/\s/.test(t)) {
    return { kind: 'toggle', baseCls, token: t, cond: rhs.condition, invert: false };
  }
  if (!t && f && !/\s/.test(f)) {
    return { kind: 'toggle', baseCls, token: f, cond: rhs.condition, invert: true };
  }
  if (t && f) {
    return { kind: 'pair', baseCls, trueCls: baseCls ? `${baseCls} ${t}` : t, falseCls: baseCls ? `${baseCls} ${f}` : f, cond: rhs.condition };
  }
  return null;
}

const STYLE_F32_PX_PROPS = {
  width: StyleProp.WIDTH_PX,
  height: StyleProp.HEIGHT_PX,
  left: StyleProp.LEFT_PX,
  top: StyleProp.TOP_PX,
};

const REACT_EVENT_MAP = {
  onClick: ActionMask.CLICK,
  onPointerDown: ActionMask.POINTER_DOWN,
  onPointerMove: ActionMask.POINTER_MOVE,
  onPointerUp: ActionMask.POINTER_UP,
  onInput: ActionMask.INPUT,
  onChange: ActionMask.CHANGE,
  onKeyDown: ActionMask.KEY_DOWN,
};

const REACT_ATTR_MAP = {
  className: 'class',
  htmlFor: 'for',
  tabIndex: 'tabindex',
  readOnly: 'readonly',
  autoFocus: 'autofocus',
  autoComplete: 'autocomplete',
  maxLength: 'maxlength',
  minLength: 'minlength',
  colSpan: 'colspan',
  rowSpan: 'rowspan',
  spellCheck: 'spellcheck',
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeDashoffset: 'stroke-dashoffset',
  strokeOpacity: 'stroke-opacity',
  strokeMiterlimit: 'stroke-miterlimit',
  fillOpacity: 'fill-opacity',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
  clipPath: 'clip-path',
  stopColor: 'stop-color',
  stopOpacity: 'stop-opacity',
  textAnchor: 'text-anchor',
  dominantBaseline: 'dominant-baseline',
  fontFamily: 'font-family',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  letterSpacing: 'letter-spacing',
  pointerEvents: 'pointer-events',
  vectorEffect: 'vector-effect',
  xlinkHref: 'href',
};

const HTML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  nbsp: '\u00A0', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201D', ldquo: '\u201C',
  mdash: '\u2014', ndash: '\u2013', middot: '\u00B7', times: '\u00D7', deg: '\u00B0',
  lsaquo: '\u2039', rsaquo: '\u203A', hellip: '\u2026', copy: '\u00A9',
};

function decodeEntities(str) {
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent[0] === '#') {
      const cp = ent[1] === 'x' || ent[1] === 'X' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return HTML_ENTITIES[ent] ?? m;
  });
}

function cleanJsxText(raw) {
  const decoded = decodeEntities(raw);
  // Standard JSX whitespace normalization
  const lines = decoded.split(/\r\n|\n|\r/);
  if (lines.length === 1) return decoded;
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i].replace(/\t/g, ' ');
    if (i > 0) line = line.replace(/^[ ]+/, '');
    if (i < lines.length - 1) line = line.replace(/[ ]+$/, '');
    if (line.length > 0) out.push(line);
  }
  return out.join(' ');
}

function isIntrinsicTag(tagName) {
  return /^[a-z]/.test(tagName);
}

function mapAttrName(reactName) {
  if (REACT_ATTR_MAP[reactName]) return REACT_ATTR_MAP[reactName];
  return reactName;
}

/**
 * Determine if an expression inside JSX children is statically guaranteed to produce text/primitive
 * (not a JSX element, array of elements, or component call), so it can be coalesced into a zero-wrapper TEXT slot.
 */
function isGuaranteedTextExpr(expr) {
  if (!expr) return false;
  if (ts.isParenthesizedExpression(expr)) return isGuaranteedTextExpr(expr.expression);
  if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr) || ts.isTemplateExpression(expr)) {
    return true;
  }
  if (ts.isBinaryExpression(expr)) {
    const op = expr.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.MinusToken ||
        op === ts.SyntaxKind.AsteriskToken || op === ts.SyntaxKind.SlashToken ||
        op === ts.SyntaxKind.PercentToken) {
      return true;
    }
  }
  if (ts.isConditionalExpression(expr)) {
    return isGuaranteedTextExpr(expr.whenTrue) && isGuaranteedTextExpr(expr.whenFalse);
  }
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
    const m = expr.expression.name.text;
    if (m === 'toFixed' || m === 'toString' || m === 'padStart' || m === 'padEnd' ||
        m === 'toUpperCase' || m === 'toLowerCase' || m === 'trim' || m === 'join') {
      return true;
    }
  }
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
    const fn = expr.expression.text;
    if (fn === 'String' || fn === 'Number' || fn === 'Math') return true;
  }
  return false;
}

function containsJsx(node) {
  let found = false;
  function walk(n) {
    if (found) return;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, walk);
  }
  walk(node);
  return found;
}

/**
 * Compile a TSX/JSX file into TypeScript/JS with embedded `.astb` SlotBlocks.
 */
export function compileJsxToSlot(source, filePath = 'App.tsx') {
  const isTs = /\.tsx?$/i.test(filePath);
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, isTs ? ts.ScriptKind.TSX : ts.ScriptKind.JSX);

  const stats = {
    file: filePath,
    framework: 'react',
    blueprints: 0,
    totalNodes: 0,
    staticNodes: 0,
    dynamicSlots: 0,
    lists: 0,
    branches: 0,
    actions: 0,
    escapeHatches: [],
    bailouts: [],
    warnings: [],
  };

  const blockDefs = [];
  const hoistedProps = [];
  let nextBlockId = 0;
  let nextHoistId = 0;
  let hasJsx = false;

  function lineOf(node) {
    return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  }

  function sliceNode(node) {
    return source.slice(node.getStart(sf), node.getEnd());
  }

  /**
   * Transform an arbitrary TS/JS expression (recursively replacing any nested JSX inside it).
   */
  function transformExpr(node) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) {
      return compileJsxNode(node);
    }
    if (!containsJsx(node)) return sliceNode(node);

    // Replace nested JSX sub-expressions within this node by source spans
    const baseStart = node.getStart(sf);
    const reps = [];
    function findNested(n) {
      if (n !== node && (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n))) {
        reps.push({ start: n.getStart(sf) - baseStart, end: n.getEnd() - baseStart, text: compileJsxNode(n) });
        return;
      }
      ts.forEachChild(n, findNested);
    }
    findNested(node);
    if (reps.length === 0) return sliceNode(node);
    reps.sort((a, b) => b.start - a.start);
    let out = sliceNode(node);
    for (const r of reps) {
      out = out.slice(0, r.start) + r.text + out.slice(r.end);
    }
    return out;
  }

  function compileJsxNode(jsxNode) {
    hasJsx = true;
    if (ts.isJsxFragment(jsxNode)) {
      const children = compileJsxChildrenAsArray(jsxNode.children);
      return `__frag(null, [${children.join(', ')}])`;
    }
    const opening = ts.isJsxElement(jsxNode) ? jsxNode.openingElement : jsxNode;
    const tagText = sliceNode(opening.tagName);
    if (tagText === 'React.Fragment' || tagText === 'Fragment') {
      let keyExpr = 'null';
      for (const attr of opening.attributes.properties) {
        if (ts.isJsxAttribute(attr) && attr.name.getText(sf) === 'key' && attr.initializer) {
          keyExpr = ts.isStringLiteral(attr.initializer)
            ? JSON.stringify(decodeEntities(attr.initializer.text))
            : (attr.initializer.expression ? transformExpr(attr.initializer.expression) : 'null');
        }
      }
      const children = ts.isJsxElement(jsxNode) ? compileJsxChildrenAsArray(jsxNode.children) : [];
      return `__frag(${keyExpr}, [${children.join(', ')}])`;
    }
    if (!isIntrinsicTag(tagText)) {
      return compileComponentCall(jsxNode, opening, tagText);
    }
    return compileIntrinsicBlock(jsxNode);
  }

  function compileJsxChildrenAsArray(children) {
    const out = [];
    for (const ch of children) {
      if (ts.isJsxText(ch)) {
        const cleaned = cleanJsxText(ch.text);
        if (cleaned.length > 0) out.push(JSON.stringify(cleaned));
      } else if (ts.isJsxExpression(ch)) {
        if (ch.expression) out.push(transformExpr(ch.expression));
      } else if (ts.isJsxElement(ch) || ts.isJsxSelfClosingElement(ch) || ts.isJsxFragment(ch)) {
        out.push(compileJsxNode(ch));
      }
    }
    return out;
  }

  function compileComponentCall(jsxNode, opening, tagText) {
    let keyExpr = 'null';
    const propParts = [];
    let hasSpread = false;
    let allStaticProps = true;
    const spreadParts = [];

    for (const attr of opening.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) {
        hasSpread = true;
        allStaticProps = false;
        spreadParts.push(`...(${transformExpr(attr.expression)})`);
        continue;
      }
      const name = attr.name.getText(sf);
      let valExpr = 'true';
      let propStatic = true;
      if (attr.initializer) {
        if (ts.isStringLiteral(attr.initializer)) {
          valExpr = JSON.stringify(decodeEntities(attr.initializer.text));
        } else if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
          propStatic = isStaticPropExpr(attr.initializer.expression);
          valExpr = transformExpr(attr.initializer.expression);
        }
      }
      if (name === 'key') {
        keyExpr = valExpr;
        continue;
      }
      if (!propStatic) allStaticProps = false;
      const keyLit = /^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name);
      const entry = `${keyLit}: ${valExpr}`;
      propParts.push(entry);
      spreadParts.push(entry);
    }

    if (ts.isJsxElement(jsxNode) && jsxNode.children.length > 0) {
      allStaticProps = false;
      const chExprs = compileJsxChildrenAsArray(jsxNode.children);
      if (chExprs.length === 1) {
        const entry = `children: ${chExprs[0]}`;
        propParts.push(entry);
        spreadParts.push(entry);
      } else if (chExprs.length > 1) {
        const entry = `children: [${chExprs.join(', ')}]`;
        propParts.push(entry);
        spreadParts.push(entry);
      }
    }

    const propsObj = `{ ${(hasSpread ? spreadParts : propParts).join(', ')} }`;
    if (allStaticProps && !hasSpread) {
      const hid = nextHoistId++;
      hoistedProps.push(`const __p_${hid} = ${propsObj};`);
      return `__cmp(${tagText}, ${keyExpr}, __p_${hid})`;
    }
    return `__cmp(${tagText}, ${keyExpr}, ${propsObj})`;
  }

  function compileIntrinsicBlock(rootJsx) {
    const blockIdx = nextBlockId++;
    const bp = new BlueprintBuilder(`blk_${blockIdx}`);
    const valExprs = []; // runtime values array entries
    const patchOps = []; // code lines inside patch(__rt, __base, __v, __pv, __inst)
    const childHoles = []; // [parentOff, anchorOff, exprCode]
    let rootKeyExpr = 'null';
    let nextActionId = 1;

    function addVal(exprCode) {
      const idx = valExprs.length;
      valExprs.push(exprCode);
      return idx;
    }

    function walkIntrinsic(jsxNode, parentIdx, inSvg, isRoot) {
      const opening = ts.isJsxElement(jsxNode) ? jsxNode.openingElement : jsxNode;
      const tag = sliceNode(opening.tagName);
      const isSvg = inSvg || tag === 'svg' || SVG_TAGS.has(tag);

      let staticClass = null;
      let dynClassExpr = null;
      let dynClassPlan = null;
      let staticStyle = null;
      let dynStyleExpr = null;
      let dynStyleOps = null;
      let refExpr = null;
      const staticAttrs = [];
      const dynAttrs = [];
      const slotEvents = [];
      const domEvents = [];
      const spreadExprs = [];

      for (const attr of opening.attributes.properties) {
        if (ts.isJsxSpreadAttribute(attr)) {
          spreadExprs.push(transformExpr(attr.expression));
          continue;
        }
        const rawName = attr.name.getText(sf);
        const line = lineOf(attr);

        if (rawName === 'key') {
          if (isRoot && attr.initializer) {
            if (ts.isStringLiteral(attr.initializer)) rootKeyExpr = JSON.stringify(attr.initializer.text);
            else if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
              rootKeyExpr = transformExpr(attr.initializer.expression);
            }
          }
          continue;
        }

        if (rawName === 'ref') {
          if (attr.initializer && ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
            refExpr = transformExpr(attr.initializer.expression);
            stats.escapeHatches.push({ line, reason: `ref={...} on <${tag}> uses getNode() Escape Hatch` });
          }
          continue;
        }

        // Static string literal attribute
        if (!attr.initializer) {
          const mapped = mapAttrName(rawName);
          staticAttrs.push([mapped, '']);
          continue;
        }
        if (ts.isStringLiteral(attr.initializer)) {
          const val = decodeEntities(attr.initializer.text);
          if (rawName === 'className' || rawName === 'class') {
            staticClass = val;
          } else if (rawName === 'style') {
            staticStyle = val;
          } else {
            staticAttrs.push([mapAttrName(rawName), val]);
          }
          continue;
        }

        if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
          const expr = attr.initializer.expression;
          // Constant numeric/string/false literal inside {...} -> bake statically or omit!
          if (expr.kind === ts.SyntaxKind.FalseKeyword && rawName !== 'style' && rawName !== 'className' && !rawName.startsWith('on') && !rawName.startsWith('aria-')) {
            continue;
          }
          if ((ts.isNumericLiteral(expr) || ts.isStringLiteral(expr)) && rawName !== 'style' && rawName !== 'className' && !rawName.startsWith('on')) {
            staticAttrs.push([mapAttrName(rawName), String(expr.text)]);
            continue;
          }
          if (rawName === 'className' || rawName === 'class') {
            const matched = matchConditionalClassExpr(expr);
            if (matched && !staticClass) {
              if (matched.kind === 'toggle') {
                staticClass = matched.baseCls;
                dynClassPlan = { kind: 'toggle', token: matched.token, condCode: `!!(${transformExpr(matched.cond)})`, invert: matched.invert };
              } else {
                dynClassPlan = { kind: 'pair', trueCls: matched.trueCls, falseCls: matched.falseCls, condCode: `!!(${transformExpr(matched.cond)})` };
              }
            } else {
              dynClassExpr = transformExpr(expr);
            }
          } else if (rawName === 'style') {
            let lowered = null;
            if (ts.isObjectLiteralExpression(expr) && !staticStyle && expr.properties.every((p) => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)))) {
              lowered = [];
              for (const prop of expr.properties) {
                const rawKey = ts.isIdentifier(prop.name) ? prop.name.text : prop.name.text;
                const valNode = prop.initializer;
                if (rawKey === 'transform') {
                  const tx = matchSingleSpanTemplate(valNode, 'translateX(', 'px)');
                  const ty = !tx ? matchSingleSpanTemplate(valNode, 'translateY(', 'px)') : null;
                  const sc = !tx && !ty ? matchSingleSpanTemplate(valNode, 'scale(', ')') : null;
                  if (tx) { lowered.push({ kind: 'f32', propId: StyleProp.TRANSLATE_X, code: transformExpr(tx) }); continue; }
                  if (ty) { lowered.push({ kind: 'f32', propId: StyleProp.TRANSLATE_Y, code: transformExpr(ty) }); continue; }
                  if (sc) { lowered.push({ kind: 'f32', propId: StyleProp.SCALE, code: transformExpr(sc) }); continue; }
                } else if (rawKey === 'opacity') {
                  lowered.push({ kind: 'f32', propId: StyleProp.OPACITY, code: transformExpr(valNode) });
                  continue;
                } else if (rawKey in STYLE_F32_PX_PROPS) {
                  const pxExpr = matchSingleSpanTemplate(valNode, '', 'px');
                  if (pxExpr) {
                    lowered.push({ kind: 'f32', propId: STYLE_F32_PX_PROPS[rawKey], code: transformExpr(pxExpr) });
                    continue;
                  }
                  if (ts.isNumericLiteral(valNode)) {
                    lowered.push({ kind: 'f32', propId: STYLE_F32_PX_PROPS[rawKey], code: valNode.text });
                    continue;
                  }
                }
                lowered.push({ kind: 'prop', key: camelToKebab(rawKey), code: transformExpr(valNode) });
              }
            }
            if (lowered && lowered.length > 0) {
              dynStyleOps = lowered;
            } else {
              dynStyleExpr = transformExpr(expr);
            }
          } else if (rawName.startsWith('on') && rawName.length > 2 && rawName[2] === rawName[2].toUpperCase()) {
            const exprCode = transformExpr(expr);
            const mask = REACT_EVENT_MAP[rawName] || 0;
            if (mask) {
              slotEvents.push({ mask, exprCode });
            } else {
              const evName = rawName.slice(2).toLowerCase();
              stats.escapeHatches.push({ line, reason: `${rawName} on <${tag}> attached via getNode() Escape Hatch` });
              domEvents.push({ evName, exprCode });
            }
          } else {
            const exprCode = transformExpr(expr);
            dynAttrs.push({ name: mapAttrName(rawName), exprCode, isCtrlVal: rawName === 'value' && (tag === 'input' || tag === 'textarea') });
          }
        }
      }

      if (staticStyle && !dynStyleExpr && !dynStyleOps) staticAttrs.push(['style', staticStyle]);
      const nodeIdx = bp.addElement(tag, parentIdx, {
        svg: isSvg,
        cls: dynClassExpr != null ? '' : staticClass,
        attrs: staticAttrs,
      });

      if (isRoot) bp.exportSlot(nodeIdx); // Always export root at slot 0 for destroyInstance

      if (refExpr != null) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(refExpr);
        patchOps.push(`if (!__pv && __v[${vi}]) __bindRef(__rt, __base + ${slotOff}, __v[${vi}], __inst.cleanups);`);
      }

      if (dynClassPlan != null) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(dynClassPlan.condCode);
        if (dynClassPlan.kind === 'toggle') {
          const arg = dynClassPlan.invert ? `!__v[${vi}]` : `__v[${vi}]`;
          patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.toggleClass(__base + ${slotOff}, ${JSON.stringify(dynClassPlan.token)}, ${arg});`);
        } else {
          patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setClass(__base + ${slotOff}, '', __v[${vi}] ? ${JSON.stringify(dynClassPlan.trueCls)} : ${JSON.stringify(dynClassPlan.falseCls)});`);
        }
      } else if (dynClassExpr != null) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(dynClassExpr);
        patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setClass(__base + ${slotOff}, ${JSON.stringify(staticClass ?? '')}, __v[${vi}]);`);
      }

      if (dynStyleOps != null) {
        const slotOff = bp.exportSlot(nodeIdx);
        for (const sop of dynStyleOps) {
          const vi = addVal(sop.code);
          if (sop.kind === 'f32') {
            patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setStyleF32(__base + ${slotOff}, ${sop.propId}, __v[${vi}]);`);
          } else {
            patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setStyleProp(__base + ${slotOff}, ${JSON.stringify(sop.key)}, __v[${vi}]);`);
          }
        }
      } else if (dynStyleExpr != null) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(dynStyleExpr);
        patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setStyle(__base + ${slotOff}, __normStyle(__v[${vi}]), ${JSON.stringify(staticStyle ?? '')});`);
      }

      for (const da of dynAttrs) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(da.exprCode);
        if (da.isCtrlVal) {
          patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setCtrlVal(__base + ${slotOff}, __v[${vi}]);`);
        } else {
          patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setAttr(__base + ${slotOff}, ${JSON.stringify(da.name)}, __v[${vi}]);`);
        }
      }

      for (const se of slotEvents) {
        const aid = nextActionId++;
        const slotOff = bp.setAction(nodeIdx, se.mask, aid);
        stats.actions++;
        const vi = addVal(se.exprCode);
        patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.bindReactAction(__base + ${slotOff}, __v[${vi}]);`);
      }

      for (const de of domEvents) {
        const slotOff = bp.exportSlot(nodeIdx);
        const vi = addVal(de.exprCode);
        patchOps.push(`if (!__inst.domEvents) __inst.domEvents = {}; __inst.domEvents[${JSON.stringify(de.evName + '_' + slotOff)}] = __bindDomEv(__rt, __base + ${slotOff}, ${JSON.stringify(de.evName)}, __v[${vi}], __inst.cleanups, __inst.domEvents[${JSON.stringify(de.evName + '_' + slotOff)}]);`);
      }

      if (spreadExprs.length > 0) {
        const slotOff = bp.exportSlot(nodeIdx);
        for (const sp of spreadExprs) {
          const vi = addVal(sp);
          patchOps.push(`if (__v[${vi}]) { for (const __k in __v[${vi}]) { if (__k !== 'children' && __k !== 'key') __rt.setAttr(__base + ${slotOff}, __k === 'className' ? 'class' : __k, __v[${vi}][__k]); } }`);
        }
      }

      // Walk children of this intrinsic element
      if (ts.isJsxElement(jsxNode)) {
        const rawChildren = jsxNode.children;
        // Filter out whitespace-only JsxText and empty JsxExpression (comments {/* ... */})
        const items = [];
        for (const ch of rawChildren) {
          if (ts.isJsxText(ch)) {
            const cleaned = cleanJsxText(ch.text);
            if (cleaned.length > 0) items.push({ kind: 'text', text: cleaned });
          } else if (ts.isJsxExpression(ch)) {
            if (!ch.expression) continue; // JSX comment
            items.push({ kind: 'expr', expr: ch.expression });
          } else if (ts.isJsxElement(ch) || ts.isJsxSelfClosingElement(ch)) {
            const chOpen = ts.isJsxElement(ch) ? ch.openingElement : ch;
            const chTag = sliceNode(chOpen.tagName);
            if (isIntrinsicTag(chTag)) {
              items.push({ kind: 'intrinsic', node: ch });
            } else {
              items.push({ kind: 'comp', node: ch });
            }
          } else if (ts.isJsxFragment(ch)) {
            items.push({ kind: 'comp', node: ch });
          }
        }

        // Check if ALL children are text + simple non-JSX expressions (e.g. `<h2>{name}'s Recipes</h2>` or `<small>{a} · {b} ml</small>`)
        const hasStaticText = items.some((it) => it.kind === 'text');
        const allTextLike = items.length > 0 && items.every((it) =>
          it.kind === 'text' || (it.kind === 'expr' && (isGuaranteedTextExpr(it.expr) || (hasStaticText && !containsJsx(it.expr))))
        );

        if (allTextLike) {
          const hasDyn = items.some((it) => it.kind === 'expr');
          if (!hasDyn) {
            bp.addText(items.map((it) => it.text).join(''), nodeIdx);
          } else {
            const txtIdx = bp.addText('', nodeIdx);
            const slotOff = bp.exportSlot(txtIdx);
            const parts = items.map((it) => (it.kind === 'text' ? JSON.stringify(it.text) : `(${transformExpr(it.expr)})`));
            const combined = parts.length === 1 ? parts[0] : `'' + ${parts.join(' + ')}`;
            const vi = addVal(combined);
            patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setText(__base + ${slotOff}, __v[${vi}]);`);
          }
          return nodeIdx;
        }

        // General children walk: intrinsic elements fold directly into blueprint; dynamic holes/components attach via parentSlot (+ anchor comment if trailing siblings exist)
        for (let ci = 0; ci < items.length; ci++) {
          const it = items[ci];
          const hasTrailing = ci < items.length - 1;
          if (it.kind === 'text') {
            bp.addText(it.text, nodeIdx);
          } else if (it.kind === 'intrinsic') {
            walkIntrinsic(it.node, nodeIdx, isSvg, false);
          } else if (it.kind === 'expr' && isGuaranteedTextExpr(it.expr)) {
            const txtIdx = bp.addText('', nodeIdx);
            const slotOff = bp.exportSlot(txtIdx);
            const vi = addVal(transformExpr(it.expr));
            patchOps.push(`if (!__pv || __v[${vi}] !== __pv[${vi}]) __rt.setText(__base + ${slotOff}, __v[${vi}]);`);
          } else {
            const parentSlotOff = bp.exportSlot(nodeIdx);
            let anchorSlotOff = -1;
            if (hasTrailing) {
              const ancIdx = bp.addComment('h', nodeIdx);
              anchorSlotOff = bp.exportSlot(ancIdx);
            }
            let code;
            if (it.kind === 'comp') {
              code = compileJsxNode(it.node);
            } else {
              // Track lists/branches in stats
              const ex = it.expr;
              if (ts.isCallExpression(ex) && ts.isPropertyAccessExpression(ex.expression) && ex.expression.name.text === 'map') {
                stats.lists++;
              } else if (ts.isConditionalExpression(ex) || (ts.isBinaryExpression(ex) && ex.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)) {
                stats.branches++;
              }
              code = transformExpr(ex);
            }
            childHoles.push(`[${parentSlotOff}, ${anchorSlotOff}, (${code})]`);
          }
        }
      }

      return nodeIdx;
    }

    walkIntrinsic(rootJsx, null, false, true);

    const bytes = bp.encode();
    const bs = bp.stats();
    stats.blueprints++;
    stats.totalNodes += bs.nodeCount;
    stats.staticNodes += bs.staticNodes;
    stats.dynamicSlots += bs.slotCount;

    const patchCode = patchOps.length > 0
      ? `(__rt, __base, __v, __pv, __inst) => {\n${patchOps.join('\n')}\n}`
      : 'null';

    blockDefs.push(`const __blk_${blockIdx} = __defBlk(${bytesToJsExpr(bytes)}, ${bs.slotCount}, ${patchCode});`);

    const vArg = valExprs.length > 0 ? `[${valExprs.join(', ')}]` : 'null';
    const cArg = childHoles.length > 0 ? `[${childHoles.join(', ')}]` : 'null';
    return `__blk(__blk_${blockIdx}, ${rootKeyExpr}, ${vArg}, ${cArg})`;
  }

  // Find all top-level JSX nodes across the entire file and replace them
  const topReps = [];
  function walkFile(node) {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) {
      topReps.push({ start: node.getStart(sf), end: node.getEnd(), text: compileJsxNode(node) });
      return;
    }
    ts.forEachChild(node, walkFile);
  }
  walkFile(sf);

  if (!hasJsx) {
    return { code: source, stats, transformed: false };
  }

  topReps.sort((a, b) => b.start - a.start);
  let out = source;
  for (const r of topReps) {
    out = out.slice(0, r.start) + r.text + out.slice(r.end);
  }

  const header = [
    `import { defineBlock as __defBlk, __blk, __cmp, __frag, bindRef as __bindRef, bindDomEvent as __bindDomEv, normalizeReactStyle as __normStyle } from '@asteros/plugin-react/runtime';`,
    ...hoistedProps,
    ...blockDefs,
  ].join('\n');

  return {
    code: `${header}\n${out}`,
    stats,
    transformed: true,
  };
}
