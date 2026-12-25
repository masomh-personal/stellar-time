import { describe, expect, test } from "bun:test";
import { eachAvailableSlot } from "../src/availability.js";
import { createBusinessCalendar } from "../src/business.js";
import { parseCron } from "../src/cron.js";
import { format, formatRange } from "../src/format.js";
import { easterHoliday } from "../src/holidays.js";
import {
    createRecurrenceRule,
    createRecurrenceSet,
    eachOccurrenceInterval,
    formatRecurrenceSet,
    occurrences,
    parseRecurrenceSet,
    parseRRule,
    previousOccurrence,
} from "../src/recurrence.js";
import { describeRecurrence } from "../src/recurrence-description.js";

const start = Temporal.ZonedDateTime.from("2026-01-01T09:00:30[UTC]");
const plain = (text: string): string => text.replace(/\s/g, " ");
const date = Temporal.PlainDate.from("2026-06-15");

describe("Basics", () => {
    test("describes the remaining wordings", () => {
        const describeRule = (rrule: string): string =>
            describeRecurrence(parseRRule(rrule, start));
        const at = "at 09:00:30";
        const expected = [
            `Every day, only on the 2nd to last and 3rd to last of the month ${at}`,
            `Every week on Thursday, only on the 11th of the month, only in June ${at}`,
            `Every 2 weeks on Sunday ${at}, with weeks starting on Sunday, starting 2026-01-01`,
            `Every month on every Monday in June ${at}`,
            `Every month on the 22nd and 23rd day ${at}`,
            `Every month on the 1st of June ${at}`,
            `Every year on the 2nd day of every month ${at}`,
            `Every year on the 1st of March ${at}`,
            `Every year on the 20th Monday of the year ${at}`,
            `Every year on every Friday that falls on the 13th day of every month ${at}`,
            `Every month on every Friday that falls on the 13th day of June ${at}`,
            `Every day ${at}, starting 2026-01-01, 1 time`,
        ];
        const result = [
            "FREQ=DAILY;BYMONTHDAY=-2,-3",
            "FREQ=WEEKLY;BYMONTHDAY=11;BYMONTH=6",
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU;WKST=SU",
            "FREQ=MONTHLY;BYDAY=MO;BYMONTH=6",
            "FREQ=MONTHLY;BYMONTHDAY=23,22",
            "FREQ=MONTHLY;BYMONTH=6",
            "FREQ=YEARLY;BYMONTHDAY=2",
            "FREQ=YEARLY;BYMONTH=3",
            "FREQ=YEARLY;BYDAY=20MO",
            "FREQ=YEARLY;BYDAY=FR;BYMONTHDAY=13",
            "FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13;BYMONTH=6",
            "FREQ=DAILY;COUNT=1",
        ].map(describeRule);
        expect(result).toEqual(expected);
    });

    test("describes exact exclusions and sets without rules", () => {
        const excluding = parseRRule("FREQ=DAILY", start, {
            exdates: [start.add({ days: 1 })],
        });
        const later = parseRRule("FREQ=DAILY", start.add({ days: 3 }));
        const expected = [
            "On 2026-01-01 09:00:30",
            "Every day at 09:00:30, starting 2026-01-01, except 2026-01-02 09:00:30; Every day at 09:00:30, starting 2026-01-04",
        ];
        const result = [
            describeRecurrence(createRecurrenceSet({ rdates: [start] })),
            describeRecurrence(
                createRecurrenceSet({ rules: [excluding, later] })
            ),
        ];
        expect(result).toEqual(expected);
    });
});

