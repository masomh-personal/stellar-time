import { assertTemporalSupport, hasTemporalSupport } from "stellar-time/probe";

// Startup capability check before mounting date/time features.
const supported = hasTemporalSupport();
console.log(`Stage 4 Temporal available: ${supported}`);

assertTemporalSupport();
console.log("Runtime assertion passed: ready for native Temporal operations.");
