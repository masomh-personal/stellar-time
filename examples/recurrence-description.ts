import { createRecurrenceSet, parseRRule } from "stellar-time/recurrence";
import { describeRecurrence } from "stellar-time/recurrence-description";

const start = Temporal.ZonedDateTime.from("2026-06-02T09:00[Europe/London]");

for (const rrule of [
    "FREQ=MONTHLY;BYDAY=1TU,3TU",
    "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=10",
    "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1",
]) {
    console.log(describeRecurrence(parseRRule(rrule, start)));
}

const set = createRecurrenceSet({
    rules: [parseRRule("FREQ=WEEKLY;BYDAY=TU", start)],
    exdates: [Temporal.PlainDate.from("2026-12-29")],
});
console.log(describeRecurrence(set));
