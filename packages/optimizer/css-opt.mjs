/* Aster | @asteros/optimizer | CSS Minifier, Dead-Rule Pruner & Embedded Diagnostics */
import esbuild from 'esbuild';

const KNOWN_ASTER_PROPS = new Set([
  '--aster-container',
  '--aster-xscroll',
  '--aster-yscroll',
  '--aster-element',
  '--aster-item',
  '--aster-scroll-policy',
  '--aster-layer',
  '--aster-isolation',
  '--aster-overscan',
  '--aster-cache-budget',
  '--aster-prefetch',
  '--aster-surface',
  '--aster-scroll-trailing',
  '--aster-scroll-effect',
]);

/**
 * Scan CSS for properties that can cause heavy software rasterization or network
 * stalls on embedded Aster targets, and validate --aster-* policy CSS hints.
 */
export function diagnoseCss(cssText, filename = 'styles.css') {
  const warnings = [];
  const lines = cssText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    if (/@import\b/i.test(line)) {
      warnings.push({ file: filename, line: ln, code: 'CSS_AT_IMPORT', message: 'Avoid @import in embedded bundles; inline CSS at build time.' });
    }
    if (/url\(\s*['"]?https?:\/\//i.test(line)) {
      warnings.push({ file: filename, line: ln, code: 'CSS_REMOTE_URL', message: 'Remote http(s) url() requires network access; prefer bundled local assets.' });
    }
    if (/backdrop-filter\s*:/i.test(line)) {
      warnings.push({ file: filename, line: ln, code: 'CSS_BACKDROP_FILTER', message: 'backdrop-filter requires BACKDROP_FILTER_ENABLE=ON and increases fill-rate cost on MCUs.' });
    }
    const shadowBlur = line.match(/box-shadow\s*:[^;]*?\s(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px/i);
    if (shadowBlur && parseFloat(shadowBlur[3]) >= 24) {
      warnings.push({ file: filename, line: ln, code: 'CSS_LARGE_SHADOW', message: `Large box-shadow blur (${shadowBlur[3]}px) increases software raster memory/CPU cost.` });
    }
    if (/(?:^|[;{\s])filter\s*:\s*[^;]*blur\(/i.test(line)) {
      warnings.push({ file: filename, line: ln, code: 'CSS_FILTER_BLUR', message: 'CSS filter: blur() triggers offscreen layer allocation; use sparingly on low-RAM boards.' });
    }
    for (const m of line.matchAll(/(--aster-[a-z0-9-]+)\s*:\s*([^;}\n]+)/gi)) {
      const prop = m[1].toLowerCase();
      const val = m[2].replace(/\/\*[\s\S]*?\*\//g, '').trim().toLowerCase();
      if (!KNOWN_ASTER_PROPS.has(prop)) {
        warnings.push({ file: filename, line: ln, code: 'ASTER_UNKNOWN_PROP', message: `Unknown Aster policy property "${prop}".` });
      } else if (prop === '--aster-layer' && !['auto', 'force', 'none'].includes(val)) {
        warnings.push({ file: filename, line: ln, code: 'ASTER_INVALID_VALUE', message: `Invalid --aster-layer value "${val}" (expected auto | force | none).` });
      } else if (prop === '--aster-surface' && !['auto', 'hw', 'cpu'].includes(val)) {
        warnings.push({ file: filename, line: ln, code: 'ASTER_INVALID_VALUE', message: `Invalid --aster-surface value "${val}" (expected auto | hw | cpu).` });
      } else if (prop === '--aster-isolation' && !['none', 'paint', 'layout', 'strict'].includes(val)) {
        warnings.push({ file: filename, line: ln, code: 'ASTER_INVALID_VALUE', message: `Invalid --aster-isolation value "${val}" (expected none | paint | layout | strict).` });
      }
    }
  }
  // Check that rule blocks using --aster-xscroll / --aster-yscroll (non-none) also declare user-select: none
  const stripped = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = m[2];
    const scrollMatch = body.match(/--aster-[xy]scroll\s*:\s*([a-z-]+)/i);
    if (scrollMatch && scrollMatch[1].toLowerCase() !== 'none' && !/user-select\s*:\s*none/i.test(body)) {
      const prefixLines = stripped.slice(0, m.index).split('\n').length;
      warnings.push({
        file: filename,
        line: prefixLines,
        code: 'ASTER_SCROLL_USER_SELECT',
        message: `${m[1].trim()} declares ${scrollMatch[0]} without "user-select: none" (required to prevent drag text selection).`,
      });
    }
  }
  return warnings;
}

/**
 * Collect candidate CSS class/id tokens referenced in HTML, JS source strings,
 * and embedded binary ASTB v1 blueprints (`new Uint8Array([65,83,84,66,...])`).
 */
export function collectUsedTokens(sources = []) {
  const tokens = new Set();
  const scanText = (txt) => {
    for (const m of txt.matchAll(/\b[a-zA-Z_-][a-zA-Z0-9_-]*\b/g)) {
      tokens.add(m[0]);
    }
  };
  for (const src of sources) {
    if (!src) continue;
    scanText(src);
    // Decode embedded ASTB binary blueprints (magic "ASTB" = 65,83,84,66) so
    // class names inside compiled SLOT templates are preserved during CSS pruning.
    for (const m of src.matchAll(/Uint8Array\(\[\s*65\s*,\s*83\s*,\s*84\s*,\s*66\s*,([\d,\s]+)\]\)/g)) {
      const nums = [65, 83, 84, 66, ...m[1].split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n))];
      if (nums.length < 20) continue;
      const u8 = Uint8Array.from(nums);
      const dv = new DataView(u8.buffer);
      const strCount = dv.getUint16(12, true);
      const strBytes = dv.getUint32(14, true);
      const blobStart = 20 + 4 * (strCount + 1);
      if (blobStart + strBytes <= u8.length) {
        const dec = new TextDecoder();
        for (let s = 0; s < strCount; s++) {
          const a = dv.getUint32(20 + s * 4, true);
          const b = dv.getUint32(20 + (s + 1) * 4, true);
          if (a <= b && b <= strBytes) {
            scanText(dec.decode(u8.subarray(blobStart + a, blobStart + b)));
          }
        }
      }
    }
  }
  return tokens;
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Conservatively drop top-level single-class/id rules whose selector tokens never
 * appear anywhere in the provided HTML/JS sources. At-rules and element/pseudo-only
 * selectors are always preserved.
 */
function pruneUnusedTopLevelRules(css, usedTokens) {
  const src = stripComments(css);
  const out = [];
  let pruned = 0;
  let i = 0;
  const n = src.length;

  while (i < n) {
    while (i < n && /\s/.test(src[i])) i++;
    if (i >= n) break;

    const start = i;
    if (src[i] === '@') {
      // Preserve at-rules wholesale (@media, @keyframes, @font-face, @charset, etc.)
      while (i < n && src[i] !== '{' && src[i] !== ';') i++;
      if (i < n && src[i] === ';') {
        i++;
        out.push(src.slice(start, i));
        continue;
      }
      let depth = 0;
      while (i < n) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') {
          depth--;
          if (depth === 0) { i++; break; }
        }
        i++;
      }
      out.push(src.slice(start, i));
      continue;
    }

    const brace = src.indexOf('{', i);
    if (brace < 0) {
      out.push(src.slice(start));
      break;
    }
    const selectorText = src.slice(start, brace).trim();
    let depth = 0;
    let end = brace;
    while (end < n) {
      if (src[end] === '{') depth++;
      else if (src[end] === '}') {
        depth--;
        if (depth === 0) { end++; break; }
      }
      end++;
    }
    const body = src.slice(brace, end);
    const selectors = selectorText.split(',').map((s) => s.trim()).filter(Boolean);
    const kept = [];

    for (const sel of selectors) {
      // Strip pseudo-classes/elements and attribute selectors before inspecting .class / #id
      const clean = sel.replace(/\[[^\]]*\]/g, '').replace(/:+[a-zA-Z-]+(?:\([^)]*\))?/g, '');
      const refs = [...clean.matchAll(/[.#]([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map((m) => m[1]);
      if (refs.length === 0 || refs.every((r) => usedTokens.has(r))) {
        kept.push(sel);
      } else {
        pruned++;
      }
    }

    if (kept.length > 0) {
      out.push(`${kept.join(',')}${body}`);
    }
    i = end;
  }

  return { css: out.join('\n'), pruned };
}

/**
 * Optimize CSS for embedded Aster bundles (diagnostics + optional conservative pruning + esbuild minify).
 * @param {string} cssText
 * @param {{ filename?: string, minify?: boolean, pruneUnused?: boolean, contentSources?: string[], safelist?: string[] }} [options]
 */
export function optimizeCss(cssText, options = {}) {
  const filename = options.filename || 'styles.css';
  const minify = options.minify ?? true;
  const warnings = diagnoseCss(cssText, filename);

  let working = cssText;
  let prunedSelectors = 0;

  if (options.pruneUnused && Array.isArray(options.contentSources) && options.contentSources.length > 0) {
    const used = collectUsedTokens(options.contentSources);
    if (Array.isArray(options.safelist)) {
      for (const s of options.safelist) used.add(s);
    }
    const res = pruneUnusedTopLevelRules(working, used);
    working = res.css;
    prunedSelectors = res.pruned;
  }

  const out = minify
    ? esbuild.transformSync(working, {
        loader: 'css',
        minify: true,
      }).code
    : working;

  return {
    code: out,
    warnings,
    stats: {
      bytesBefore: Buffer.byteLength(cssText, 'utf8'),
      bytesAfter: Buffer.byteLength(out, 'utf8'),
      prunedSelectors,
      warningCount: warnings.length,
    },
  };
}
