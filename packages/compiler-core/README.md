# `@asteros/compiler-core`

Framework-agnostic Aster Kernel SLOT ABI v1 IR, `.astb` binary blueprint builder, static readback/coverage diagnostics, and zero-wrapper commit runtime.

## Exports

- `@asteros/compiler-core` — `BlueprintBuilder`, `CompilerReport`, `SVG_TAGS`, `bytesToJsExpr`, `createSlotRuntime`
- `@asteros/compiler-core/ir` — `BlueprintBuilder` and ASTB expression emitter
- `@asteros/compiler-core/runtime` — `createSlotRuntime`, `normalizeClass`, `mergeClass`
- `@asteros/compiler-core/diagnostics` — `CompilerReport` (SLOT coverage + layout readback risk scanner)

## Usage

```js
import { BlueprintBuilder } from '@asteros/compiler-core';

const bp = new BlueprintBuilder('card');
const root = bp.addElement('div', null, { cls: 'card' });
const textNode = bp.addText('Hello Aster', root);
bp.exportSlot(textNode);
const astbBytes = bp.encode();
```
