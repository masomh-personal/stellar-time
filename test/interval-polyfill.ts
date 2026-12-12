// Run with: env bun test --preload ./test/interval-polyfill.ts test/interval*.test.ts
import { Temporal as implementation } from "temporal-polyfill/full/implementation";

Object.defineProperty(globalThis, "Temporal", {
    value: implementation,
    configurable: true,
});
