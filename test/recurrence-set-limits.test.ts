import { describe, expect, test } from "bun:test";
import {
    createRecurrenceSet,
    eachOccurrenceInterval,
    formatRecurrenceSet,
    nextOccurrence,
    occurrences,
    occurrencesBetween,
    parseRecurrenceSet,
    parseRRule,
    previousOccurrence,
} from "../src/recurrence.js";

const NY = "America/New_York";
const zoned = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(`${text}[${NY}]`);
const rejecting = (text: string, rrule = "FREQ=DAILY") =>
    parseRRule(rrule, zoned(text), { disambiguation: "reject" });

describe("Basics", () => {
    test("refuses rules with different DST policies", () => {
        const dtstart = zoned("2026-03-07T02:30");
        const set = createRecurrenceSet({
            rules: [
                parseRRule("FREQ=DAILY;COUNT=3", dtstart),
                parseRRule("FREQ=DAILY;COUNT=3", dtstart, {
                    disambiguation: "earlier",
                }),
            ],
        });
        const expected = RangeError;
        const result = () => formatRecurrenceSet(set);
        expect(result).toThrow(expected);
    });
});

describe("Edge Cases", () => {
    test("a later rejection does not abort an earlier result", () => {
        const rdate = zoned("2026-03-07T12:30");
        const start = zoned("2026-03-07T02:30");
        const set = createRecurrenceSet({
            rules: [rejecting("2026-03-07T02:30")],
            rdates: [rdate],
        });
        const expected = String(rdate);
        const result = String(nextOccurrence(set, start));
        expect(result).toBe(expected);

        const all = occurrences(set);
        expect(String(all.next().value)).toBe(String(start));
        expect(String(all.next().value)).toBe(expected);
        expect(() => all.next()).toThrow(RangeError);
        expect(() => nextOccurrence(set, rdate)).toThrow(RangeError);
    });

    test("an earlier rejection does not abort a later result", () => {
        // 02:30 on 8 March is skipped; search back from the 9th.
        const rdate = zoned("2026-03-08T12:00");
        for (const rrule of ["FREQ=DAILY", "FREQ=DAILY;COUNT=2"]) {
            const set = createRecurrenceSet({
                rules: [rejecting("2026-03-07T02:30", rrule)],
                rdates: [rdate],
            });
            const expected = String(rdate);
            const result = String(
                previousOccurrence(set, zoned("2026-03-09T00:00"))
            );
            expect(result).toBe(expected);
            expect(() => previousOccurrence(set, rdate)).toThrow(RangeError);
        }
    });

    test("a repeated hour rejects at the nearer pass", () => {
        const rule = rejecting("2026-10-31T01:30");
        const between = Temporal.ZonedDateTime.from(
            `2026-11-01T01:45-04:00[${NY}]`
        );
        const set = createRecurrenceSet({ rules: [rule], rdates: [between] });
        const expected = RangeError;
        const before = () => previousOccurrence(set, zoned("2026-11-01T12:00"));
        expect(before).toThrow(expected);
        const after = () => nextOccurrence(set, zoned("2026-10-31T12:00"));
        expect(after).toThrow(expected);
    });

    test("large extra and excluded date lists", () => {
        const first = Temporal.Instant.from("2000-01-01T00:00Z");
        const rdates = Array.from({ length: 300_000 }, (_, i) =>
            first.add({ seconds: i }).toZonedDateTimeISO("UTC")
        );
        const set = createRecurrenceSet({ rdates });
        const expected = String(rdates.at(-1));
        const result = String(
            previousOccurrence(set, first.add({ hours: 24 * 30 }))
        );
        expect(result).toBe(expected);
        const stamp = "20000101T000000Z";
        const text = `RDATE:${stamp}\nEXDATE:${Array(1_000_000).fill(stamp).join(",")}`;
        expect([...occurrences(parseRecurrenceSet(text))]).toEqual([]);
    }, 60_000);

    test("extra date queries seek instead of scanning", () => {
        const first = Temporal.Instant.from("2000-01-01T00:00Z");
        const set = createRecurrenceSet({
            rdates: Array.from({ length: 10_000 }, (_, i) =>
                first.add({ seconds: i }).toZonedDateTimeISO("UTC")
            ),
        });
        const prototype = Temporal.ZonedDateTime.prototype;
        const original = Object.getOwnPropertyDescriptor(
            prototype,
            "epochNanoseconds"
        )!;
        let reads = 0;
        Object.defineProperty(prototype, "epochNanoseconds", {
            configurable: true,
            get(this: Temporal.ZonedDateTime) {
                reads++;
                return original.get!.call(this) as bigint;
            },
        });
        try {
            const at = first.add({ seconds: 9_000 });
            const end = at.add({ seconds: 1 });
            const expected = 200;
            nextOccurrence(set, at);
            previousOccurrence(set, at);
            Array.from(occurrencesBetween(set, at, end));
            Array.from(eachOccurrenceInterval(set, at, end, { seconds: 1 }));
            const result = reads;
            expect(result).toBeLessThan(expected);
        } finally {
            Object.defineProperty(prototype, "epochNanoseconds", original);
        }
    });

    test("rejects an empty TZID and a doubled RRULE prefix", () => {
        const expected = RangeError;
        for (const text of [
            "RDATE:20260101T090000Z\nEXDATE;VALUE=DATE;TZID=:20260101",
            "DTSTART:20260101T090000Z\nRRULE:RRULE:FREQ=DAILY",
        ]) {
            const result = () => parseRecurrenceSet(text);
            expect(result).toThrow(expected);
        }
    });
});
