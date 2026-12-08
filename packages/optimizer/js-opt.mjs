/* Aster | @asteros/optimizer | Offline JS -O2/-Os Closed-World Static Optimizer
 * Pass 1: Closed-world lexical scope & binding analysis
 * Pass 2: Small-function inlining & static hasOwnProperty -> Object.hasOwn
 * Pass 3: Post-inline constant folding, dead-branch elimination & esbuild minify */
import ts from 'typescript';
import esbuild from 'esbuild';

function isBindingIdent(node) {
  const p = node.parent;
  if (!p) return false;
  if (ts.isVariableDeclaration(p) && p.name === node) return true;
  if (ts.isParameter(p) && p.name === node) return true;
  if (ts.isFunctionDeclaration(p) && p.name === node) return true;
  if (ts.isFunctionExpression(p) && p.name === node) return true;
  if (ts.isClassDeclaration(p) && p.name === node) return true;
  if (ts.isClassExpression(p) && p.name === node) return true;
  if (ts.isPropertyAccessExpression(p) && p.name === node) return true;
  if (ts.isPropertyAssignment(p) && p.name === node) return true;
  if (ts.isMethodDeclaration(p) && p.name === node) return true;
  if (ts.isGetAccessorDeclaration(p) && p.name === node) return true;
  if (ts.isSetAccessorDeclaration(p) && p.name === node) return true;
  if (ts.isLabeledStatement(p) && p.label === node) return true;
  if ((ts.isBreakStatement(p) || ts.isContinueStatement(p)) && p.label === node) return true;
  if (ts.isCatchClause(p) && p.variableDeclaration && p.variableDeclaration.name === node) return true;
  return false;
}

function isSimplePureArg(arg) {
  if (!arg) return true;
  if (ts.isIdentifier(arg)) return true;
  if (ts.isNumericLiteral(arg) || ts.isStringLiteral(arg)) return true;
  if (arg.kind === ts.SyntaxKind.NullKeyword || arg.kind === ts.SyntaxKind.TrueKeyword ||
      arg.kind === ts.SyntaxKind.FalseKeyword) return true;
  if (ts.isPrefixUnaryExpression(arg) &&
      (arg.operator === ts.SyntaxKind.ExclamationToken || arg.operator === ts.SyntaxKind.MinusToken) &&
      isSimplePureArg(arg.operand)) return true;
  if (ts.isVoidExpression(arg) && isSimplePureArg(arg.expression)) return true;
  return false;
}

function cloneSubst(expr, substMap) {
  const res = ts.transform(expr, [(ctx) => {
    const visit = (n) => {
      if (ts.isIdentifier(n) && !isBindingIdent(n) && substMap.has(n.text)) {
        return ts.factory.createParenthesizedExpression(substMap.get(n.text));
      }
      return ts.visitEachChild(n, visit, ctx);
    };
    return (root) => ts.visitNode(root, visit);
  }]);
  return res.transformed[0];
}

function makeObjectHasOwn(objExpr, keyExpr) {
  return ts.factory.createCallExpression(
    ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier('Object'), 'hasOwn'),
    undefined,
    [objExpr, keyExpr]
  );
}

/**
 * Run Aster closed-world JS -O2 static optimization + esbuild folding/minification.
 * @param {string} sourceText
 * @param {{ filename?: string, minifyIdentifiers?: boolean, target?: string, inlineLimitBytes?: number }} [options]
 */
