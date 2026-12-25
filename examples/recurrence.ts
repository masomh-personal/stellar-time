import {
    createRecurrenceRule,
    eachOccurrenceInterval,
    occurrences,
    parseRecurrenceSet,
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

// A set: two rules' worth of RFC 5545 lines, with a cancelled and an extra date.
const series = parseRecurrenceSet(
    [
        "DTSTART;TZID=America/New_York:20260106T090000",
        "RRULE:FREQ=MONTHLY;BYDAY=1TU,3TU;COUNT=4",
        "EXDATE:20260120T090000",
        "RDATE:20260122T090000",
    ].join("\n")
);
for (const occ of occurrences(series)) {
    console.log(`Review: ${occ.toPlainDate().toString()}`);
}

// Occurrences as intervals, ready to pass to eachAvailableSlot as busy time.
const [firstBusy] = eachOccurrenceInterval(
    series,
    dtstart,
    dtstart.add({ months: 1 }),
    { hours: 1 }
);
console.log(`Busy until: ${firstBusy?.end.toString()}`);
