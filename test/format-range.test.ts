import { describe, expect, test } from "bun:test";
import { format, formatRange } from "../src/format.js";
import { listTimeZones } from "../src/timezone.js";

const date = (text: string): Temporal.PlainDate =>
    Temporal.PlainDate.from(text);
const zoned = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(text);
// ICU separates range parts with thin spaces.
const plain = (text: string): string => text.replace(/\s/g, " ");
const medium = { dateStyle: "medium" } as const;

describe("Basics", () => {
    test("shared parts of dates and year-months", () => {
        const expected = ["Jun 15 – 18, 2026", "Jun – Aug 2026"];
        const result = [
            formatRange(date("2026-06-15"), date("2026-06-18"), medium),
            formatRange(
                Temporal.PlainYearMonth.from("2026-06"),
                Temporal.PlainYearMonth.from("2026-08"),
                { month: "short", year: "numeric" }
            ),
        ].map(plain);
        expect(result).toEqual(expected);
    });

    test("zoned values and instants", () => {
        const start = zoned("2026-06-15T09:00[America/New_York]");
        const end = start.add({ hours: 2 });
        const expected = "9:00 – 11:00 AM";
        const options = { timeStyle: "short" } as const;
        const result = [
            formatRange(start, end, options),
            formatRange(start.toInstant(), end.toInstant(), {
                ...options,
                timeZone: "America/New_York",
            }),
        ].map(plain);
        expect(result).toEqual([expected, expected]);
    });

    test("Greek months are nominative without a day", () => {
        const expected = ["Μάρτιος 2026", "15 Μαρτίου 2026", "Μαρ 2026"];
        const value = date("2026-03-15");
        const result = [
            format(value, "MMMM YYYY", { locale: "el" }),
            format(value, "D MMMM YYYY", { locale: "el-CY" }),
            format(value, "MMM YYYY", { locale: "el" }),
        ];
        expect(result).toEqual(expected);
    });
});

describe("Edge Cases", () => {
    test("a repeated hour names both zones", () => {
        const start = zoned("2026-11-01T01:30-04:00[America/New_York]");
        const end = zoned("2026-11-01T01:30-05:00[America/New_York]");
        const expected = "1:30 AM EDT – 1:30 AM EST";
        const result = plain(formatRange(start, end, { timeStyle: "short" }));
        expect(result).toBe(expected);
    });

    test("a skipped hour labels each end", () => {
        const start = zoned("2026-03-08T01:00[America/New_York]");
        const expected = /EST – .*EDT$/;
        const result = plain(formatRange(start, start.add({ hours: 2 })));
        expect(result).toMatch(expected);
    });

    test("generic zone names fall back to distinct ones", () => {
        const start = zoned("2026-11-01T00:00[America/New_York]");
        const expected = /EDT – .*EST$/;
        const result = plain(
            formatRange(start, start.add({ hours: 4 }), {
                hour: "numeric",
                timeZoneName: "shortGeneric",
            })
        );
        expect(result).toMatch(expected);
    });

    test("equal ends and non-ISO calendars", () => {
        const value = date("2026-06-15").withCalendar("hebrew");
        const expected = 1;
        const result = formatRange(value, value, medium).split("–").length;
        expect(result).toBe(expected);
    });

    test("rejects reversed, mixed and incompatible input", () => {
        const a = date("2026-06-15");
        const b = date("2026-06-18");
        const z = zoned("2026-06-15T09:00[UTC]");
        const expected = [
            RangeError,
            TypeError,
            RangeError,
            RangeError,
            RangeError,
            RangeError,
            RangeError,
            TypeError,
        ];
        const result = [
            () => formatRange(b, a),
            () => formatRange(a as never, z as never),
            () => formatRange(a, b.withCalendar("hebrew")),
            () => formatRange(a, b, { hour: "numeric" }),
            () => formatRange(z.toInstant(), z.toInstant()),
            () => formatRange(z, z.withTimeZone("Europe/Paris")),
            () =>
                formatRange(a.toPlainDateTime(), b.toPlainDateTime(), {
                    timeStyle: "full",
                }),
            () => formatRange(a, b, { hour12: "no" as never }),
        ];
        result.forEach((run, i) => expect(run).toThrow(expected[i]!));
    });

    test("reversed values closer than a millisecond", () => {
        const time = Temporal.PlainTime.from("09:00:00.000000002");
        const expected = RangeError;
        const result = () =>
            formatRange(time, time.subtract({ nanoseconds: 1 }));
        expect(result).toThrow(expected);
    });
});

describe("Basics: listTimeZones", () => {
    test("modern sorted names without Etc or duplicates", () => {
        const result = listTimeZones();
        const expected = [...new Set(result)].sort();
        expect(result).toEqual(expected);
        expect(result).toContain("UTC");
        expect(result).toContain("Europe/Kyiv");
        expect(result).not.toContain("Europe/Kiev");
        expect(result).not.toContain("Asia/Calcutta");
        expect(result.filter((id) => id.startsWith("Etc/"))).toEqual([]);
        for (const id of result) {
            expect(() => Temporal.Now.zonedDateTimeISO(id)).not.toThrow();
        }
    });
});

describe("Edge Cases: option conflicts", () => {
    test("do not depend on whether the offset changes", () => {
        const start = zoned("2026-11-01T00:00[America/New_York]");
        const options = {
            timeStyle: "short",
            timeZoneName: "short",
        } as const;
        const expected = TypeError;
        for (const hours of [0, 4]) {
            const result = () =>
                formatRange(start, start.add({ hours }), options);
            expect(result).toThrow(expected);
        }
    });
});
