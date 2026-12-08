import { gaps, instantInterval, merge, splitBy } from "stellar-time/interval";

const day = instantInterval(
    Temporal.Instant.from("2026-06-15T09:00:00Z"),
    Temporal.Instant.from("2026-06-15T17:00:00Z")
);

const bookings = [
    instantInterval(
        Temporal.Instant.from("2026-06-15T13:00:00Z"),
        Temporal.Instant.from("2026-06-15T15:00:00Z")
    ),
    instantInterval(
        Temporal.Instant.from("2026-06-15T09:30:00Z"),
        Temporal.Instant.from("2026-06-15T11:00:00Z")
    ),
    instantInterval(
        Temporal.Instant.from("2026-06-15T10:30:00Z"),
        Temporal.Instant.from("2026-06-15T12:00:00Z")
    ),
];

const busy = merge(bookings);
const free = gaps(busy, day);

console.log(`Busy blocks after merge: ${busy.length}`);
for (const b of busy) {
    console.log(`  busy: ${b.start.toString()} -> ${b.end.toString()}`);
}

console.log(`Open slots in 09:00..17:00: ${free.length}`);
for (const f of free) {
    console.log(`  free: ${f.start.toString()} -> ${f.end.toString()}`);
}

const morningChunks = splitBy(busy[0]!, { minutes: 60 });
console.log(`First busy block split into 60m slots: ${morningChunks.length}`);
