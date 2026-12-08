# `@asteros/kernel-abi` — Aster Kernel SLOT ABI v1 Specification

Framework-agnostic native DOM staticization interface exposed by Aster C runtime on `globalThis.aster.slot`.

- C header single source of truth: `Aster/include/aster/slot_abi.h`
- C runtime implementation: `Aster/src/script/slot.c`
- Wire validator (`aster_slot_astb_validate`): `Aster/src/core/pbt_wire.c`
- JS/TS bindings & ASTB binary codec: `@asteros/kernel-abi`
- Full binary acceleration specification: `Aster/docs/spec/binary-acceleration-spec.md`

---

## 1. Design Principles

1. **Zero JS DOM Wrappers**: Blueprint instances allocate only raw C `AsterNode`s (`slot_managed = true`) indexed by a 1-based `uint32_t` slot ID (`16 bytes/slot` on ARM32 vs `~270 bytes/JS-wrapper`), keeping hot working sets inside Cortex-A7's 32KB L1D / 256KB L2 cache.
2. **Single-Crossing Typed Batch Commit**: All dirty text, class, attribute, inline style, CSS `--var`, SVG presentation attribute, and form control writes for a frame are encoded into a flat `Uint32Array` (4 × `uint32` = 16 bytes/op) + `Float32Array` + `string[]` and flushed in **one** C call (`aster.slot.commit`).
3. **C-Side Keyed List Reconciliation (LIS + Pool)**: `listSync` performs O(N log N) Longest Increasing Subsequence minimal DOM moves and detached instance pooling in C, eliminating framework-specific diff penalties (such as React's `lastPlacedIndex` swap regression).
4. **Zero-Event Host→JS Action Dispatch**: UI events (`click`, `pointermove`, etc.) hit-test directly in C and invoke one handler `(actionId, itemKey, x, y, slotId)` with 5 primitives—no `Event` object or `ScriptNode` allocation.
5. **Readback Guard & Escape Hatch**: `readRectCached(slotId, f32x4)` reads last-frame layout bounds in O(1) without forcing synchronous reflow; `getNode(slotId)` lazily materializes a standard DOM Element wrapper on demand for third-party libraries or template `ref`s.

---

## 2. Host API (`globalThis.aster.slot`)

| Method | Signature | Description |
| --- | --- | --- |
| `ABI_VERSION` | `1` | ABI version constant. |
| `defineBlueprint` | `(astb: Uint8Array) => bpId` | Validates and registers an `.astb` v1 binary template; returns 1-based `bpId`. |
| `mountRoot` | `(el: Element) => rootSlot` | Registers an existing host container element (`#app`, `#portal-root`) as a slot ID. |
| `instantiate` | `(bpId, parentSlot, anchorSlot?) => baseSlot` | Materializes a blueprint subtree in C under `parentSlot` (before `anchorSlot` if non-zero) with 0 JS wrappers; returns `baseSlot` (exported slot `k` = `baseSlot + k`). |
| `destroyInstance` | `(bpId, baseSlot) => void` | Unlinks subtree, releases C node refs, and recycles `[baseSlot .. baseSlot + K - 1]`. |
| `commit` | `(ops: Uint32Array, f32s?: Float32Array, strs?: string[], opCount?: number) => void` | Executes `opCount` 16-byte commands in one C pass. |
| `listSync` | `(listSlot, bpId, keys: Int32Array, count, outBaseSlots: Uint32Array, outNewFlags?: Uint8Array, anchorSlot?: number) => packedStats` | Reconciles keyed children in C with O(N log N) LIS + detached pool (inserting before `anchorSlot` if non-zero); writes each row's `baseSlot` into `outBaseSlots[i]` and `1/0` into `outNewFlags[i]`. Returns `(created & 0xFFFF) | ((moved & 0xFFFF) << 16)`. |
| `branchSwitch` | `(branchId, parentSlot, anchorSlot, activeBpId, mode) => baseSlot` | Switches active conditional/portal branch (`0` hides). `BranchMode.KEEP (1)` caches detached C subtrees; `DISPOSE (0)` destroys them. |
| `setAction` | `(slotId, actionMask, actionId, itemKey?) => void` | Attaches/updates an event bitmask & action ID on a slot dynamically. |
| `setActionHandler` | `(fn: (actionId, itemKey, x, y, slotId) => boolean \| void) => void` | Registers the unified zero-wrapper UI event callback. Return `false` to allow normal DOM bubbling fallback. |
| `readRectCached` | `(slotId, outF32x4: Float32Array) => boolean` | Reads `[x, y, width, height]` from the last committed layout frame with **0 reflow**. |
| `getNode` | `(slotId) => Element \| Node \| null` | **Escape Hatch**: lazily creates and returns the standard DOM wrapper for `slotId`. |

---

## 3. Command Packet Layout (`commit`)

Each command occupies **4 × `uint32_t`** (`[hdr, slotId, a, b]`), where `hdr = opcode | (sub << 8) | (aux << 16)`:

| Opcode | Value | `a` | `b` | `sub` / `aux` | Behavior |
| --- | ---: | --- | --- | --- | --- |
| `SET_TEXT` | 1 | `strIdx` | `0` | — | In-place `Text` data update (equality short-circuited). |
| `SET_TEXT_I32` | 2 | `int32` | `0` | — | Formats integer in C stack buffer → in-place `Text` update. |
| `SET_TEXT_FMT` | 3 | `tplStrIdx` | `f32Offset` | `sub=argCount` | Replaces `%d`/`%f` in C stack buffer → in-place `Text` update. |
| `SET_CLASS` | 4 | `strIdx` | `0` | — | Sets `class` attribute (equality short-circuited). |
| `TOGGLE_CLASS` | 5 | `tokenStrIdx` | `0 \| 1` | — | Adds/removes single class token in C. |
| `SET_ATTR` | 6 | `nameStrIdx` | `valStrIdx` (`0xFFFFFFFF` removes) | — | Sets or removes DOM attribute (equality short-circuited). |
| `SET_STYLE_F32` | 7 | `StyleProp` | `f32Offset` | — | Direct inline CSS update (`opacity`, `width/height/left/top`, `translateX/Y`, `rotate`, `tx+rotate`, `tx+ty`, `scale`). |
| `SET_STYLE_VAR` | 8 | `varNameStrIdx` | `f32Offset` | `sub=Unit` | Direct CSS custom property (`--var`) update with unit (`NONE/PX/PCT/DEG`). |
| `SET_SVG_F32` | 9 | `SvgAttr` | `f32Offset` | `aux=nameStrIdx` (if custom) | Direct SVG presentation/geometry attribute update (`stroke-dashoffset`, `rotate(d cx cy)`, `cx/cy/r/x/y/w/h`). |
| `SET_CTRL_VAL` | 10 | `strIdx` | `0` | — | Direct `<input>`/`<textarea>` `.value` update (`dom_edit_set`). |
| `SET_VISIBLE` | 11 | `0 \| 1` | `0` | — | Toggles `is-hidden` class token. |
| `SET_STYLE_STR` | 12 | `propNameStrIdx` | `valStrIdx` | — | Direct inline CSS string property update (zero `StyleObject` wrapper). |

---

## 4. `.astb` v1 Binary Blueprint Format (Little-Endian)

```
Offset  Size   Field
0       4      magic = "ASTB" (0x42545341)
4       2      version = 1
6       2      flags = 0
8       2      node_count (N)
10      2      slot_count (S)
12      2      str_count  (M)
14      4      str_bytes  (B)
18      2      reserved = 0
20      4*(M+1) str_offsets[M+1] (u32 byte offsets into UTF-8 blob)
...     B      utf8 string blob
...     var    N node records:
                 u8  kind (0=HTML, 1=SVG, 2=TEXT, 3=COMMENT)
                 u8  attr_count (A)
                 u16 parent_idx (0xFFFF = blueprint root)
                 u16 name_or_text (str idx)
                 u16 static_class (str idx or 0xFFFF)
                 u16 action_mask  (ActionMask bitmask)
                 u16 action_id    (u16 dispatched action ID)
                 A * (u16 name_str, u16 val_str)
...     2*S    slot_map[S] (u16 node_idx for logical slot 0..S-1)
```
