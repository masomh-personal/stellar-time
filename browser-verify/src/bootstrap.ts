import { hasTemporalSupport } from "stellar-time/probe";

export async function runApp() {
    const start = performance.now();
    const nativeSupported = hasTemporalSupport();
    let loadedPolyfill = false;

    if (!nativeSupported) {
        await import("temporal-polyfill/global");
        loadedPolyfill = true;
    }

    const { runFixture } = await import("./fixture.ts");
    const result = runFixture();
    const initMs = Number((performance.now() - start).toFixed(2));

    return {
        nativeSupported,
        loadedPolyfill,
        initMs,
        result,
    };
}

(
    globalThis as typeof globalThis & { __stellarBootstrap?: typeof runApp }
).__stellarBootstrap = runApp;
