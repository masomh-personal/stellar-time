import assert from "node:assert/strict";
import {
    addBusinessDays,
    addBusinessHours,
    businessHoursBetween,
    countBusinessDays,
    createBusinessCalendar,
} from "stellar-time/business";

// Sample actual minutes once, then answer many queries by filtering the samples.
// All these transitions and windows lie on the minute lattice.
const transitions = [
    ["America/New_York", "2026-03-08T07:00Z"],
    ["America/New_York", "2026-11-01T06:00Z"],
    ["Australia/Lord_Howe", "2026-04-04T15:00Z"],
    ["Australia/Lord_Howe", "2026-10-03T15:30Z"],
    ["Pacific/Apia", "2011-12-30T10:00Z"],
    ["America/Goose_Bay", "1988-10-30T02:01Z"],
    ["Asia/Kathmandu", "1985-12-31T18:30Z"],
    ["Africa/Casablanca", "2024-03-10T02:00Z"],
];
const time = (minute) =>
    new Temporal.PlainTime(Math.floor(minute / 60), minute % 60);
let elapsed = 0;
let additions = 0;
const failures = [];
for (const [timeZone, iso] of transitions) {
    const base = Temporal.Instant.from(iso).subtract({ hours: 12 });
    const samples = Array.from({ length: 72 * 60 }, (_, minutes) => {
        const instant = base.add({ minutes });
        const local = instant.toZonedDateTimeISO(timeZone);
        return { instant, clock: local.hour * 60 + local.minute };
    });
    for (const seed of [17, 4271, 3779]) {
        let state = seed;
        const pick = (limit) => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return Math.floor((state / 2 ** 32) * limit);
        };
        for (let i = 0; i < 48; i++) {
            const open = pick(210);
            const close = open + 1 + pick(120);
            const cal = createBusinessCalendar({
                weekendDays: [],
                workingHours: { start: time(open), end: time(close), timeZone },
            });
            const lo = 360 + pick(420);
            const hi = 900 + pick(2400);
            const work = samples
                .slice(lo, hi)
                .filter(({ clock }) => open <= clock && clock < close);
            const a = samples[lo].instant;
            const b = samples[hi].instant;
            const measured = businessHoursBetween(a, b, cal).total("minutes");
            const info = { timeZone, iso, seed, i, open, close, lo, hi };
            elapsed++;
            if (measured !== work.length)
                failures.push({ ...info, measured, expected: work.length });
            if (work.length) {
                const minutes = 1 + pick(work.length);
                const expected = work[minutes - 1].instant.add({ minutes: 1 });
                const actual = addBusinessHours(
                    a,
                    { minutes },
                    cal
                ).toInstant();
                additions++;
                if (!expected.equals(actual))
                    failures.push({ ...info, minutes, actual, expected });
            }
        }
    }
}
const anchor = Temporal.PlainDate.from("2024-01-01");
const calendar = createBusinessCalendar({
    holidays: [{ kind: "fixed", month: 1, day: 1 }],
});
let cursor = anchor;
let count = 0;
for (let days = 1; days <= 1461; days++) {
    cursor = cursor.add({ days: 1 });
    if (cursor.dayOfWeek < 6 && !(cursor.day === 1 && cursor.month === 1)) {
        count++;
        assert.ok(
            addBusinessDays(anchor, count, calendar).equals(cursor),
            String(cursor)
        );
    }
    assert.equal(
        countBusinessDays(anchor, cursor, calendar),
        count,
        String(cursor)
    );
}
console.log({ elapsed, additions, days: 1461, failures: failures.length });
assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 3)));
