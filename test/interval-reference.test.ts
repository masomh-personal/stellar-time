import { expect, test } from "bun:test";
import {
    abuts,
    clampInterval,
    contains,
    dateRange,
    eachDay,
    eachHour,
    eachInterval,
    gaps,
    instantInterval,
    intersectAll,
    intersection,
    intervalDuration,
    isEmptyInterval,
    merge,
    overlaps,
    splitBy,
    subtract,
    subtractAll,
    union,
    zonedInterval,
    type AnyInterval,
    type IntervalBounds,
} from "../src/interval.js";

const max = 8_640_000_000_000_000_000_000n;
const indices = Array.from({ length: 9 }, (_, i) => i);

// Enumerate a tiny universe point by point. No interval operations in the oracle.
function runs(points: number[]): number[][] {
    const groups: number[][] = [];
    for (const p of points) {
        const last = groups.at(-1);
        if (last && last.at(-1)! === p - 1) last.push(p);
        else groups.push([p]);
    }
    return groups;
}

for (const edge of ["min", "ordinary", "max"] as const) {
    const date = Temporal.PlainDate.from(
        edge === "min"
            ? "-271821-04-19"
            : edge === "max"
              ? "+275760-09-05"
              : "2024-02-25"
    );
    const ns = edge === "min" ? -max : edge === "max" ? max - 8n : -4n;
    const dates = indices.map((days) => date.add({ days }));
    const instants = indices.map((i) =>
        Temporal.Instant.fromEpochNanoseconds(ns + BigInt(i))
    );
    const zoned = instants.map((t) =>
        t.toZonedDateTimeISO("UTC").withCalendar("gregory")
    );
    for (const kind of ["date", "instant", "zoned"] as const) {
        const points =
            kind === "date" ? dates : kind === "instant" ? instants : zoned;
        const labels = points.map(String);
        if (edge !== "max")
            labels.push(
                String(
                    kind === "date"
                        ? dates[8]!.add({ days: 1 })
                        : points[8]!.add({ nanoseconds: 1 })
                )
            );
        function make(
            a: number,
            b: number,
            bounds: IntervalBounds
        ): AnyInterval {
            if (kind === "date") return dateRange(dates[a]!, dates[b]!, bounds);
            if (kind === "instant")
                return instantInterval(instants[a]!, instants[b]!, bounds);
            return zonedInterval(zoned[a]!, zoned[b]!, bounds);
        }
        function members(iv: AnyInterval): number[] {
            const a = labels.indexOf(String(iv.start));
            const b = labels.indexOf(String(iv.end));
            if (
                a < 0 ||
                b < a ||
                iv.kind !== kind ||
                (b === 9 && iv.bounds === "[]")
            )
                throw new Error(`Unexpected output: ${JSON.stringify(iv)}`);
            return indices.filter(
                (p) => a <= p && (p < b || (p === b && iv.bounds === "[]"))
            );
        }
        for (const seed of [123, 9817]) {
            test(`${kind} ${edge} discrete sets, seed ${seed}`, () => {
                let state = seed;
                function random(n: number): number {
                    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                    return Math.floor((state / 2 ** 32) * n);
                }
                function sample(): AnyInterval {
                    const x = random(9),
                        y = random(9);
                    return make(
                        Math.min(x, y),
                        Math.max(x, y),
                        random(2) ? "[]" : "[)"
                    );
                }
                for (let i = 0; i < 32; i++) {
                    const a = i === 0 ? make(0, 8, "[]") : sample();
                    const b = sample();
                    const left = [a, sample(), sample()];
                    const right = [b, sample()];
                    const A = members(a),
                        B = members(b);
                    const L = new Set(left.flatMap(members)),
                        R = new Set(right.flatMap(members));
                    const common = A.filter((p) => B.includes(p));
                    const combined = runs(
                        indices.filter((p) => A.includes(p) || B.includes(p))
                    );
                    const context = `case ${i}: ${JSON.stringify({ left, right })}`;
                    expect(isEmptyInterval(a), context).toBe(!A.length);
                    expect(contains(a, b), context).toBe(
                        B.every((p) => A.includes(p))
                    );
                    expect(overlaps(a, b), context).toBe(common.length > 0);
                    expect(abuts(a, b), context).toBe(
                        !!A.length &&
                            !!B.length &&
                            !common.length &&
                            combined.length === 1
                    );
                    const hit = intersection(a, b),
                        joined = union(a, b);
                    expect(hit && members(hit), context).toEqual(
                        common.length ? common : null
                    );
                    expect(joined && members(joined), context).toEqual(
                        combined.length > 1 ? null : combined.flat()
                    );
                    expect(subtract(a, b).map(members), context).toEqual(
                        runs(A.filter((p) => !B.includes(p)))
                    );
                    expect(merge(left).map(members), context).toEqual(
                        runs(indices.filter((p) => L.has(p)))
                    );
                    expect(gaps(left, b).map(members), context).toEqual(
                        runs(B.filter((p) => !L.has(p)))
                    );
                    expect(gaps(left).map(members), context).toEqual(
                        runs(
                            indices.filter(
                                (p) =>
                                    !L.has(p) &&
                                    p > Math.min(...L) &&
                                    p < Math.max(...L)
                            )
                        )
                    );
                    expect(
                        subtractAll(left, right).map(members),
                        context
                    ).toEqual(
                        runs(indices.filter((p) => L.has(p) && !R.has(p)))
                    );
                    expect(
                        intersectAll(left, right).map(members),
                        context
                    ).toEqual(
                        runs(indices.filter((p) => L.has(p) && R.has(p)))
                    );
                    for (const p of indices) {
                        expect(contains(a, points[p]!), context).toBe(
                            A.includes(p)
                        );
                        if (A.length)
                            expect(
                                String(clampInterval(points[p]!, a)),
                                context
                            ).toBe(
                                labels[Math.max(A[0]!, Math.min(A.at(-1)!, p))]!
                            );
                    }
                    if (a.kind === "date") {
                        expect(intervalDuration(a).days, context).toBe(
                            A.length
                        );
                        expect([...eachDay(a)].map(String), context).toEqual(
                            A.map((p) => labels[p]!)
                        );
                    } else {
                        expect(intervalDuration(a).nanoseconds, context).toBe(
                            Number(
                                a.end.epochNanoseconds -
                                    a.start.epochNanoseconds
                            )
                        );
                        expect([...eachHour(a)].map(String), context).toEqual(
                            A.length ? [String(a.start)] : []
                        );
                    }
                    const parts = splitBy(
                        a,
                        kind === "date" ? { days: 3 } : { nanoseconds: 3 }
                    );
                    expect(
                        [
                            ...eachInterval(
                                a,
                                kind === "date"
                                    ? { days: 3 }
                                    : { nanoseconds: 3 }
                            ),
                        ],
                        context
                    ).toEqual(parts);
                    expect(parts.map(members), context).toEqual(
                        A.filter((_, j) => j % 3 === 0).map((_, j) =>
                            A.slice(j * 3, j * 3 + 3)
                        )
                    );
                }
            });
        }
    }
}