describe("Edge Cases", () => {
    test("formatRange keeps long zone names and time styles", () => {
        const from = Temporal.ZonedDateTime.from(
            "2026-11-01T00:00[America/New_York]"
        );
        const to = from.add({ hours: 4 });
        const expected = [
            /Eastern Daylight Time – .*Eastern Standard Time$/,
            /GMT-4 – .*GMT-5$/,
            /Eastern Daylight Time – .*Eastern Standard Time$/,
        ];
        const result = [
            formatRange(from, to, { hour: "numeric", timeZoneName: "long" }),
            formatRange(from, to, {
                hour: "numeric",
                timeZoneName: "shortOffset",
            }),
            formatRange(from, to, { timeStyle: "full" }),
        ].map(plain);
        result.forEach((text, i) => expect(text).toMatch(expected[i]!));
    });

    test("formatRange defaults per value type", () => {
        const time = Temporal.PlainTime.from("09:00");
        const month = Temporal.PlainYearMonth.from("2026-06");
        const expected = ["9:00:00 AM", "6/2026", "6/15/2026, 9:00:00 AM"];
        const result = [
            formatRange(time, time),
            formatRange(month, month),
            formatRange(date.toPlainDateTime(time), date.toPlainDateTime(time)),
        ].map(plain);
        expect(result).toEqual(expected);
    });

    test("invalid ranges and options", () => {
        const expected = TypeError;
        for (const result of [
            () => formatRange("2026" as never, "2027" as never),
            () =>
                formatRange(date, date, {
                    fractionalSecondDigits: "1" as never,
                }),
            () => formatRange(date, date, { locale: 1 as never }),
        ]) {
            expect(result).toThrow(expected);
        }
    });

    test("Greek standalone month and Gaelic short month", () => {
        const expected = ["Μάρτιος", "Màrt 2026"];
        const value = Temporal.PlainDate.from("2026-03-15");
        const result = [
            format(value, "MMMM", { locale: "el" }),
            format(value, "MMM YYYY", { locale: "gd" }),
        ];
        expect(result).toEqual(expected);
    });

    test("recurrence argument validation", () => {
        const rule = parseRRule("FREQ=MONTHLY", start);
        const base = { dtstart: start, frequency: "monthly" } as const;
        const nth = (value: unknown) => () =>
            createRecurrenceRule({ ...base, nthWeekdays: value as never });
        const expected = [
            TypeError,
            TypeError,
            RangeError,
            RangeError,
            TypeError,
            TypeError,
            TypeError,
            RangeError,
            TypeError,
            RangeError,
            RangeError,
            RangeError,
            RangeError,
            RangeError,
        ];
        const result = [
            nth("1MO"),
            nth([null]),
            nth([{ weekday: 1, nth: 0 }]),
            () =>
                createRecurrenceRule({
                    ...base,
                    byWeekday: [1],
                    nthWeekdays: [{ weekday: 1, nth: 1 }],
                }),
            () => createRecurrenceSet(undefined as never),
            () => createRecurrenceSet({ rules: {} as never }),
            () => formatRecurrenceSet(rule as never),
            () => eachOccurrenceInterval(rule, start, start, { hours: 0 }),
            () => parseRecurrenceSet(1 as never),
            () => parseRecurrenceSet("RDATE:20260101T090000Z;x"),
            () => parseRecurrenceSet("RDATE;TZID=UTC:20260101T090000Z"),
            () => parseRecurrenceSet("RDATE;TZID=UTC;TZID=UTC:20260101T090000"),
            () =>
                parseRecurrenceSet(
                    "DTSTART:20260101T090000Z,20260102T090000Z\nRRULE:FREQ=DAILY"
                ),
            () =>
                formatRecurrenceSet(
                    createRecurrenceSet({
                        rdates: [start.with({ year: 10_000, second: 0 })],
                    })
                ),
        ];
        result.forEach((run, i) => expect(run).toThrow(expected[i]!));
    });

    test("quoted TZID, disambiguation and offset zones", () => {
        const text =
            'DTSTART;TZID="+05:00":20260101T090000\nRRULE:FREQ=DAILY;COUNT=2\nEXDATE;VALUE=DATE:20260102';
        const set = parseRecurrenceSet(text, { disambiguation: "later" });
        const expected = text.replaceAll("\n", "|");
        const result = formatRecurrenceSet(set).replaceAll("\n", "|");
        expect(result).toBe(expected);
        expect([...occurrences(set)]).toHaveLength(1);
    });

    test("previousOccurrence of a set with nothing before", () => {
        const set = createRecurrenceSet({ rdates: [start] });
        const expected = null;
        const result = previousOccurrence(set, start);
        expect(result).toBe(expected);
    });

    test("unnamed Easter rule, cron wildcard fields and open calendars", () => {
        const expected: unknown[] = [false, "intervals"];
        const calendar = createBusinessCalendar();
        const result: unknown[] = [
            "name" in easterHoliday(1),
            parseCron("* 0 0 * * *", { repeatedTimes: "intervals" })
                .repeatedTimes,
        ];
        expect(result).toEqual(expected);
        expect(() =>
            eachAvailableSlot(start, start, {
                open: [],
                calendars: [calendar],
                duration: { hours: 1 },
            } as never)
        ).toThrow(TypeError);
        expect(() =>
            eachAvailableSlot(start, start, undefined as never)
        ).toThrow(TypeError);
    });

    test("non-rules, named Easter rules and a calendar that never opens", () => {
        const calendar = createBusinessCalendar({
            workingSchedule: {
                timeZone: "UTC",
                weekly: { 1: [{ start: "09:00", end: "10:00" }] },
            },
        });
        const rule = easterHoliday(1, "Easter Monday", {
            tradition: "orthodox",
        });
        const expected: unknown[] = ["Easter Monday", null, 0];
        const tuesday = Temporal.Instant.from("2026-06-18T00:00Z");
        const result: unknown[] = [
            rule.name,
            rule.kind === "custom" ? rule.resolve(10_000) : "not custom",
            Array.from(
                eachAvailableSlot(tuesday, tuesday.add({ hours: 24 }), {
                    calendars: [calendar, createBusinessCalendar()],
                    duration: { hours: 1 },
                })
            ).length,
        ];
        expect(result).toEqual(expected);
        expect(() => createRecurrenceSet({ rules: [{}] as never })).toThrow(
            TypeError
        );
    });
});
