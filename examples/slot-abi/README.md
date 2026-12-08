# slot-abi

Built with **Aster Web Tools** (`@asteros/kernel-abi + @asteros/compiler-core + @asteros/optimizer`).

## Quick Start (pnpm)

```bash
# Install dependencies
pnpm install

# Inspect build coverage & embedded CSS diagnostics
pnpm inspect

# Build optimized offline Aster bundle (dist/index.html + dist/app.js)
pnpm build
```

## How It Works
- Uses Aster-native Kernel SLOT ABI v1 directly via `@asteros/kernel-abi` and `@asteros/compiler-core` (`BlueprintBuilder`, `createSlotRuntime`, `syncList`, `bindAction`, `flush`).
- Zero framework runtime and zero JS DOM wrappers; all DOM updates batch across JS->C in a single typed `Uint32Array` commit.