test("closed maximum date joins a half-open prefix and full-domain duration stays exact", () => {
    const lo = Temporal.PlainDate.from("-271821-04-19");
    const hi = Temporal.PlainDate.from("+275760-09-13");
    const full = union(dateRange(lo, hi, "[)"), dateRange(hi, hi))!;
    expect(full.bounds).toBe("[]");
    expect(intervalDuration(full).days).toBe(200000002);
    expect(splitBy(full, { years: 1000000 })).toEqual([full]);
    expect(eachDay(full).next().value?.toString()).toBe(String(lo));
});

test("eachDay matches sampled civil dates across positive offsets and day-long rollbacks", () => {
    const z = (s: string) => Temporal.ZonedDateTime.from(s);
    // Independent oracle: 15-minute samples plus every transition edge.
    const sampled = (a: Temporal.ZonedDateTime, b: Temporal.ZonedDateTime) => {
        const lo = a.epochNanoseconds,
            hi = b.epochNanoseconds;
        const points = [lo, hi - 1n];
        for (let n = lo; n < hi; n += 900_000_000_000n) points.push(n);
        for (
            let t = a.getTimeZoneTransition("next");
            t && t.epochNanoseconds < hi;
            t = t.getTimeZoneTransition("next")
        )
            points.push(t.epochNanoseconds - 1n, t.epochNanoseconds);
        const days = points.map((n) =>
            String(new Temporal.ZonedDateTime(n, a.timeZoneId).toPlainDate())
        );
        return [...new Set(days)].sort();
    };
    // Sitka's 1867 switch to American time moved clocks back a whole day.
    const sitka = z("1867-10-17T12:00[America/Sitka]").getTimeZoneTransition(
        "next"
    )!;
    const cases: [Temporal.ZonedDateTime, Temporal.ZonedDateTime][] = [
        [sitka.subtract({ hours: 30 }), sitka.add({ hours: 2 })],
        [
            z("2026-10-20T12:00[Europe/Berlin]"),
            z("2026-10-28T00:00[Europe/Berlin]"),
        ],
        [
            z("1994-12-29T00:00[Pacific/Kiritimati]"),
            z("1995-01-03T00:00[Pacific/Kiritimati]"),
        ],
    ];
    expect(String(sitka)).toBe("1867-10-18T15:30:00-09:01[America/Sitka]");
    for (const [a, b] of cases)
        expect([...eachDay(zonedInterval(a, b))].map(String)).toEqual(
            sampled(a, b)
        );
});

