import { afterEach, describe, expect, test } from "bun:test";
import { assertTemporalSupport, hasTemporalSupport } from "../src/probe.js";

describe("probe", () => {
    const originalTemporal = globalThis.Temporal;

    afterEach(() => {
        Object.defineProperty(globalThis, "Temporal", {
            value: originalTemporal,
            writable: true,
            configurable: true,
        });
    });

    test("hasTemporalSupport returns true in native Stage 4 Temporal runtime", () => {
        expect(hasTemporalSupport()).toBe(true);
    });

    test("assertTemporalSupport does not throw when Stage 4 Temporal is present", () => {
        expect(() => assertTemporalSupport()).not.toThrow();
    });

    test("hasTemporalSupport returns false when globalThis.Temporal is missing", () => {
        Object.defineProperty(globalThis, "Temporal", {
            value: undefined,
            writable: true,
            configurable: true,
        });
        expect(hasTemporalSupport()).toBe(false);
        expect(() => assertTemporalSupport()).toThrow(
            /temporal-polyfill\/global/
        );
    });

    test("hasTemporalSupport rejects stale pre-Stage-4 shim lacking getTimeZoneTransition", () => {
        Object.defineProperty(globalThis, "Temporal", {
            value: {
                ZonedDateTime: {
                    prototype: {},
                },
            },
            writable: true,
            configurable: true,
        });
        expect(hasTemporalSupport()).toBe(false);
        expect(() => assertTemporalSupport()).toThrow(/Stage 4 Temporal API/);
    });
});
