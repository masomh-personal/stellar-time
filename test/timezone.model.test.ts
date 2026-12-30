import { test, expect } from "bun:test";
import {
    classifyWallTime,
    nextDSTTransition,
    previousDSTTransition,
    formatTimeZoneName,
    isDST,
} from "../src/timezone.js";
import { changes } from "./timezone.model.js";

const extended = process.env.STELLAR_EXTENDED === "1";

function offsetsAt(
    wall: number,
    lo: number,
    hi: number,
    before: number,
    after: number
): number[] {
    if (wall < lo) return [before];
    if (wall >= hi) return [after];
    return [before, after];
}

for (const zone of [
    "UTC",
    "America/New_York",
    "America/Los_Angeles",
    "America/St_Johns",
    "America/Goose_Bay",
    "Europe/London",
    "Europe/Berlin",
    "Australia/Lord_Howe",
    "Pacific/Apia",
    "Pacific/Chatham",
    "Asia/Kathmandu",
    "Asia/Almaty",
    "Africa/Casablanca",
]) {
    test(`ICU offset changes and inverse wall mapping: ${zone}`, () => {
        const firstYears: Record<string, number> = {
            "Pacific/Apia": 2011,
            "Asia/Kathmandu": 1985,
        };
        const start = extended ? 1985 : (firstYears[zone] ?? 2024);
        let count = 0;
        for (const { at, before, after } of changes(
            zone,
            start,
            extended ? 2030 : start
        )) {
            count++;
            const ns = BigInt(at) * 1000000n;
            const z = new Temporal.ZonedDateTime(ns, zone);
            expect(
                nextDSTTransition(z.subtract({ nanoseconds: 1 }))
                    ?.epochNanoseconds,
                z.toString()
            ).toBe(ns);
            expect(
                previousDSTTransition(z.add({ nanoseconds: 1 }))
                    ?.epochNanoseconds,
                z.toString()
            ).toBe(ns);
            const lo = at + Math.min(before, after);
            const hi = at + Math.max(before, after);
            for (const wall of [lo - 1, lo, (lo + hi) / 2, hi - 1, hi]) {
                const plain = Temporal.PlainDateTime.from(
                    new Date(wall).toISOString().slice(0, -1)
                );
                const actual = classifyWallTime(plain, zone);
                const offsets = offsetsAt(wall, lo, hi, before, after);
                const transitionStatus =
                    before < after ? "skipped" : "ambiguous";
                expect(
                    [
                        actual.status,
                        actual.earlier.epochMilliseconds,
                        actual.later.epochMilliseconds,
                    ],
                    `${zone} ${plain}`
                ).toEqual([
                    offsets.length === 1 ? "unique" : transitionStatus,
                    wall - Math.max(...offsets),
                    wall - Math.min(...offsets),
                ]);
            }
        }
        if (zone === "UTC") expect(count).toBe(0);
        else expect(count).toBeGreaterThan(0);
    });
}

test("zone formatting rejects explicit nulls", () => {
    const z = new Temporal.ZonedDateTime(0n, "UTC");
    for (const key of ["style", "locale"])
        expect(() => formatTimeZoneName(z, { [key]: null })).toThrow(TypeError);
    expect(() => formatTimeZoneName(z, { style: "invalid" as never })).toThrow(
        RangeError
    );
});

test("the heuristic includes the transition instant, while transition queries are strict", () => {
    const change = Temporal.ZonedDateTime.from(
        "2026-03-08T03:00[America/New_York]"
    );
    expect(isDST(change.subtract({ nanoseconds: 1 }))).toBe(false);
    expect(isDST(change)).toBe(true);
    expect(previousDSTTransition(change)?.year).toBe(2025);
    expect(nextDSTTransition(change)?.month).toBe(11);
    const political = nextDSTTransition(
        Temporal.ZonedDateTime.from("2024-01-01T00:00[Asia/Almaty]")
    )!;
    expect(political.offset).toBe("+05:00");
    expect(isDST(political)).toBe(false);
});