test("represented civil days skip Apia's date-line jump and include both sides of a midnight rollback", () => {
    const z = (s: string) => Temporal.ZonedDateTime.from(s);
    const apia = zonedInterval(
        z("2011-12-29T12:00[Pacific/Apia]"),
        z("2012-01-01T00:00[Pacific/Apia]")
    );
    expect([...eachDay(apia)].map(String)).toEqual([
        "2011-12-29",
        "2011-12-31",
    ]);
    const fold = zonedInterval(
        z("2010-11-07T00:00-03:00[America/Goose_Bay]"),
        z("2010-11-06T23:15-04:00[America/Goose_Bay]")
    );
    expect([...eachDay(fold)].map(String)).toEqual([
        "2010-11-06",
        "2010-11-07",
    ]);
    const lordHowe = zonedInterval(
        z("2026-10-04T01:00[Australia/Lord_Howe]"),
        z("2026-10-04T04:00[Australia/Lord_Howe]")
    );
    expect([...eachHour(lordHowe)].map((t) => `${t.hour}:${t.minute}`)).toEqual(
        ["1:0", "2:30", "3:30"]
    );
});

test("calendar compatibility includes structural intervals, empty collections' members and points", () => {
    const d = Temporal.PlainDate.from("2024-02-01"),
        h = d.withCalendar("hebrew");
    const a = dateRange(d, d),
        b = dateRange(h, h, "[)");
    const z = d.toZonedDateTime("UTC"),
        g = z.withCalendar("gregory");
    const c = zonedInterval(z, z, "[]"),
        e = zonedInterval(g, g);
    for (const operation of [
        () => dateRange(d, h),
        () => zonedInterval(z, g),
        () => eachDay({ ...a, end: h }),
        () => eachHour({ ...c, end: g }),
        () => contains(a, h),
        () => contains(c, g),
        () => clampInterval(h, a),
        () => clampInterval(g, c),
        () => union(a, b),
        () => merge([a, b]),
        () => gaps([e], c),
        () => subtractAll([a], [b]),
        () => intersectAll([c], [e]),
    ])
        expect(operation).toThrow(RangeError);
    expect([...eachDay(zonedInterval(g, g, "[]"))][0]?.calendarId).toBe(
        "gregory"
    );
});

