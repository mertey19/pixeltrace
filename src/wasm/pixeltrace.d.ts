/* tslint:disable */
/* eslint-disable */

export class Engine {
    free(): void;
    [Symbol.dispose](): void;
    allocated_bytes(): number;
    back(): void;
    end(): number;
    finished(): boolean;
    fork(addr: number, width: number, value: number): Engine;
    frame(): Uint8Array;
    heatmap(): Uint8Array;
    info(): string;
    constructor(binary: Uint8Array, map: string);
    page_view(pixel: number, memory: number, skip: number): string;
    run(count: number, brk: number, watch: number, resume: boolean): string | undefined;
    seek(time: number): void;
    step(): void;
    time(): number;
    view(pixel: number, memory: number): string;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_engine_free: (a: number, b: number) => void;
    readonly engine_allocated_bytes: (a: number) => number;
    readonly engine_back: (a: number) => void;
    readonly engine_end: (a: number) => number;
    readonly engine_finished: (a: number) => number;
    readonly engine_fork: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly engine_frame: (a: number, b: number) => void;
    readonly engine_heatmap: (a: number, b: number) => void;
    readonly engine_info: (a: number, b: number) => void;
    readonly engine_new: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly engine_page_view: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly engine_run: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly engine_seek: (a: number, b: number) => void;
    readonly engine_step: (a: number) => void;
    readonly engine_time: (a: number) => number;
    readonly engine_view: (a: number, b: number, c: number, d: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export2: (a: number, b: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number, d: number) => number;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
