import { Temporal as polyfillTemporal } from "temporal-polyfill/implementation";

export async function runForcedPolyfill() {
    const start = performance.now();
    const hadNative = typeof globalThis.Temporal !== "undefined";
    const original = globalThis.Temporal;

    Object.defineProperty(globalThis, "Temporal", {
        value: polyfillTemporal,
        configurable: true,
        writable: true,
    });

    const polyfillActive =
        globalThis.Temporal === polyfillTemporal &&
        (!hadNative || globalThis.Temporal !== original);

    const { runFixture } = await import("./fixture.ts");
    const result = runFixture();
    const initMs = Number((performance.now() - start).toFixed(2));

    return {
        hadNative,
        polyfillActive,
        initMs,
        result,
    };
}

(
    globalThis as typeof globalThis & {
        __stellarForcedPolyfill?: typeof runForcedPolyfill;
    }
).__stellarForcedPolyfill = runForcedPolyfill;
