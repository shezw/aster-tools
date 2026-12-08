# `--aster-*` Policy CSS Sample

Demonstrates Aster's non-inheriting (`declared_only`) `--aster-*` CSS acceleration contracts alongside standard CSS and `@asteros/optimizer` validation:

| Feature | CSS Declaration | Aster Engine Behavior |
| --- | --- | --- |
| Static backdrop cache | `.shell { --aster-element: static; }` | Persistently caches heavy gradient shell surface across scene rebuilds. |
| High-FPS horizontal strip | `.rail-viewport { --aster-container: viewport; }` + `.rail-track { --aster-xscroll: strict; user-select: none; --aster-overscan: 1card; --aster-cache-budget: 10; --aster-prefetch: 2; }` | Deferred card layout, LRU HW texture pool, skips `:hover` during drag, pure `translateX` zero-repaint path. |
| Scroll physics & effects | `--aster-scroll-trailing: spring; --aster-scroll-effect: scale-in(0.92);` | Native spring trailing & per-card scale-in during scroll. |
| Card surface cache | `.rail-card { --aster-element: card; --aster-isolation: strict; --aster-surface: hw; }` | Hardware-cached fixed-size cards with truncated dirty propagation. |
| Forced live layer | `.live-badge { --aster-layer: force; --aster-isolation: strict; }` | Independent compositor layer for frequent HUD updates without repainting `BaseLayer`. |
| Suppress layer promotion | `.decor-dot { --aster-layer: none; }` | Keeps static decorations merged in `BaseLayer` to conserve VRAM. |
| Isolated footer boundary | `.footer-bar { --aster-container: boundary; --aster-isolation: strict; }` | Truncates layout/paint invalidation inside the footer. |

## Build & Inspect

```bash
pnpm inspect   # Validates --aster-* property names, values, and user-select: none rule
pnpm build     # Builds optimized dist/index.html + dist/app.js
```
