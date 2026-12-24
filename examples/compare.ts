import {
    clamp,
    isBetween,
    isPast,
    max,
    min,
    sortAsc,
} from "stellar-time/compare";

const windowStart = Temporal.PlainDate.from("2026-06-01");
const windowEnd = Temporal.PlainDate.from("2026-06-30");

const candidates = [
    Temporal.PlainDate.from("2026-07-04"),
    Temporal.PlainDate.from("2026-05-20"),
    Temporal.PlainDate.from("2026-06-15"),
];

const ordered = sortAsc(candidates);
console.log(`Sorted: ${ordered.map((d) => d.toString()).join(", ")}`);
console.log(`Earliest: ${min(candidates).toString()}`);
console.log(`Latest: ${max(candidates).toString()}`);

const clamped = ordered.map((d) => clamp(d, windowStart, windowEnd));
console.log(`Clamped to June: ${clamped.map((d) => d.toString()).join(", ")}`);
console.log(
    `2026-06-15 in [June 1, June 30): ${isBetween(
        Temporal.PlainDate.from("2026-06-15"),
        windowStart,
        windowEnd,
        "[)"
    )}`
);

// Inject `now` for deterministic results; it defaults to the system clock.
console.log(`Window has started: ${isPast(windowStart, { now: windowEnd })}`);
