export declare const ASTER_SLOT_ABI_VERSION: 1;

export declare const NodeKind: {
  readonly HTML: 0;
  readonly SVG: 1;
  readonly TEXT: 2;
  readonly COMMENT: 3;
};

export declare const ActionMask: {
  readonly CLICK: 1;
  readonly POINTER_DOWN: 2;
  readonly POINTER_MOVE: 4;
  readonly POINTER_UP: 8;
  readonly INPUT: 16;
  readonly CHANGE: 32;
  readonly KEY_DOWN: 64;
};

export declare const Op: {
  readonly NOP: 0;
  readonly SET_TEXT: 1;
  readonly SET_TEXT_I32: 2;
  readonly SET_TEXT_FMT: 3;
  readonly SET_CLASS: 4;
  readonly TOGGLE_CLASS: 5;
  readonly SET_ATTR: 6;
  readonly SET_STYLE_F32: 7;
  readonly SET_STYLE_VAR: 8;
  readonly SET_SVG_F32: 9;
  readonly SET_CTRL_VAL: 10;
  readonly SET_VISIBLE: 11;
  readonly SET_STYLE_STR: 12;
};

export declare const StyleProp: {
  readonly OPACITY: 0;
  readonly WIDTH_PX: 1;
  readonly HEIGHT_PX: 2;
  readonly LEFT_PX: 3;
  readonly TOP_PX: 4;
  readonly TRANSLATE_X: 5;
  readonly TRANSLATE_Y: 6;
  readonly ROTATE_DEG: 7;
  readonly TX_ROTATE: 8;
  readonly TX_TY: 9;
  readonly SCALE: 10;
};

export declare const Unit: {
  readonly NONE: 0;
  readonly PX: 1;
  readonly PCT: 2;
  readonly DEG: 3;
};

export declare const SvgAttr: {
  readonly STROKE_DASHOFFSET: 0;
  readonly ROTATE_3: 1;
  readonly CX: 2;
  readonly CY: 3;
  readonly R: 4;
  readonly X: 5;
  readonly Y: 6;
  readonly WIDTH: 7;
  readonly HEIGHT: 8;
};

export declare const BranchMode: {
  readonly DISPOSE: 0;
  readonly KEEP: 1;
};

export interface AstbNodeSpec {
  kind: 0 | 1 | 2 | 3;
  parent?: number | null;
  name: string;
  cls?: string | null;
  am?: number;
  aid?: number;
  attrs?: ReadonlyArray<readonly [string, string]>;
}

export interface AstbSpec {
  nodes: ReadonlyArray<AstbNodeSpec>;
  slots: ReadonlyArray<number>;
}

export type AsterActionHandler = (
  actionId: number,
  itemKey: number,
  x: number,
  y: number,
  slotId: number
) => boolean | void;

export interface AsterSlotBridge {
  readonly ABI_VERSION: 1;
  defineBlueprint(astb: Uint8Array): number;
  mountRoot(element: Element): number;
  instantiate(bpId: number, parentSlot: number, anchorSlot?: number): number;
  destroyInstance(bpId: number, baseSlot: number): void;
  commit(ops: Uint32Array, f32s?: Float32Array | null, strs?: readonly string[] | null, opCount?: number): void;
  listSync(
    listSlot: number,
    bpId: number,
    keys: Int32Array,
    count: number,
    outBaseSlots: Uint32Array,
    outNewFlags?: Uint8Array,
    anchorSlot?: number
  ): number;
  branchSwitch(
    branchId: number,
    parentSlot: number,
    anchorSlot: number,
    activeBpId: number,
    mode: 0 | 1
  ): number;
  setAction(slotId: number, actionMask: number, actionId: number, itemKey?: number): void;
  setActionHandler(handler: AsterActionHandler | null): void;
  readRectCached(slotId: number, outF32x4: Float32Array): boolean;
  getNode(slotId: number): Element | Node | null;
}

declare global {
  interface AsterHostNamespace {
    readonly slot?: AsterSlotBridge;
  }
  var aster: AsterHostNamespace | undefined;
}

export declare function encodeAstb(spec: AstbSpec): Uint8Array;
export declare function decodeAstb(bytes: Uint8Array | ArrayBuffer): {
  version: number;
  nodes: AstbNodeSpec[];
  slots: number[];
  byteLength: number;
};
export declare function astbToBase64(bytes: Uint8Array): string;
