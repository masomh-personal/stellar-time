// The global shim retains native Temporal on newer Node versions.
import { Temporal } from "temporal-polyfill/implementation";

Object.defineProperty(globalThis, "Temporal", {
    value: Temporal,
    configurable: true,
    writable: true,
});
