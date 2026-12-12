import { Temporal as poly } from "temporal-polyfill/implementation";
Object.defineProperty(globalThis, "Temporal", {
    value: poly,
    configurable: true,
});