test("validate split units and duration bags before empty or singleton shortcuts", () => {
    const d = Temporal.PlainDate.from("2024-01-01"),
        t = Temporal.Instant.fromEpochMilliseconds(0);
    for (const bounds of ["[]", "[)"] as const) {
        expect(() => splitBy(dateRange(d, d, bounds), { hours: 1 })).toThrow(
            RangeError
        );
        expect(() =>
            splitBy(instantInterval(t, t, bounds), { days: 1 })
        ).toThrow(RangeError);
    }
    for (const step of ["P1D", null, [], { days: "1" }, { days: null }]) {
        expect(() => splitBy(dateRange(d, d), step as never)).toThrow(
            TypeError
        );
    }
    expect(() =>
        splitBy(instantInterval(t, t), { nanoseconds: 2 ** 53 })
    ).toThrow(RangeError);
});

test("eachInterval partitions lazily and validates before iteration", () => {
    const t = Temporal.Instant.from("2026-06-15T09:00Z");
    const huge = instantInterval(t, t.add({ hours: 1_000_000 }), "[]");
    const parts = eachInterval(huge, { nanoseconds: 1 });
    expect(String(parts.next().value?.end)).toBe(
        "2026-06-15T09:00:00.000000001Z"
    );
    expect(parts.return(undefined).done).toBe(true);

    const z = (s: string) => Temporal.ZonedDateTime.from(s);
    const fallBack = zonedInterval(
        z("2026-11-01T00:00-04:00[America/New_York]"),
        z("2026-11-02T00:00-05:00[America/New_York]")
    );
    expect([...eachInterval(fallBack, { days: 1 })]).toEqual([fallBack]);
    expect(
        [...eachInterval(fallBack, { hours: 12 })].map((p) =>
            p.start.until(p.end).total("hours")
        )
    ).toEqual([12, 12, 1]);

    const d = Temporal.PlainDate.from("2026-01-01");
    expect(
        [...eachInterval(dateRange(d, d.add({ days: 73 })), { months: 1 })].map(
            (p) => `${p.start}/${p.end}${p.bounds}`
        )
    ).toEqual([
        "2026-01-01/2026-01-31[]",
        "2026-02-01/2026-02-28[]",
        "2026-03-01/2026-03-15[]",
    ]);

    expect(() => eachInterval(dateRange(d, d), { hours: 1 })).toThrow(
        RangeError
    );
    expect(() => eachInterval(huge, { nanoseconds: 0 })).toThrow(RangeError);
    expect(() => eachInterval(huge, null as never)).toThrow(TypeError);
    expect(() => eachInterval({} as never, { hours: 1 })).toThrow(TypeError);
});

test("calendar steps cut at start + n × step instead of chaining", () => {
    const d = (s: string) => Temporal.PlainDate.from(s);
    const cuts = (parts: { start: Temporal.PlainDate }[]) =>
        parts.map((p) => String(p.start));

    // Month ends: chaining would clamp to Feb 28 and then stay on the 28th.
    const monthEnd = dateRange(d("2026-01-31"), d("2026-05-31"), "[)");
    const parts = splitBy(monthEnd, { months: 1 });
    expect(cuts(parts)).toEqual([
        "2026-01-31",
        "2026-02-28",
        "2026-03-31",
        "2026-04-30",
    ]);
    expect(parts.map((p) => `${p.end}${p.bounds}`)).toEqual([
        "2026-02-28[)",
        "2026-03-31[)",
        "2026-04-30[)",
        "2026-05-31[)",
    ]);
    expect([...eachInterval(monthEnd, { months: 1 })]).toEqual(parts);

    // Leap day by years returns to Feb 29 in the next leap year.
    expect(
        cuts(splitBy(dateRange(d("2024-02-29"), d("2028-03-01")), { years: 1 }))
    ).toEqual([
        "2024-02-29",
        "2025-02-28",
        "2026-02-28",
        "2027-02-28",
        "2028-02-29",
    ]);

    // Oracle: every cut equals Temporal addition of the scaled step.
    for (const start of [
        "2026-01-29",
        "2026-01-30",
        "2026-08-31",
        "2027-12-31",
    ]) {
        for (const step of [
            { months: 1 },
            { months: 1, days: 1 },
            { weeks: 3 },
        ]) {
            const range = dateRange(d(start), d(start).add({ years: 3 }));
            splitBy(range, step).forEach((part, n) => {
                const fields = Object.fromEntries(
                    Object.entries(step).map(([k, v]) => [k, v * n])
                );
                expect(
                    String(part.start),
                    `${start} ${JSON.stringify(step)} #${n}`
                ).toBe(String(d(start).add(fields)));
            });
        }
    }
});

