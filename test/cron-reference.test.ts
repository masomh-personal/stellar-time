import { expect, test } from "bun:test";
import {
    cronRunsBetween,
    matchesCron,
    nextCronRun,
    parseCron,
    previousCronRun,
} from "../src/cron.js";

const instant = (iso: string): Temporal.Instant => Temporal.Instant.from(iso);

// Enumerate wall labels independently of the parsed fields and search cursor.
// Project first, then sort and collapse collisions on the instant timeline.
for (const [timeZone, transition] of [
    ["America/New_York", "2026-03-08T07:00Z"],
    ["America/New_York", "2026-11-01T06:00Z"],
    ["Australia/Lord_Howe", "2026-10-03T15:30Z"],
    ["Australia/Lord_Howe", "2026-04-04T15:00Z"],
    ["Asia/Kathmandu", "1985-12-31T18:30Z"],
    ["America/Goose_Bay", "1988-10-30T02:01Z"],
    ["Pacific/Apia", "2011-12-30T10:00Z"],
] as const) {
    for (const disambiguation of ["compatible", "earlier", "later"] as const) {
        test(`${timeZone} ${transition} ${disambiguation} ordered projections`, () => {
            const pivot = instant(transition);
            const start = pivot.subtract({ hours: 3 });
            const end = pivot.add({ hours: 3 });
            const cron = parseCron("0,11,37,59 * * * *", {
                timeZone,
                disambiguation,
            });
            const date = pivot.toZonedDateTimeISO(timeZone).toPlainDate();
            const epochs = new Set<bigint>();
            for (let days = -2; days <= 2; days++) {
                const day = date.add({ days });
                for (let hour = 0; hour < 24; hour++) {
                    for (const minute of [0, 11, 37, 59]) {
                        const run = day
                            .toPlainDateTime({ hour, minute })
                            .toZonedDateTime(timeZone, { disambiguation });
                        epochs.add(run.epochNanoseconds);
                    }
                }
            }
            const sorted = [...epochs].sort((a, b) => Number(a - b));
            const expected = sorted.filter(
                (ns) =>
                    ns >= start.epochNanoseconds && ns <= end.epochNanoseconds
            );
            const boundaries = [pivot.epochNanoseconds, ...expected];
            for (let seed of [23457, 98273]) {
                for (let i = 0; i < 8; i++) {
                    seed = (seed * 48271) % 2147483647;
                    boundaries.push(
                        start.epochNanoseconds +
                            BigInt(seed % 21600) * 1_000_000_000n +
                            BigInt(seed % 1_000_000_000)
                    );
                }
            }
            for (const ns of boundaries) {
                const at = Temporal.Instant.fromEpochNanoseconds(ns);
                for (const inclusive of [true, false]) {
                    expect(
                        nextCronRun(cron, at, { inclusive })?.epochNanoseconds
                    ).toBe(sorted.find((n) => (inclusive ? n >= ns : n > ns)));
                    expect(
                        previousCronRun(cron, at, { inclusive })
                            ?.epochNanoseconds
                    ).toBe(
                        sorted
                            .filter((n) => (inclusive ? n <= ns : n < ns))
                            .at(-1)
                    );
                }
            }
            expect(
                Array.from(
                    cronRunsBetween(cron, start, end),
                    (r) => r.epochNanoseconds
                )
            ).toEqual(expected);
        });
    }
}

test("Vixie leading stars versus explicit ranges and lists throughout 2026", () => {
    const start = instant("2026-01-01T00:00Z");
    const end = instant("2026-12-31T23:59Z");
    const cases: [string, (day: number, weekday: number) => boolean][] = [
        ["*/2 * MON", (d, w) => d % 2 === 1 && w === 1],
        ["1-31/2 * MON", (d, w) => d % 2 === 1 || w === 1],
        ["1,15 * */2", (d, w) => (d === 1 || d === 15) && w % 2 === 0],
        ["*,2 * MON-FRI", (_, w) => w >= 1 && w <= 5],
        ["1,* * SUN", () => true],
        ["* * MON,7", (_, w) => w <= 1],
        ["13 * 1-7", () => true],
    ];
    for (const [fields, accepts] of cases) {
        const cron = parseCron(`0 0 ${fields}`);
        const expected = [];
        for (let days = 0; days < 365; days++) {
            const at = start.add({ hours: days * 24 });
            const date = new Date(at.epochMilliseconds);
            const match = accepts(date.getUTCDate(), date.getUTCDay());
            expect(matchesCron(cron, at)).toBe(match);
            if (match) expected.push(at.epochMilliseconds);
        }
        expect(
            Array.from(
                cronRunsBetween(cron, start, end),
                (r) => r.epochMilliseconds
            )
        ).toEqual(expected);
    }
});