export function optimizeJs(sourceText, options = {}) {
  const filename = options.filename || 'app.js';
  const target = options.target || 'es2022';
  const minifyIdentifiers = options.minifyIdentifiers ?? false;
  const maxBodyBytes = options.inlineLimitBytes ?? 280;

  const sf = ts.createSourceFile(filename, sourceText, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);

  let nextScopeId = 1;
  class Scope {
    constructor(parent, isFunc) {
      this.id = nextScopeId++;
      this.parent = parent;
      this.isFunc = isFunc;
      this.decls = new Map();
      this.hasUnsafe = false;
    }
    funcScope() {
      let s = this;
      while (s && !s.isFunc) s = s.parent;
      return s;
    }
    declare(name, kind, node, init) {
      const t = kind === 'var' || kind === 'func' ? this.funcScope() : this;
      const prev = t.decls.get(name);
      if (prev) {
        prev.writes++;
        return prev;
      }
      const info = { name, kind, node, init: init || null, writes: 0, reads: 0, scope: t };
      t.decls.set(name, info);
      return info;
    }
    resolve(name) {
      let s = this;
      while (s) {
        if (s.decls.has(name)) return s.decls.get(name);
        s = s.parent;
      }
      return null;
    }
    markUnsafeChain() {
      let s = this;
      while (s) {
        s.hasUnsafe = true;
        s = s.parent;
      }
    }
  }

  const nodeScope = new WeakMap();
  const rootScope = new Scope(null, true);
  let mutatesHasOwnProp = false;

  function declarePattern(scope, pat, kind, init) {
    if (!pat) return;
    if (ts.isIdentifier(pat)) {
      scope.declare(pat.text, kind, pat, init);
    } else if (ts.isObjectBindingPattern(pat) || ts.isArrayBindingPattern(pat)) {
      for (const el of pat.elements) {
        if (ts.isBindingElement(el)) declarePattern(scope, el.name, kind, null);
      }
    }
  }

  function collectScopes(node, scope) {
    nodeScope.set(node, scope);
    if (ts.isWithStatement(node)) {
      scope.markUnsafeChain();
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'eval') {
      scope.markUnsafeChain();
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      if (ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'hasOwnProperty') {
        mutatesHasOwnProp = true;
      }
    }
    if (ts.isFunctionDeclaration(node)) {
      if (node.name) scope.declare(node.name.text, 'func', node, node);
      const fnScope = new Scope(scope, true);
      for (const p of node.parameters) declarePattern(fnScope, p.name, 'param', null);
      if (node.body) {
        nodeScope.set(node.body, fnScope);
        ts.forEachChild(node.body, (c) => collectScopes(c, fnScope));
      }
      return;
    }
    if (ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node) ||
        ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node) || ts.isConstructorDeclaration(node)) {
      const fnScope = new Scope(scope, true);
      if (ts.isFunctionExpression(node) && node.name) {
        fnScope.declare(node.name.text, 'const', node, node);
      }
      for (const p of node.parameters) declarePattern(fnScope, p.name, 'param', null);
      if (node.body) {
        nodeScope.set(node.body, fnScope);
        ts.forEachChild(node.body, (c) => collectScopes(c, fnScope));
      }
      return;
    }
    if (ts.isBlock(node) && !ts.isFunctionLike(node.parent)) {
      const blk = new Scope(scope, false);
      nodeScope.set(node, blk);
      ts.forEachChild(node, (c) => collectScopes(c, blk));
      return;
    }
    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      const fsc = new Scope(scope, false);
      nodeScope.set(node, fsc);
      ts.forEachChild(node, (c) => collectScopes(c, fsc));
      return;
    }
    if (ts.isCatchClause(node)) {
      const csc = new Scope(scope, false);
      if (node.variableDeclaration) declarePattern(csc, node.variableDeclaration.name, 'let', null);
      nodeScope.set(node, csc);
      ts.forEachChild(node.block, (c) => collectScopes(c, csc));
      return;
    }
    if (ts.isVariableDeclarationList(node)) {
      const isLetConst = (node.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) !== 0;
      const kind = isLetConst ? 'let' : 'var';
      for (const d of node.declarations) {
        declarePattern(scope, d.name, kind, d.initializer || null);
      }
    }
    if (ts.isClassDeclaration(node) && node.name) {
      scope.declare(node.name.text, 'let', node, node);
    }
    ts.forEachChild(node, (c) => collectScopes(c, scope));
  }
  collectScopes(sf, rootScope);

  function markWrites(expr, scope) {
    if (!expr) return;
    if (ts.isIdentifier(expr)) {
      const b = scope.resolve(expr.text);
      if (b) b.writes++;
    } else if (ts.isParenthesizedExpression(expr)) {
      markWrites(expr.expression, scope);
    } else if (ts.isArrayLiteralExpression(expr)) {
      for (const el of expr.elements) markWrites(el, scope);
    } else if (ts.isObjectLiteralExpression(expr)) {
      for (const p of expr.properties) {
        if (ts.isShorthandPropertyAssignment(p)) markWrites(p.name, scope);
        else if (ts.isPropertyAssignment(p)) markWrites(p.initializer, scope);
      }
    }
  }

  function collectAccesses(node) {
    const scope = nodeScope.get(node) || rootScope;
    if (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      markWrites(node.left, scope);
    } else if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) {
        markWrites(node.operand, scope);
      }
    } else if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      if (!ts.isVariableDeclarationList(node.initializer)) markWrites(node.initializer, scope);
    } else if (ts.isIdentifier(node) && !isBindingIdent(node)) {
      const b = scope.resolve(node.text);
      if (b) b.reads++;
    }
    ts.forEachChild(node, collectAccesses);
  }
  collectAccesses(sf);

  function isObjProtoHasOwnProp(expr, scope) {
    if (!expr || !ts.isPropertyAccessExpression(expr) || expr.name.text !== 'hasOwnProperty') return false;
    const proto = expr.expression;
    if (!ts.isPropertyAccessExpression(proto) || proto.name.text !== 'prototype') return false;
    if (!ts.isIdentifier(proto.expression) || proto.expression.text !== 'Object') return false;
    return scope.resolve('Object') === null;
  }

  const hasOwnAliases = new Set();
  const inlineCandidates = new Map();

  function analyzeFnBody(fnNode, binding, declScope) {
    if (declScope.hasUnsafe) return null;
    if (fnNode.asteriskToken) return null;
    if (fnNode.modifiers && fnNode.modifiers.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) return null;
    const params = [];
    for (const p of fnNode.parameters) {
      if (!ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken) return null;
      params.push(p.name.text);
    }
    const body = fnNode.body;
    if (!body) return null;
    const bodyTextLen = body.end - body.pos;
    if (bodyTextLen > maxBodyBytes) return null;

    let disqualified = false;
    let usesThrowHelper = false;
    const paramSet = new Set(params);
    const paramMutated = new Set();
    const freeVars = new Map();
    const fnInnerScope = nodeScope.get(body) || declScope;
    let hasNestedFn = false;

    function scan(n) {
      if (disqualified) return;
      if (n.kind === ts.SyntaxKind.ThisKeyword || n.kind === ts.SyntaxKind.SuperKeyword) {
        disqualified = true; return;
      }
      if (ts.isMetaProperty(n)) { disqualified = true; return; }
      if (ts.isFunctionLike(n) && n !== fnNode) { hasNestedFn = true; disqualified = true; return; }
      if (ts.isTryStatement(n) || ts.isForStatement(n) ||
          ts.isForInStatement(n) || ts.isForOfStatement(n) || ts.isWhileStatement(n) ||
          ts.isDoStatement(n) || ts.isWithStatement(n) || ts.isDebuggerStatement(n) ||
          ts.isVariableStatement(n)) {
        disqualified = true; return;
      }
      if (ts.isBinaryExpression(n) &&
          n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          n.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
        if (ts.isIdentifier(n.left) && paramSet.has(n.left.text)) paramMutated.add(n.left.text);
      }
      if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) &&
          (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) {
        if (ts.isIdentifier(n.operand) && paramSet.has(n.operand.text)) paramMutated.add(n.operand.text);
      }
      if (ts.isIdentifier(n) && !isBindingIdent(n)) {
        if (n.text === 'arguments') { disqualified = true; return; }
        if (!paramSet.has(n.text)) {
          const sc = nodeScope.get(n) || fnInnerScope;
          const resolved = sc.resolve(n.text);
          if (resolved === binding) { disqualified = true; return; }
          let isLocal = false;
          let s = resolved ? resolved.scope : null;
          while (s) {
            if (s === fnInnerScope) { isLocal = true; break; }
            s = s.parent;
          }
          if (!isLocal) freeVars.set(n.text, resolved);
        }
      }
      ts.forEachChild(n, scan);
    }
    scan(body);
    if (disqualified || hasNestedFn || paramMutated.size > 0) return null;

    function isRepeatableSwitchDisc(e) {
      if (ts.isIdentifier(e) && paramSet.has(e.text)) return true;
      if (ts.isTypeOfExpression(e) && ts.isIdentifier(e.expression) && paramSet.has(e.expression.text)) return true;
      if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression) && paramSet.has(e.expression.text)) return true;
      return false;
    }

    function stmtsToExpr(stmts, idx, fallthroughExpr) {
      if (idx >= stmts.length) return fallthroughExpr || ts.factory.createVoidZero();
      const st = stmts[idx];
      if (ts.isReturnStatement(st)) return st.expression || ts.factory.createVoidZero();
      if (ts.isThrowStatement(st)) {
        usesThrowHelper = true;
        return ts.factory.createCallExpression(
          ts.factory.createIdentifier('__aster_throw'),
          undefined,
          [st.expression]
        );
      }
      if (ts.isExpressionStatement(st)) {
        const rest = stmtsToExpr(stmts, idx + 1, fallthroughExpr);
        if (!rest) return null;
        return ts.factory.createBinaryExpression(
          ts.factory.createParenthesizedExpression(st.expression),
          ts.SyntaxKind.CommaToken,
          ts.factory.createParenthesizedExpression(rest)
        );
      }
      if (ts.isIfStatement(st)) {
        const rest = stmtsToExpr(stmts, idx + 1, fallthroughExpr);
        if (!rest) return null;
        const thenStmts = ts.isBlock(st.thenStatement) ? st.thenStatement.statements : [st.thenStatement];
        const thenLast = thenStmts[thenStmts.length - 1];
        const isTerminating = (s) => s && (ts.isReturnStatement(s) || ts.isThrowStatement(s) || ts.isSwitchStatement(s));
        if (!st.elseStatement) {
          if (thenStmts.length === 1 && ts.isSwitchStatement(thenStmts[0])) {
            const swExpr = stmtsToExpr(thenStmts, 0, rest);
            if (!swExpr) return null;
            return ts.factory.createConditionalExpression(
              ts.factory.createParenthesizedExpression(st.expression),
              undefined,
              ts.factory.createParenthesizedExpression(swExpr),
              undefined,
              ts.factory.createParenthesizedExpression(rest)
            );
          }
          if (!isTerminating(thenLast)) {
            if (thenStmts.length === 1 && ts.isExpressionStatement(thenStmts[0])) {
              const condAct = ts.factory.createBinaryExpression(
                ts.factory.createParenthesizedExpression(st.expression),
                ts.SyntaxKind.AmpersandAmpersandToken,
                ts.factory.createParenthesizedExpression(thenStmts[0].expression)
              );
              return ts.factory.createBinaryExpression(
                ts.factory.createParenthesizedExpression(condAct),
                ts.SyntaxKind.CommaToken,
                ts.factory.createParenthesizedExpression(rest)
              );
            }
            return null;
          }
          const thenExpr = stmtsToExpr(thenStmts, 0, rest);
          if (!thenExpr) return null;
          return ts.factory.createConditionalExpression(
            ts.factory.createParenthesizedExpression(st.expression),
            undefined,
            ts.factory.createParenthesizedExpression(thenExpr),
            undefined,
            ts.factory.createParenthesizedExpression(rest)
          );
        } else {
          const elseStmts = ts.isBlock(st.elseStatement) ? st.elseStatement.statements : [st.elseStatement];
          if (!isTerminating(thenLast) || !isTerminating(elseStmts[elseStmts.length - 1])) return null;
          const thenExpr = stmtsToExpr(thenStmts, 0, rest);
          const elseExpr = stmtsToExpr(elseStmts, 0, rest);
          if (!thenExpr || !elseExpr) return null;
          return ts.factory.createConditionalExpression(
            ts.factory.createParenthesizedExpression(st.expression),
            undefined,
            ts.factory.createParenthesizedExpression(thenExpr),
            undefined,
            ts.factory.createParenthesizedExpression(elseExpr)
          );
        }
      }
      if (ts.isSwitchStatement(st)) {
        if (!isRepeatableSwitchDisc(st.expression)) return null;
        const rest = stmtsToExpr(stmts, idx + 1, fallthroughExpr);
        if (!rest) return null;
        let defExpr = rest;
        const cases = [];
        let pendingTests = [];
        for (const cl of st.caseBlock.clauses) {
          if (ts.isCaseClause(cl)) {
            pendingTests.push(cl.expression);
            if (cl.statements.length === 0) continue;
            const last = cl.statements[cl.statements.length - 1];
            if (!ts.isReturnStatement(last) && !ts.isThrowStatement(last)) return null;
            const e = stmtsToExpr(cl.statements, 0, rest);
            if (!e) return null;
            cases.push({ tests: pendingTests, expr: e });
            pendingTests = [];
          } else if (ts.isDefaultClause(cl)) {
            if (pendingTests.length > 0) return null;
            const e = stmtsToExpr(cl.statements, 0, rest);
            if (!e) return null;
            defExpr = e;
          }
        }
        if (pendingTests.length > 0) return null;
        let acc = defExpr;
        for (let i = cases.length - 1; i >= 0; i--) {
          const { tests, expr } = cases[i];
          let cond = null;
          for (const t of tests) {
            const eq = ts.factory.createBinaryExpression(
              st.expression,
              ts.SyntaxKind.EqualsEqualsEqualsToken,
              t
            );
            cond = cond ? ts.factory.createBinaryExpression(cond, ts.SyntaxKind.BarBarToken, eq) : eq;
          }
          acc = ts.factory.createConditionalExpression(
            ts.factory.createParenthesizedExpression(cond),
            undefined,
            ts.factory.createParenthesizedExpression(expr),
            undefined,
            ts.factory.createParenthesizedExpression(acc)
          );
        }
        return acc;
      }
      return null;
    }

    const exprTemplate = !ts.isBlock(body) ? body : stmtsToExpr(body.statements, 0, null);
    if (!exprTemplate) return null;

    const paramUses = new Map(params.map((p) => [p, 0]));
    function countUses(n) {
      if (ts.isIdentifier(n) && paramSet.has(n.text)) {
        const p = n.parent;
        if (!(p && ts.isPropertyAccessExpression(p) && p.name === n)) {
          paramUses.set(n.text, (paramUses.get(n.text) || 0) + 1);
        }
      }
      ts.forEachChild(n, countUses);
    }
    countUses(exprTemplate);

    return { fnNode, params, paramUses, exprTemplate, freeVars, bodyTextLen, declScope, usesThrowHelper };
  }

  function walkScopesForCandidates(scope) {
    for (const b of scope.decls.values()) {
      if (b.writes !== 0) continue;
      if (b.init && isObjProtoHasOwnProp(b.init, b.scope)) {
        hasOwnAliases.add(b);
        continue;
      }
      let fnNode = null;
      if (b.kind === 'func' && ts.isFunctionDeclaration(b.node)) {
        fnNode = b.node;
      } else if (b.init && (ts.isFunctionExpression(b.init) || ts.isArrowFunction(b.init))) {
        fnNode = b.init;
      }
      if (fnNode) {
        const info = analyzeFnBody(fnNode, b, b.scope);
        if (info && (info.bodyTextLen <= 90 || b.reads <= 12)) {
          inlineCandidates.set(b, info);
        }
      }
    }
  }

  const allScopes = new Set();
  function gatherScopes(n) {
    const s = nodeScope.get(n);
    if (s) allScopes.add(s);
    ts.forEachChild(n, gatherScopes);
  }
  gatherScopes(sf);
  for (const s of allScopes) walkScopesForCandidates(s);

  let statHasOwnAlias = 0;
  let statHasOwnMethod = 0;
  let statInlined = 0;
  let needThrowHelper = false;
  const inlinedByFn = new Map();

  const transformed = ts.transform(sf, [(ctx) => {
    function visit(node, fallbackScope = rootScope) {
      const curScope = nodeScope.get(node) || fallbackScope;
      if (ts.isCallExpression(node)) {
        const visitedArgs = node.arguments.map((a) => ts.visitNode(a, (c) => visit(c, curScope)));
        const expr = node.expression;

        if (!curScope.hasUnsafe && curScope.resolve('Object') === null &&
            ts.isPropertyAccessExpression(expr) && expr.name.text === 'call' &&
            ts.isIdentifier(expr.expression) && visitedArgs.length === 2) {
          const b = curScope.resolve(expr.expression.text);
          if (b && hasOwnAliases.has(b)) {
            statHasOwnAlias++;
            return makeObjectHasOwn(visitedArgs[0], visitedArgs[1]);
          }
        }

        if (!mutatesHasOwnProp && !curScope.hasUnsafe && curScope.resolve('Object') === null &&
            ts.isPropertyAccessExpression(expr) && expr.name.text === 'hasOwnProperty' &&
            expr.expression.kind !== ts.SyntaxKind.SuperKeyword && visitedArgs.length === 1) {
          const recv = ts.visitNode(expr.expression, (c) => visit(c, curScope));
          statHasOwnMethod++;
          return makeObjectHasOwn(recv, visitedArgs[0]);
        }

        if (!curScope.hasUnsafe && ts.isIdentifier(expr)) {
          const b = curScope.resolve(expr.text);
          const info = b && inlineCandidates.get(b);
          if (info && visitedArgs.length <= info.params.length) {
            let freeOk = true;
            for (const [fv, expectedBinding] of info.freeVars.entries()) {
              if (curScope.resolve(fv) !== expectedBinding) { freeOk = false; break; }
            }
            let argsOk = freeOk;
            if (argsOk) {
              for (let i = 0; i < info.params.length; i++) {
                const pName = info.params[i];
                const uses = info.paramUses.get(pName) || 0;
                const arg = visitedArgs[i];
                if (uses !== 1 && arg && !isSimplePureArg(arg)) {
                  argsOk = false;
                  break;
                }
              }
              let impureCount = 0;
              for (let i = 0; i < visitedArgs.length; i++) {
                if (!isSimplePureArg(visitedArgs[i])) impureCount++;
              }
              if (impureCount > 1) argsOk = false;
            }
            if (argsOk) {
              const subst = new Map();
              for (let i = 0; i < info.params.length; i++) {
                subst.set(info.params[i], visitedArgs[i] || ts.factory.createVoidZero());
              }
              const calleeScope = nodeScope.get(info.fnNode.body) || info.scope || curScope;
              const lowered = ts.visitNode(cloneSubst(info.exprTemplate, subst), (c) => visit(c, calleeScope));
              if (info.usesThrowHelper) needThrowHelper = true;
              statInlined++;
              inlinedByFn.set(b.name, (inlinedByFn.get(b.name) || 0) + 1);
              return ts.factory.createParenthesizedExpression(lowered);
            }
          }
        }

        const visitedExpr = ts.visitNode(expr, (c) => visit(c, curScope));
        return ts.factory.updateCallExpression(node, visitedExpr, node.typeArguments, visitedArgs);
      }
      return ts.visitEachChild(node, (c) => visit(c, curScope), ctx);
    }
    return (root) => ts.visitNode(root, (c) => visit(c, rootScope));
  }]);

  const printer = ts.createPrinter({ removeComments: true });
  const rawPrinted = printer.printFile(transformed.transformed[0]);
  const printed = (needThrowHelper ? 'function __aster_throw(e){throw e;}\n' : '') + rawPrinted;

  const minified = esbuild.transformSync(printed, {
    loader: 'js',
    minifySyntax: true,
    minifyWhitespace: true,
    minifyIdentifiers,
    target,
  });

  return {
    code: minified.code,
    stats: {
      bytesBefore: Buffer.byteLength(sourceText, 'utf8'),
      bytesAfter: Buffer.byteLength(minified.code, 'utf8'),
      hasOwnAlias: statHasOwnAlias,
      hasOwnMethod: statHasOwnMethod,
      inlined: statInlined,
      candidates: inlineCandidates.size,
      topInlined: [...inlinedByFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15),
    },
  };
}
