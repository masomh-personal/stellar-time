// Opt-in preload for `env bun test --preload ./test/timezone.polyfill.ts test/calendar*test.ts test/timezone*test.ts`.
import { Temporal as implementation } from "temporal-polyfill/full/implementation";

Object.defineProperty(globalThis, "Temporal", {
    value: implementation,
    configurable: true,
});