test("skipped date projections are executions, not literal field matches", () => {
    const timeZone = "Pacific/Apia";
    const cron = parseCron("0 12 30 DEC *", { timeZone });
    const noon = instant("2011-12-30T22:00Z");
    expect(matchesCron(cron, noon)).toBe(false);
    expect(matchesCron(cron, noon.add({ hours: 1 }))).toBe(false);
    expect([...cronRunsBetween(cron, noon, noon)]).toHaveLength(1);
    expect(previousCronRun(cron, noon.add({ nanoseconds: 1 }))?.day).toBe(31);
    expect(nextCronRun(cron, noon.subtract({ nanoseconds: 1 }))?.day).toBe(31);
});

test("reject only when a relevant projection is reached", () => {
    const timeZone = "America/New_York";
    const gap = parseCron("30 2 * * *", { timeZone, disambiguation: "reject" });
    const start = instant("2026-03-07T07:30Z");
    const projected = instant("2026-03-08T07:30Z");
    expect([
        ...cronRunsBetween(gap, start, projected.subtract({ nanoseconds: 1 })),
    ]).toHaveLength(1);
    expect(() => [...cronRunsBetween(gap, projected, projected)]).toThrow(
        RangeError
    );
    expect(nextCronRun(gap, projected)?.day).toBe(9);
    expect(previousCronRun(gap, projected)?.day).toBe(7);
    const fold = parseCron("30 1 * * *", {
        timeZone,
        disambiguation: "reject",
    });
    for (const hour of ["05", "06"]) {
        const at = instant(`2026-11-01T${hour}:30Z`);
        expect(() => [...cronRunsBetween(fold, at, at)]).toThrow(RangeError);
    }
    expect([
        ...cronRunsBetween(
            fold,
            instant("2026-11-01T05:31Z"),
            instant("2026-11-01T06:29Z")
        ),
    ]).toEqual([]);
});

test("dense runs skip the unselected fold and stop at representable endpoints", () => {
    const cron = parseCron("* * * * * *", {
        timeZone: "America/New_York",
        disambiguation: "later",
    });
    expect(
        nextCronRun(cron, instant("2026-11-01T05:59:59.1Z"))
            ?.toInstant()
            .toString()
    ).toBe("2026-11-01T06:00:00Z");
    expect(
        previousCronRun(cron, instant("2026-11-01T06:00Z"))
            ?.toInstant()
            .toString()
    ).toBe("2026-11-01T04:59:59Z");
    const max = instant("+275760-09-13T00:00Z");
    expect([...cronRunsBetween(cron, max, max)]).toHaveLength(1);
    expect(nextCronRun(cron, max)).toBeNull();
    expect(previousCronRun(cron, instant("-271821-04-20T00:00Z"))).toBeNull();
});

test("invalid options and unsafe steps are never defaulted or rounded", () => {
    expect(() => parseCron("*/9007199254740992 * * * *")).toThrow(RangeError);
    expect(() => parseCron("0 0 31 FEB */2")).toThrow(RangeError);
    expect(() => parseCron("@daily", { timeZone: null as never })).toThrow(
        TypeError
    );
    expect(() =>
        parseCron("@daily", { disambiguation: null as never })
    ).toThrow(TypeError);
    expect(() =>
        nextCronRun(parseCron("@daily"), instant("2026-01-01T00:00Z"), {
            inclusive: null as never,
        })
    ).toThrow(TypeError);
});
