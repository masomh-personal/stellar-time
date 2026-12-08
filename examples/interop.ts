import {
    fromDate,
    fromUnixMilliseconds,
    fromUnixSeconds,
    toDate,
    toUnixMilliseconds,
    toUnixSeconds,
} from "stellar-time/interop";

const legacyDate = new Date("2026-06-15T16:30:00.000Z");
const instant = fromDate(legacyDate);

console.log(`From Date: ${instant.toString()}`);
console.log(`Back to Date: ${toDate(instant).toISOString()}`);

const unixSec = toUnixSeconds(instant);
const unixMs = toUnixMilliseconds(instant);
console.log(`Unix seconds: ${unixSec}`);
console.log(`Unix ms: ${unixMs}`);
console.log(`Round-trip seconds: ${fromUnixSeconds(unixSec).toString()}`);
console.log(`Round-trip ms: ${fromUnixMilliseconds(unixMs).toString()}`);
