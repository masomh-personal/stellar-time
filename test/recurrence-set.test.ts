import { describe, expect, test } from "bun:test";
import { createBusinessCalendar } from "../src/business.js";
import { eachAvailableSlot } from "../src/availability.js";
import {
    createRecurrenceRule,
    createRecurrenceSet,
    eachOccurrenceInterval,
    formatRecurrenceSet,
    nextOccurrence,
    occurrences,
    occurrencesBetween,
    parseRecurrenceSet,
    parseRRule,
    previousOccurrence,
    toRRule,
    type RecurrenceSet,
} from "../src/recurrence.js";
import { describeRecurrence } from "../src/recurrence-description.js";

const zoned = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(text);
const NY = "America/New_York";
const start = zoned(`2026-01-01T09:00[${NY}]`);
const strings = (values: Iterable<Temporal.ZonedDateTime>): string[] =>
    Array.from(values, String);

// The nth weekday of a month or year found by listing every day of it.
function bruteForce(
    selectors: readonly { weekday: number; nth: number }[],
    scope: "month" | "year",
    years: number
): string[] {
    const found: string[] = [];
    const days: Temporal.PlainDate[] = [];
    let date = start.toPlainDate();
    while (date.year < start.year + years) {
        days.push(date);
        date = date.add({ days: 1 });
    }
    const key = (d: Temporal.PlainDate): string =>
        scope === "month" ? `${d.year}-${d.month}` : String(d.year);
    for (const day of days) {
        const same = days.filter(
            (d) => key(d) === key(day) && d.dayOfWeek === day.dayOfWeek
        );
        const index = same.findIndex((d) => d.equals(day));
        if (
            selectors.some(
                ({ weekday, nth }) =>
                    weekday === day.dayOfWeek &&
                    (nth > 0 ? index === nth - 1 : index - same.length === nth)
            )
        ) {
            found.push(String(day));
        }
    }
    return found;
}

describe("Basics", () => {
    test("nthWeekdays matches a day-by-day model", () => {
        const monthly = [
            { weekday: 2, nth: 1 },
            { weekday: 2, nth: 3 },
            { weekday: 5, nth: -1 },
            { weekday: 5, nth: 4 },
            { weekday: 1, nth: -5 },
            { weekday: 7, nth: 5 },
        ] as const;
        const yearly = [
            { weekday: 1, nth: 53 },
            { weekday: 4, nth: -53 },
            { weekday: 3, nth: 20 },
            { weekday: 6, nth: -2 },
        ] as const;
        for (const [frequency, selectors, scope] of [
            ["monthly", monthly, "month"],
            ["yearly", yearly, "year"],
        ] as const) {
            const rule = createRecurrenceRule({
                dtstart: start,
                frequency,
                nthWeekdays: selectors,
                until: zoned(`2035-12-31T23:00[${NY}]`),
            });
            const expected = bruteForce(selectors, scope, 10);
            const result = Array.from(occurrences(rule), (value) =>
                String(value.toPlainDate())
            );
            expect(result).toEqual(expected);
        }
    });

    test("RRULE round-trips several ordinals", () => {
        const expected = "FREQ=MONTHLY;BYDAY=1TU,3TU";
        const result = toRRule(parseRRule(expected, start));
        expect(result).toBe(expected);
        expect(parseRRule("FREQ=MONTHLY;BYDAY=3TU", start).nthWeekday).toEqual({
            weekday: 2,
            nth: 3,
        });
    });

    test("describes rules and sets", () => {
        const describe_ = (rrule: string): string =>
            describeRecurrence(parseRRule(rrule, start));
        const expected = [
            "Every month on the 1st and 3rd Tuesday at 09:00",
            "Every day at 09:00",
            "Every 2 weeks on Monday and Friday at 09:00, starting 2026-01-01, 5 times",
            "Every week on Thursday at 09:00",
            "Every month on the 1st at 09:00",
            "Every year on January 1 at 09:00, until 2028-01-01 09:00",
            "Every month on every Monday, keeping only the last of those dates in each month at 09:00",
            "Every year on the last Sunday of March at 09:00",
            "Every day, only on Monday in June at 09:00",
            "Every month on every Friday that falls on the 13th day of the month at 09:00",
        ];
        const result = [
            "FREQ=MONTHLY;BYDAY=1TU,3TU",
            "FREQ=DAILY",
            "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=5",
            "FREQ=WEEKLY",
            "FREQ=MONTHLY",
            "FREQ=YEARLY;UNTIL=20280101T140000Z",
            "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-1",
            "FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
            "FREQ=DAILY;BYMONTH=6;BYDAY=MO",
            "FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13",
        ].map(describe_);
        expect(result).toEqual(expected);

        const set = createRecurrenceSet({
            rules: [parseRRule("FREQ=DAILY", start)],
            rdates: [start.add({ hours: 3 })],
            exdates: [Temporal.PlainDate.from("2026-01-02")],
        });
        expect(describeRecurrence(set)).toBe(
            "Every day at 09:00; also on 2026-01-01 12:00, except 2026-01-02"
        );
    });

    test("eachOccurrenceInterval output is usable as busy", () => {
        const calendar = createBusinessCalendar({
            workingHours: {
                start: Temporal.PlainTime.from("09:00"),
                end: Temporal.PlainTime.from("12:00"),
                timeZone: NY,
            },
        });
        const end = start.add({ hours: 3 });
        const rule = parseRRule("FREQ=DAILY", start.add({ hours: 1 }));
        const expected = ["09:00:00", "11:00:00"];
        const result = Array.from(
            eachAvailableSlot(start, end, {
                calendar,
                duration: { hours: 1 },
                busy: eachOccurrenceInterval(rule, start, end, { hours: 1 }),
            }),
            (slot) => String(slot.start.toPlainTime())
        );
        expect(result).toEqual(expected);
    });
});