test("zoned day steps restore a wall time shifted by a DST gap", () => {
    const z = (s: string) => Temporal.ZonedDateTime.from(s);
    const iv = zonedInterval(
        z("2026-03-07T02:30-05:00[America/New_York]"),
        z("2026-03-11T00:00-04:00[America/New_York]")
    );
    const starts = [...eachInterval(iv, { days: 1 })].map((p) =>
        p.start.toPlainDateTime().toString()
    );
    // 2026-03-08 02:30 is skipped and resolves to 03:30; chaining would keep 03:30.
    expect(starts).toEqual([
        "2026-03-07T02:30:00",
        "2026-03-08T03:30:00",
        "2026-03-09T02:30:00",
        "2026-03-10T02:30:00",
    ]);
    expect(splitBy(iv, { days: 1 })).toEqual([
        ...eachInterval(iv, { days: 1 }),
    ]);

    // Exact units are unaffected: 12-hour parts across fall-back stay 12h long.
    const fall = zonedInterval(
        z("2026-11-01T00:00-04:00[America/New_York]"),
        z("2026-11-02T00:00-05:00[America/New_York]")
    );
    expect(
        splitBy(fall, { hours: 12 }).map((p) =>
            p.start.until(p.end).total("hours")
        )
    ).toEqual([12, 12, 1]);
});

test("calendar cuts on a skipped civil date are dropped, not empty or rejected", () => {
    const z = (s: string) => Temporal.ZonedDateTime.from(s);
    const apia = zonedInterval(
        z("2011-12-29T12:00[Pacific/Apia]"),
        z("2012-01-02T12:00[Pacific/Apia]")
    );
    const parts = splitBy(apia, { days: 1 });
    // 2011-12-30 does not exist; its cut resolves to Dec 31 12:00, the next cut.
    expect(
        parts.map((p) => `${p.start.toPlainDate()}/${p.end.toPlainDate()}`)
    ).toEqual([
        "2011-12-29/2011-12-31",
        "2011-12-31/2012-01-01",
        "2012-01-01/2012-01-02",
    ]);
    expect(parts.map((p) => p.start.until(p.end).total("hours"))).toEqual([
        24, 24, 24,
    ]);
    expect([...eachInterval(apia, { days: 1 })]).toEqual(parts);

    // Contiguous and covering: the parts' union is the original interval.
    expect(parts[0]?.start.equals(apia.start)).toBe(true);
    expect(parts.at(-1)?.end.equals(apia.end)).toBe(true);
    for (let i = 1; i < parts.length; i++)
        expect(parts[i]?.start.equals(parts[i - 1]!.end)).toBe(true);

    // With 2-day steps the skipped-date cut moves to Dec 31 but stays distinct.
    const twoDay = zonedInterval(
        z("2011-12-28T12:00[Pacific/Apia]"),
        z("2012-01-03T12:00[Pacific/Apia]")
    );
    expect(
        splitBy(twoDay, { days: 2 }).map((p) => String(p.start.toPlainDate()))
    ).toEqual(["2011-12-28", "2011-12-31", "2012-01-01"]);

    // A closed interval ending exactly on a cut keeps its final singleton.
    const closed = zonedInterval(
        apia.start,
        z("2011-12-31T12:00[Pacific/Apia]"),
        "[]"
    );
    expect(splitBy(closed, { days: 1 }).map((p) => p.bounds)).toEqual([
        "[)",
        "[]",
    ]);
});
