import { describe, expect, test } from "bun:test";
import {
    createRecurrenceSet,
    eachOccurrenceInterval,
    parseRRule,
} from "../src/recurrence.js";

const NY = "America/New_York";
const MINUTE = 60_000_000_000n;
const zoned = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(`${text}[${NY}]`);

// The instants of a wall time on every `every`th day, straight from `Temporal`.
function daily(
    first: string,
    every: number,
    days: number
): Temporal.ZonedDateTime[] {
    const wall = Temporal.PlainDateTime.from(first);
    return Array.from({ length: Math.ceil(days / every) }, (_, i) =>
        wall.add({ days: i * every }).toZonedDateTime(NY)
    );
}

type Span = readonly [start: bigint, end: bigint];

function overlapping(
    starts: readonly Temporal.ZonedDateTime[],
    from: bigint,
    to: bigint,
    length: bigint
): Span[] {
    const unique = new Set(starts.map((start) => start.epochNanoseconds));
    return [...unique]
        .filter((ns) => ns + length > from && ns < to)
        .sort((a, b) => Number(a - b))
        .map((ns) => [ns, ns + length]);
}

const rdates = [zoned("2026-03-08T01:45"), zoned("2026-11-01T00:50")];
const excluded = [zoned("2026-03-09T02:30"), zoned("2026-11-02T01:30")];

describe("Stress Tests", () => {
    for (const [name, first, from, to] of [
        ["spring", "2026-03-06", "2026-03-07T02:00", "2026-03-10T03:00"],
        ["autumn", "2026-10-30", "2026-10-31T01:00", "2026-11-03T02:00"],
    ] as const) {
        test(`set intervals match a model across the ${name} change`, () => {
            const set = createRecurrenceSet({
                rules: [
                    parseRRule("FREQ=DAILY", zoned(`${first}T02:30`)),
                    parseRRule(
                        "FREQ=DAILY;INTERVAL=2",
                        zoned(`${first}T01:30`)
                    ),
                ],
                rdates,
                exdates: excluded,
            });
            const starts = [
                ...daily(`${first}T02:30`, 1, 10),
                ...daily(`${first}T01:30`, 2, 10),
                ...rdates,
            ].filter((start) => !excluded.some((other) => other.equals(start)));
            // Unaligned windows, then ones that only touch an occurrence.
            const edge = starts[1]!.epochNanoseconds;
            for (const minutes of [1, 37, 90, 1_441]) {
                const length = BigInt(minutes) * MINUTE;
                const windows: Span[] = [
                    [
                        zoned(from).epochNanoseconds + 7n,
                        zoned(to).epochNanoseconds - 11n,
                    ],
                    [edge + length, edge + length + 45n * MINUTE],
                    [edge - 45n * MINUTE, edge],
                    [edge + length - 1n, edge + length],
                    [edge, edge + 1n],
                ];
                for (const [lo, hi] of windows) {
                    const expected = overlapping(starts, lo, hi, length);
                    const result = Array.from(
                        eachOccurrenceInterval(
                            set,
                            Temporal.Instant.fromEpochNanoseconds(lo),
                            Temporal.Instant.fromEpochNanoseconds(hi),
                            { minutes }
                        ),
                        (slot): Span => [
                            slot.start.epochNanoseconds,
                            slot.end.epochNanoseconds,
                        ]
                    );
                    expect(result).toEqual(expected);
                }
            }
        });
    }
});

describe("Edge Cases", () => {
    test("a window at the earliest instant does not underflow", () => {
        const first =
            Temporal.Instant.fromEpochNanoseconds(
                -8_640_000_000_000_000_000_000n
            );
        const set = createRecurrenceSet({
            rdates: [first.toZonedDateTimeISO("UTC")],
        });
        const expected = [first.epochNanoseconds];
        const result = Array.from(
            eachOccurrenceInterval(set, first, first.add({ hours: 2 }), {
                hours: 1,
            }),
            (slot) => slot.start.epochNanoseconds
        );
        expect(result).toEqual(expected);
    });
});