function buildSet(): RecurrenceSet {
    return createRecurrenceSet({
        rules: [
            parseRRule("FREQ=DAILY;INTERVAL=3;COUNT=20", start),
            parseRRule("FREQ=WEEKLY;BYDAY=TH,SU", start, {
                exdates: [Temporal.PlainDate.from("2026-01-11")],
            }),
        ],
        rdates: [
            zoned(`2026-01-05T13:00[${NY}]`),
            zoned("2026-01-07T14:00[UTC]"),
            zoned(`2025-12-30T09:00[${NY}]`),
        ],
        exdates: [
            Temporal.PlainDate.from("2026-01-04"),
            zoned("2026-01-18T14:00[UTC]"),
        ],
    });
}

describe("Edge Cases", () => {
    test("sets merge, deduplicate and exclude like a model", () => {
        const set = buildSet();
        const until = zoned(`2026-04-01T00:00[${NY}]`);
        const every = [
            ...set.rules.flatMap((rule) => [
                ...occurrencesBetween(rule, rule.dtstart, until),
            ]),
            ...set.rdates,
        ];
        const excluded = (value: Temporal.ZonedDateTime): boolean =>
            String(value.toPlainDate()) === "2026-01-04" ||
            value.toInstant().equals("2026-01-18T14:00Z");
        const expected = [
            ...new Set(
                every
                    .filter((value) => !excluded(value))
                    .sort(Temporal.ZonedDateTime.compare)
                    .map(String)
            ),
        ];
        const first = set.rdates[0]!;
        const result = strings(occurrencesBetween(set, first, until));
        expect(result).toEqual(expected);
        expect(strings(occurrencesBetween(set, start, until))).toEqual(
            expected.slice(1)
        );

        // next and previous walk the same list.
        const forward: string[] = [];
        let next = nextOccurrence(set, first, { inclusive: true });
        while (next && Temporal.ZonedDateTime.compare(next, until) <= 0) {
            forward.push(String(next));
            next = nextOccurrence(set, next);
        }
        expect(forward).toEqual(expected);
        const backward: string[] = [];
        let last = previousOccurrence(set, until, { inclusive: true });
        while (last) {
            backward.unshift(String(last));
            last = previousOccurrence(set, last);
        }
        expect(backward).toEqual(expected);
    });

    test("intervals overlap a window that does not line up", () => {
        const rule = parseRRule("FREQ=DAILY", start);
        const from = start.add({ days: 2, minutes: 45 });
        const to = start.add({ days: 5, minutes: 1 });
        for (const minutes of [30, 46, 60, 1500]) {
            const expected = Array.from({ length: 8 }, (_, i) =>
                start.add({ days: i })
            )
                .filter(
                    (at) =>
                        Temporal.ZonedDateTime.compare(
                            at.add({ minutes }),
                            from
                        ) > 0 && Temporal.ZonedDateTime.compare(at, to) < 0
                )
                .map(String);
            const result = Array.from(
                eachOccurrenceInterval(rule, from, to, { minutes }),
                (interval) => String(interval.start)
            );
            expect(result).toEqual(expected);
        }
        expect([
            ...eachOccurrenceInterval(rule, from, from, { hours: 48 }),
        ]).toEqual([]);
    });

    test("parses folded CRLF text with every value form", () => {
        const set = parseRecurrenceSet(
            [
                `DTSTART;TZID=${NY}:20260101T090000`,
                "RRULE:FREQ=DAILY;",
                " COUNT=5",
                "RDATE:20260110T090000",
                "RDATE:20260112T140000Z",
                "EXDATE;VALUE=DATE:20260102",
                "EXDATE:20260103T090000,20260104T090000",
            ].join("\r\n")
        );
        const expected = [1, 5, 10, 12];
        const result = Array.from(occurrences(set), (value) => value.day);
        expect(result).toEqual(expected);
    });

    test("format round-trips occurrences, including a repeated hour", () => {
        const dtstart = zoned(`2026-10-30T01:30[${NY}]`);
        const set = createRecurrenceSet({
            rules: [
                parseRRule("FREQ=DAILY;COUNT=5", dtstart, {
                    exdates: [Temporal.PlainDate.from("2026-10-31")],
                }),
            ],
            rdates: [
                zoned(`2026-11-01T01:30-05:00[${NY}]`),
                zoned(`2026-11-09T08:00[${NY}]`),
            ],
            exdates: [zoned(`2026-11-02T01:30[${NY}]`)],
        });
        const expected = strings(occurrences(set));
        const text = formatRecurrenceSet(set);
        const result = strings(occurrences(parseRecurrenceSet(text)));
        expect(result).toEqual(expected);
        expect(text).toContain("RDATE:20261101T063000Z");

        const bare = createRecurrenceSet({
            rdates: [
                zoned(`2026-11-09T08:00[${NY}]`),
                zoned(`2026-11-01T01:30-05:00[${NY}]`),
            ],
        });
        const parsed = parseRecurrenceSet(formatRecurrenceSet(bare));
        expect(strings(occurrences(parsed))).toEqual(
            strings(occurrences(bare))
        );
    });

    test("refuses to format what text cannot keep", () => {
        const fold = zoned(`2026-11-01T01:30-05:00[${NY}]`);
        const daily = parseRRule("FREQ=DAILY", start);
        const excluding = parseRRule("FREQ=DAILY", start, { exdates: [start] });
        const sets = [
            { rules: [daily, parseRRule("FREQ=DAILY", fold)] },
            { rules: [daily, excluding] },
            { rules: [excluding], rdates: [start] },
            { rules: [parseRRule("FREQ=DAILY", fold)] },
            { rdates: [start.add({ nanoseconds: 1 })] },
            { rdates: [fold] },
        ];
        const expected = RangeError;
        for (const options of sets) {
            const result = () =>
                formatRecurrenceSet(createRecurrenceSet(options));
            expect(result).toThrow(expected);
        }
    });

    test("rejects invalid sets, text and selectors", () => {
        const texts = [
            "EXRULE:FREQ=DAILY",
            "DTSTART:20260101T090000\nRRULE:FREQ=DAILY",
            "RRULE:FREQ=DAILY",
            "RDATE;VALUE=DATE:20260101",
            "RDATE;VALUE=PERIOD:20260101T090000Z/PT1H",
            "RDATE;LANGUAGE=en:20260101T090000Z",
            "RDATE:20260101T090000",
            "DTSTART:20260101T090000Z\nDTSTART:20260101T090000Z\nRDATE:20260101T090000Z",
            "DTSTART:20260101T090000Z",
            "RDATE:20260230T090000Z",
            "nonsense",
        ];
        const expected = RangeError;
        for (const text of texts) {
            const result = () => parseRecurrenceSet(text);
            expect(result).toThrow(expected);
        }
        expect(() =>
            parseRecurrenceSet("DTSTART:20260101T090000Z", { dtstart: start })
        ).toThrow(RangeError);
        expect(() => createRecurrenceSet({})).toThrow(RangeError);
        expect(() =>
            createRecurrenceSet({
                rules: [
                    parseRRule("FREQ=DAILY", start),
                    parseRRule("FREQ=DAILY", start.withTimeZone("UTC")),
                ],
            })
        ).toThrow(RangeError);
        expect(() => parseRRule("FREQ=MONTHLY;BYDAY=MO,1TU", start)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=MONTHLY;BYDAY=6MO", start)).toThrow(
            RangeError
        );
        expect(() => parseRRule("FREQ=WEEKLY;BYDAY=1MO,2MO", start)).toThrow(
            RangeError
        );
        expect(() => describeRecurrence({} as RecurrenceSet)).toThrow(
            TypeError
        );
        expect(() => occurrences({} as RecurrenceSet)).toThrow(TypeError);
    });
});
