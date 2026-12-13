export async function runMissingTemporal() {
    const hadNative = typeof globalThis.Temporal !== "undefined";
    try {
        delete (globalThis as { Temporal?: unknown }).Temporal;
    } catch {
        Object.defineProperty(globalThis, "Temporal", {
            value: undefined,
            configurable: true,
            writable: true,
        });
    }

    const removed = typeof globalThis.Temporal === "undefined";
    const { hasTemporalSupport, assertTemporalSupport } =
        await import("stellar-time/probe");

    const hasSupport = hasTemporalSupport();
    let threwActionableError = false;
    let errorMessage = "";
    try {
        assertTemporalSupport();
    } catch (error) {
        threwActionableError =
            error instanceof Error &&
            error.message.includes("temporal-polyfill/global");
        errorMessage = error instanceof Error ? error.message : String(error);
    }

    const globalUnmutated = typeof globalThis.Temporal === "undefined";

    return {
        hadNative,
        removed,
        hasSupport,
        threwActionableError,
        errorMessage,
        globalUnmutated,
    };
}

(
    globalThis as typeof globalThis & {
        __stellarMissingTemporal?: typeof runMissingTemporal;
    }
).__stellarMissingTemporal = runMissingTemporal;
