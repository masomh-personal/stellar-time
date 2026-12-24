import {
    createRecurrenceRule,
    occurrences,
    parseRRule,
    toRRule,
} from "stellar-time/recurrence";

const dtstart = Temporal.ZonedDateTime.from(
    "2026-01-01T09:00:00[America/New_York]"
);

// 3rd Tuesday of every month at 09:00 local time (DST-safe across EST/EDT).
const rule = createRecurrenceRule({
    dtstart,
    frequency: "monthly",
    nthWeekday: { weekday: 2, nth: 3 },
    count: 4,
});

console.log("Monthly 3rd-Tuesday standup (EST -> EDT):");
for (const occ of occurrences(rule)) {
    console.log(`  ${occ.toString()}`);
}

const serialized = toRRule(rule);
console.log(`RFC 5545 RRULE: ${serialized}`);

const roundTripped = parseRRule(serialized, dtstart);
console.log(`Round-tripped count: ${[...occurrences(roundTripped)].length}`);

// BYSETPOS picks positions from each period: the last weekday of the month.
const payday = parseRRule(
    "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2",
    dtstart
);
for (const occ of occurrences(payday)) {
    console.log(`Payday: ${occ.toPlainDate().toString()}`);
}
