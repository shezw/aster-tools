# `@asteros/compiler-core`

Framework-agnostic Aster Kernel SLOT ABI v1 IR, `.astb` binary blueprint builder, static readback/coverage diagnostics, and zero-wrapper commit runtime.

## Exports

- `@asteros/compiler-core` — `BlueprintBuilder`, `CompilerReport`, `SVG_TAGS`, `bytesToJsExpr`, `createSlotRuntime`
- `@asteros/compiler-core/ir` — `BlueprintBuilder` and ASTB expression emitter
- `@asteros/compiler-core/runtime` — `createSlotRuntime`, `normalizeClass`, `mergeClass`
- `@asteros/compiler-core/diagnostics` — `CompilerReport` (SLOT coverage + layout readback risk scanner)

## Usage

```js
import { BlueprintBuilder, CompilerReport } from '@asteros/compiler-core';

const bp = new BlueprintBuilder();
const root = bp.addElement('div', -1, [['class', 'card']]);
bp.addText('Hello Aster', root);
const astbBytes = bp.build();
```
