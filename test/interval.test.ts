import { describe, expect, test } from "bun:test";
import {
    abuts,
    clampInterval,
    contains,
    dateRange,
    eachDay,
    eachHour,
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
    type DateRange,
    type InstantInterval,
} from "../src/interval.js";

const d = (iso: string): Temporal.PlainDate => Temporal.PlainDate.from(iso);
const inst = (iso: string): Temporal.Instant => Temporal.Instant.from(iso);
const zdt = (iso: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(iso);

describe("interval", () => {
    test("factories create frozen intervals with expected defaults and empty checks", () => {
        const dr = dateRange(d("2026-01-01"), d("2026-01-31"));
        expect(dr.kind).toBe("date");
        expect(dr.bounds).toBe("[]");
        expect(Object.isFrozen(dr)).toBe(true);
        expect(isEmptyInterval(dr)).toBe(false);

        const emptyDr = dateRange(d("2026-01-01"), d("2026-01-01"), "[)");
        expect(isEmptyInterval(emptyDr)).toBe(true);
        expect(
            isEmptyInterval(dateRange(d("2026-01-01"), d("2026-01-01"), "[]"))
        ).toBe(false);

        const ii = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z")
        );
        expect(ii.kind).toBe("instant");
        expect(ii.bounds).toBe("[)");
        expect(isEmptyInterval(ii)).toBe(false);
        expect(
            isEmptyInterval(
                instantInterval(
                    inst("2026-06-15T09:00:00Z"),
                    inst("2026-06-15T09:00:00Z")
                )
            )
        ).toBe(true);

        const zi = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T10:00[America/New_York]")
        );
        expect(zi.kind).toBe("zoned");
        expect(zi.bounds).toBe("[)");
        expect(isEmptyInterval(zi)).toBe(false);
    });

    test("contains checks points and sub-intervals across DateRange, InstantInterval, and ZonedInterval", () => {
        const closedDr = dateRange(d("2026-06-01"), d("2026-06-10"), "[]");
        const halfOpenDr = dateRange(d("2026-06-01"), d("2026-06-11"), "[)");

        expect(contains(closedDr, d("2026-06-01"))).toBe(true);
        expect(contains(closedDr, d("2026-06-10"))).toBe(true);
        expect(contains(closedDr, d("2026-06-11"))).toBe(false);
        expect(contains(halfOpenDr, d("2026-06-10"))).toBe(true);
        expect(contains(halfOpenDr, d("2026-06-11"))).toBe(false);

        // Equivalent discrete sets contain each other
        expect(contains(closedDr, halfOpenDr)).toBe(true);
        expect(contains(halfOpenDr, closedDr)).toBe(true);
        expect(
            contains(
                closedDr,
                dateRange(d("2026-06-05"), d("2026-06-05"), "[)")
            )
        ).toBe(true);

        const slot = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z"),
            "[)"
        );
        const closedSlot = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z"),
            "[]"
        );
        expect(contains(slot, inst("2026-06-15T09:00:00Z"))).toBe(true);
        expect(contains(slot, inst("2026-06-15T10:00:00Z"))).toBe(false);
        expect(contains(closedSlot, inst("2026-06-15T10:00:00Z"))).toBe(true);
        expect(contains(slot, closedSlot)).toBe(false);
        expect(contains(closedSlot, slot)).toBe(true);

        const zi = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T10:00[America/New_York]")
        );
        expect(contains(zi, zdt("2026-06-15T09:30[America/New_York]"))).toBe(
            true
        );
        expect(contains(zi, zdt("2026-06-15T10:00[America/New_York]"))).toBe(
            false
        );
    });

    test("overlaps and abuts respect discrete DateRange and continuous Instant/Zoned semantics", () => {
        const a = dateRange(d("2026-06-01"), d("2026-06-05"));
        const b = dateRange(d("2026-06-06"), d("2026-06-10"));
        const c = dateRange(d("2026-06-05"), d("2026-06-10"));

        expect(overlaps(a, b)).toBe(false);
        expect(abuts(a, b)).toBe(true);
        expect(abuts(b, a)).toBe(true);
        expect(overlaps(a, c)).toBe(true);
        expect(abuts(a, c)).toBe(false);

        const s1 = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z"),
            "[)"
        );
        const s2 = instantInterval(
            inst("2026-06-15T10:00:00Z"),
            inst("2026-06-15T11:00:00Z"),
            "[)"
        );
        expect(overlaps(s1, s2)).toBe(false);
        expect(abuts(s1, s2)).toBe(true);
        expect(abuts(s2, s1)).toBe(true);

        const closed1 = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z"),
            "[]"
        );
        expect(overlaps(closed1, s2)).toBe(true);
        expect(abuts(closed1, s2)).toBe(false);
    });

    test("intersection, union, and subtract on DateRange, InstantInterval, and ZonedInterval", () => {
        const a = dateRange(d("2026-06-01"), d("2026-06-10"));
        const b = dateRange(d("2026-06-05"), d("2026-06-15"));
        const disjoint = dateRange(d("2026-06-20"), d("2026-06-25"));

        const inter = intersection(a, b);
        expect(inter?.start.toString()).toBe("2026-06-05");
        expect(inter?.end.toString()).toBe("2026-06-10");
        expect(intersection(a, disjoint)).toBeNull();

        const uni = union(a, b);
        expect(uni?.start.toString()).toBe("2026-06-01");
        expect(uni?.end.toString()).toBe("2026-06-15");
        expect(union(a, disjoint)).toBeNull();

        // Subtract middle splits into 2 ranges
        const mid = dateRange(d("2026-06-04"), d("2026-06-06"));
        const sub = subtract(a, mid);
        expect(sub.length).toBe(2);
        expect(sub[0]!.start.toString()).toBe("2026-06-01");
        expect(sub[0]!.end.toString()).toBe("2026-06-03");
        expect(sub[1]!.start.toString()).toBe("2026-06-07");
        expect(sub[1]!.end.toString()).toBe("2026-06-10");

        // Subtract full cover returns []
        expect(subtract(mid, a)).toEqual([]);

        // InstantInterval intersection/union/subtract
        const i1 = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T12:00:00Z")
        );
        const i2 = instantInterval(
            inst("2026-06-15T10:00:00Z"),
            inst("2026-06-15T11:00:00Z")
        );
        const iSub = subtract(i1, i2);
        expect(iSub.length).toBe(2);
        expect(iSub[0]!.start.toString()).toBe("2026-06-15T09:00:00Z");
        expect(iSub[0]!.end.toString()).toBe("2026-06-15T10:00:00Z");
        expect(iSub[1]!.start.toString()).toBe("2026-06-15T11:00:00Z");
        expect(iSub[1]!.end.toString()).toBe("2026-06-15T12:00:00Z");

        const iInter = intersection(i1, i2);
        expect(iInter?.start.toString()).toBe("2026-06-15T10:00:00Z");
        expect(iInter?.end.toString()).toBe("2026-06-15T11:00:00Z");
    });

    test("merge and gaps coalesce unsorted ranges and locate uncovered spaces", () => {
        const ranges: DateRange[] = [
            dateRange(d("2026-06-10"), d("2026-06-12")),
            dateRange(d("2026-06-01"), d("2026-06-03")),
            dateRange(d("2026-06-04"), d("2026-06-05")), // abuts 01..03
            dateRange(d("2026-06-02"), d("2026-06-02")), // contained
        ];

        const merged = merge(ranges);
        expect(merged.length).toBe(2);
        expect(merged[0]!.start.toString()).toBe("2026-06-01");
        expect(merged[0]!.end.toString()).toBe("2026-06-05");
        expect(merged[1]!.start.toString()).toBe("2026-06-10");
        expect(merged[1]!.end.toString()).toBe("2026-06-12");

        // Unbounded gaps: only the space between 05 and 10 -> 06..09
        const innerGaps = gaps(ranges);
        expect(innerGaps.length).toBe(1);
        expect(innerGaps[0]!.start.toString()).toBe("2026-06-06");
        expect(innerGaps[0]!.end.toString()).toBe("2026-06-09");

        // Bounded gaps: includes leading and trailing gaps
        const boundedGaps = gaps(
            ranges,
            dateRange(d("2026-05-30"), d("2026-06-15"))
        );
        expect(boundedGaps.length).toBe(3);
        expect(boundedGaps[0]!.start.toString()).toBe("2026-05-30");
        expect(boundedGaps[0]!.end.toString()).toBe("2026-05-31");
        expect(boundedGaps[1]!.start.toString()).toBe("2026-06-06");
        expect(boundedGaps[1]!.end.toString()).toBe("2026-06-09");
        expect(boundedGaps[2]!.start.toString()).toBe("2026-06-13");
        expect(boundedGaps[2]!.end.toString()).toBe("2026-06-15");

        // InstantInterval gaps
        const busy: InstantInterval[] = [
            instantInterval(
                inst("2026-06-15T10:00:00Z"),
                inst("2026-06-15T11:00:00Z")
            ),
            instantInterval(
                inst("2026-06-15T13:00:00Z"),
                inst("2026-06-15T14:00:00Z")
            ),
        ];
        const free = gaps(
            busy,
            instantInterval(
                inst("2026-06-15T09:00:00Z"),
                inst("2026-06-15T17:00:00Z")
            )
        );
        expect(free.length).toBe(3);
        expect(free[0]!.start.toString()).toBe("2026-06-15T09:00:00Z");
        expect(free[0]!.end.toString()).toBe("2026-06-15T10:00:00Z");
        expect(free[1]!.start.toString()).toBe("2026-06-15T11:00:00Z");
        expect(free[1]!.end.toString()).toBe("2026-06-15T13:00:00Z");
        expect(free[2]!.start.toString()).toBe("2026-06-15T14:00:00Z");
        expect(free[2]!.end.toString()).toBe("2026-06-15T17:00:00Z");
    });

    test("clampInterval clamps values to DateRange, InstantInterval, and ZonedInterval", () => {
        const halfOpen = dateRange(d("2026-06-01"), d("2026-06-05"), "[)");
        expect(clampInterval(d("2026-05-01"), halfOpen).toString()).toBe(
            "2026-06-01"
        );
        expect(clampInterval(d("2026-06-03"), halfOpen).toString()).toBe(
            "2026-06-03"
        );
        expect(clampInterval(d("2026-06-10"), halfOpen).toString()).toBe(
            "2026-06-04"
        );

        const slot = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z")
        );
        expect(
            clampInterval(inst("2026-06-15T08:00:00Z"), slot).toString()
        ).toBe("2026-06-15T09:00:00Z");
        expect(
            clampInterval(inst("2026-06-15T11:00:00Z"), slot).toString()
        ).toBe("2026-06-15T09:59:59.999999999Z");
    });

    test("splitBy chunks intervals cleanly including DST spring-forward and fall-back days", () => {
        const dr = dateRange(d("2026-06-01"), d("2026-06-10"));
        const chunks = splitBy(dr, { days: 4 });
        expect(chunks.length).toBe(3);
        expect(chunks[0]!.start.toString()).toBe("2026-06-01");
        expect(chunks[0]!.end.toString()).toBe("2026-06-04");
        expect(chunks[1]!.start.toString()).toBe("2026-06-05");
        expect(chunks[1]!.end.toString()).toBe("2026-06-08");
        expect(chunks[2]!.start.toString()).toBe("2026-06-09");
        expect(chunks[2]!.end.toString()).toBe("2026-06-10");

        // DST spring-forward day in America/New_York (2026-03-08 has 23 hours)
        const springDay = zonedInterval(
            zdt("2026-03-08T00:00[America/New_York]"),
            zdt("2026-03-09T00:00[America/New_York]")
        );
        expect(splitBy(springDay, { hours: 1 }).length).toBe(23);

        // DST fall-back day in America/New_York (2026-11-01 has 25 hours)
        const fallDay = zonedInterval(
            zdt("2026-11-01T00:00[America/New_York]"),
            zdt("2026-11-02T00:00[America/New_York]")
        );
        expect(splitBy(fallDay, { hours: 1 }).length).toBe(25);
    });

    test("eachDay and eachHour yield lazy sequences respecting bounds and DST", () => {
        const dr = dateRange(d("2026-06-01"), d("2026-06-03"), "[]");
        expect([...eachDay(dr)].map((x) => x.toString())).toEqual([
            "2026-06-01",
            "2026-06-02",
            "2026-06-03",
        ]);

        const halfOpenDr = dateRange(d("2026-06-01"), d("2026-06-03"), "[)");
        expect([...eachDay(halfOpenDr)].map((x) => x.toString())).toEqual([
            "2026-06-01",
            "2026-06-02",
        ]);

        const zi = zonedInterval(
            zdt("2026-06-15T22:00[America/New_York]"),
            zdt("2026-06-16T02:00[America/New_York]")
        );
        expect([...eachDay(zi)].map((x) => x.toString())).toEqual([
            "2026-06-15",
            "2026-06-16",
        ]);
        expect([...eachHour(zi)].map((x) => x.hour)).toEqual([22, 23, 0, 1]);

        const closedInst = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:00:00Z"),
            "[]"
        );
        expect([...eachHour(closedInst)].map((x) => x.toString())).toEqual([
            "2026-06-15T09:00:00Z",
            "2026-06-15T10:00:00Z",
            "2026-06-15T11:00:00Z",
        ]);
    });

    test("error boundaries reject invalid inputs, mismatched kinds, and invalid bounds/steps", () => {
        expect(() => dateRange(d("2026-06-10"), d("2026-06-01"))).toThrow(
            RangeError
        );
        expect(() =>
            dateRange(d("2026-06-01"), d("2026-06-02"), "()" as unknown as "[]")
        ).toThrow(RangeError);
        expect(() =>
            zonedInterval(
                zdt("2026-06-15T09:00[America/New_York]"),
                zdt("2026-06-15T10:00[UTC]")
            )
        ).toThrow(RangeError);

        const dr = dateRange(d("2026-06-01"), d("2026-06-05"));
        const ii = instantInterval(
            inst("2026-06-01T00:00:00Z"),
            inst("2026-06-02T00:00:00Z")
        );
        expect(() => overlaps(dr, ii as unknown as DateRange)).toThrow(
            TypeError
        );
        expect(() => merge([dr, ii as unknown as DateRange])).toThrow(
            TypeError
        );
        expect(() =>
            clampInterval(
                d("2026-06-01"),
                dateRange(d("2026-06-01"), d("2026-06-01"), "[)")
            )
        ).toThrow(RangeError);
        expect(() => splitBy(dr, { days: 0 })).toThrow(RangeError);
        expect(() => splitBy(dr, { days: -1 })).toThrow(RangeError);
        expect(() => splitBy(dr, { hours: 1 })).toThrow(RangeError);
        expect(() => [...eachDay(ii as unknown as DateRange)]).toThrow(
            TypeError
        );
        expect(() => [...eachHour(dr as unknown as InstantInterval)]).toThrow(
            TypeError
        );

        // Inverted factory & crafted invalid interval objects
        expect(() =>
            instantInterval(
                inst("2026-06-15T12:00:00Z"),
                inst("2026-06-15T09:00:00Z")
            )
        ).toThrow(RangeError);
        expect(() =>
            zonedInterval(
                zdt("2026-06-15T12:00[America/New_York]"),
                zdt("2026-06-15T09:00[America/New_York]")
            )
        ).toThrow(RangeError);
        expect(() => isEmptyInterval(null as unknown as DateRange)).toThrow(
            TypeError
        );
        expect(() =>
            isEmptyInterval({
                kind: "date",
                start: d("2026-06-10"),
                end: d("2026-06-01"),
                bounds: "[]",
            })
        ).toThrow(RangeError);
        expect(() =>
            isEmptyInterval({
                kind: "instant",
                start: inst("2026-06-15T12:00:00Z"),
                end: inst("2026-06-15T09:00:00Z"),
                bounds: "[)",
            })
        ).toThrow(RangeError);
        expect(() =>
            isEmptyInterval({
                kind: "zoned",
                start: zdt("2026-06-15T12:00[America/New_York]"),
                end: zdt("2026-06-15T09:00[America/New_York]"),
                bounds: "[)",
            })
        ).toThrow(RangeError);
        expect(() =>
            isEmptyInterval({
                kind: "zoned",
                start: zdt("2026-06-15T09:00[America/New_York]"),
                end: zdt("2026-06-15T10:00[UTC]"),
                bounds: "[)",
            })
        ).toThrow(RangeError);
        expect(() => gaps([dr], ii as unknown as DateRange)).toThrow(TypeError);
    });

    test("covers closed/half-open continuous edge cases, ZonedInterval set math, and empty intervals", () => {
        // ZonedInterval union, intersection, subtract, merge, gaps, clamp
        const z1 = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T11:00[America/New_York]"),
            "[)"
        );
        const z2 = zonedInterval(
            zdt("2026-06-15T10:00[America/New_York]"),
            zdt("2026-06-15T12:00[America/New_York]"),
            "[]"
        );
        const z3 = zonedInterval(
            zdt("2026-06-15T14:00[America/New_York]"),
            zdt("2026-06-15T15:00[America/New_York]"),
            "[)"
        );
        expect(union(z1, z2)?.end.hour).toBe(12);
        expect(union(z1, z2)?.bounds).toBe("[]");
        expect(union(z2, z1)?.bounds).toBe("[]");
        expect(intersection(z1, z2)?.start.hour).toBe(10);
        expect(intersection(z2, z1)?.end.hour).toBe(11);
        expect(union(z1, z3)).toBeNull();

        // Same-end intersection and union bounds resolution
        const sameEndOpen = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:00:00Z"),
            "[)"
        );
        const sameEndClosed = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:00:00Z"),
            "[]"
        );
        expect(intersection(sameEndOpen, sameEndClosed)?.bounds).toBe("[)");
        expect(union(sameEndOpen, sameEndClosed)?.bounds).toBe("[]");
        expect(merge([sameEndOpen, sameEndClosed]).length).toBe(1);

        // bEnd === aStart when b is closed -> overlaps
        const earlyClosed = instantInterval(
            inst("2026-06-15T08:00:00Z"),
            inst("2026-06-15T09:00:00Z"),
            "[]"
        );
        expect(overlaps(sameEndOpen, earlyClosed)).toBe(true);

        // Subtract closed subtrahend from wider interval
        const closedMid = instantInterval(
            inst("2026-06-15T09:30:00Z"),
            inst("2026-06-15T10:30:00Z"),
            "[]"
        );
        const subClosed = subtract(sameEndOpen, closedMid);
        expect(subClosed.length).toBe(2);
        expect(subClosed[1]!.start.epochNanoseconds).toBe(
            inst("2026-06-15T10:30:00Z").epochNanoseconds + 1n
        );

        // Unbounded continuous gaps (both [) and [])
        const gUnbounded = gaps([z1, z3]);
        expect(gUnbounded.length).toBe(1);
        expect(gUnbounded[0]!.start.hour).toBe(11);
        expect(gUnbounded[0]!.end.hour).toBe(14);
        const gClosedLeft = gaps([z2, z3]);
        expect(gClosedLeft.length).toBe(1);
        expect(gaps([z1])).toEqual([]);

        // Clamp inside ZonedInterval
        const zInside = zdt("2026-06-15T10:00[America/New_York]");
        expect(clampInterval(zInside, z1)).toBe(zInside);

        // Split InstantInterval & single-point closed intervals
        const instWindow = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:30:00Z")
        );
        expect(splitBy(instWindow, { hours: 1 }).length).toBe(3);

        const singleClosedInst = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T09:00:00Z"),
            "[]"
        );
        expect(splitBy(singleClosedInst, { hours: 1 })).toEqual([
            singleClosedInst,
        ]);

        const singleClosedZdt = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T09:00[America/New_York]"),
            "[]"
        );
        expect(splitBy(singleClosedZdt, { hours: 1 })).toEqual([
            singleClosedZdt,
        ]);

        // Empty interval no-ops
        const emptyInst = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T09:00:00Z"),
            "[)"
        );
        const emptyDr = dateRange(d("2026-06-01"), d("2026-06-01"), "[)");
        expect(contains(emptyInst, inst("2026-06-15T09:00:00Z"))).toBe(false);
        expect(contains(emptyInst, sameEndOpen)).toBe(false);
        expect(contains(emptyDr, d("2026-06-01"))).toBe(false);
        expect(overlaps(emptyInst, sameEndOpen)).toBe(false);
        expect(abuts(emptyInst, sameEndOpen)).toBe(false);
        expect(union(emptyInst, sameEndOpen)).toBe(sameEndOpen);
        expect(union(sameEndOpen, emptyInst)).toBe(sameEndOpen);
        expect(subtract(emptyInst, sameEndOpen)).toEqual([]);
        expect(subtract(sameEndOpen, emptyInst)).toEqual([sameEndOpen]);
        expect(gaps([sameEndOpen], emptyInst)).toEqual([]);
        expect(splitBy(emptyInst, { hours: 1 })).toEqual([]);
        expect([...eachDay(emptyDr)]).toEqual([]);
        expect([...eachHour(emptyInst)]).toEqual([]);
        expect(
            [
                ...eachDay(
                    zonedInterval(
                        zdt("2026-06-15T22:00[America/New_York]"),
                        zdt("2026-06-16T02:00[America/New_York]"),
                        "[]"
                    )
                ),
            ].length
        ).toBe(2);
    });

    test("unifies Instant/Zoned closed [] and half-open [) intervals on exact nanosecond lattice", () => {
        const full = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:00:00Z"),
            "[)"
        );
        const mid = instantInterval(
            inst("2026-06-15T09:30:00Z"),
            inst("2026-06-15T10:30:00Z"),
            "[]"
        );
        const [left, right] = subtract(full, mid);
        expect(left).toBeDefined();
        expect(right).toBeDefined();

        expect(abuts(mid, right!)).toBe(true);
        expect(abuts(right!, mid)).toBe(true);
        expect(union(mid, right!)).not.toBeNull();
        expect(merge([left!, mid, right!])).toEqual([full]);
        expect(gaps([mid, right!])).toEqual([]);

        // Closed [09:00, 10:00] and half-open [09:00, 10:00:00.000000001) represent the same nanosecond set
        const closed = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T10:00:00Z"),
            "[]"
        );
        const openNextNs = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            Temporal.Instant.fromEpochNanoseconds(
                inst("2026-06-15T10:00:00Z").epochNanoseconds + 1n
            ),
            "[)"
        );
        expect(contains(closed, openNextNs)).toBe(true);
        expect(contains(openNextNs, closed)).toBe(true);
        expect(intersection(closed, openNextNs)).toEqual(
            intersection(openNextNs, closed)
        );
        expect(union(closed, openNextNs)).toEqual(union(openNextNs, closed));

        // Max-instant closed interval never overflows MAX_EPOCH_NS
        const maxInst =
            Temporal.Instant.fromEpochNanoseconds(
                8_640_000_000_000_000_000_000n
            );
        const nearMax = instantInterval(
            Temporal.Instant.fromEpochNanoseconds(
                8_640_000_000_000_000_000_000n - 10n
            ),
            maxInst,
            "[]"
        );
        const sub = subtract(
            nearMax,
            instantInterval(
                Temporal.Instant.fromEpochNanoseconds(
                    8_640_000_000_000_000_000_000n - 10n
                ),
                Temporal.Instant.fromEpochNanoseconds(
                    8_640_000_000_000_000_000_000n - 5n
                ),
                "[)"
            )
        );
        expect(sub).toHaveLength(1);
        expect(sub[0]!.bounds).toBe("[]");
        expect(sub[0]!.end.epochNanoseconds).toBe(maxInst.epochNanoseconds);
    });

    test("gaps(intervals, bounds) runs in O(n log n) with linear cursor sweep", () => {
        const base = inst("2026-01-01T00:00:00Z");
        const count = 3000;
        const slots = Array.from({ length: count }, (_, i) =>
            instantInterval(
                base.add({ hours: i * 2 }),
                base.add({ hours: i * 2 + 1 })
            )
        );
        const bounds = instantInterval(base, base.add({ hours: count * 2 }));
        const t0 = performance.now();
        const found = gaps(slots, bounds);
        const elapsedMs = performance.now() - t0;
        expect(found).toHaveLength(count);
        expect(elapsedMs).toBeLessThan(150);

        // Edge cases: out-of-bounds intervals, leading/trailing/full coverage
        const b = dateRange(d("2026-06-05"), d("2026-06-15"), "[]");
        const before = dateRange(d("2026-06-01"), d("2026-06-03"), "[]");
        const after = dateRange(d("2026-06-20"), d("2026-06-25"), "[]");
        const mid = dateRange(d("2026-06-08"), d("2026-06-10"), "[]");
        expect(gaps([before, mid, after], b)).toEqual([
            dateRange(d("2026-06-05"), d("2026-06-07"), "[]"),
            dateRange(d("2026-06-11"), d("2026-06-15"), "[]"),
        ]);
        expect(
            gaps([dateRange(d("2026-06-01"), d("2026-06-30"), "[]")], b)
        ).toEqual([]);
    });

    test("enforces matching timeZoneId on ZonedInterval operations and validates gaps kinds even for empty intervals", () => {
        const ny = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T11:00[America/New_York]")
        );
        const utc = zonedInterval(
            zdt("2026-06-15T13:00[UTC]"),
            zdt("2026-06-15T15:00[UTC]")
        );
        const utcPoint = zdt("2026-06-15T14:00[UTC]");

        expect(() => contains(ny, utc)).toThrow(RangeError);
        expect(() => contains(ny, utcPoint)).toThrow(RangeError);
        expect(() => overlaps(ny, utc)).toThrow(RangeError);
        expect(() => abuts(ny, utc)).toThrow(RangeError);
        expect(() => intersection(ny, utc)).toThrow(RangeError);
        expect(() => union(ny, utc)).toThrow(RangeError);
        expect(() => subtract(ny, utc)).toThrow(RangeError);
        expect(() => merge([ny, utc])).toThrow(RangeError);
        expect(() => gaps([ny], utc)).toThrow(RangeError);
        expect(() => clampInterval(utcPoint, ny)).toThrow(RangeError);

        const emptyDr = dateRange(d("2026-06-01"), d("2026-06-01"), "[)");
        const instBounds = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:00:00Z")
        );
        expect(() =>
            gaps([emptyDr] as unknown as InstantInterval[], instBounds)
        ).toThrow(TypeError);

        // Eager generator validation (throws before calling .next())
        expect(() => eachDay(instBounds as unknown as DateRange)).toThrow(
            TypeError
        );
        expect(() => eachHour(emptyDr as unknown as InstantInterval)).toThrow(
            TypeError
        );
    });

    test("intervalDuration returns exact duration across DateRange, InstantInterval, and DST ZonedInterval", () => {
        expect(
            intervalDuration(dateRange(d("2026-06-01"), d("2026-06-03"))).days
        ).toBe(3);
        expect(
            intervalDuration(dateRange(d("2026-06-01"), d("2026-06-03"), "[)"))
                .days
        ).toBe(2);
        expect(
            intervalDuration(dateRange(d("2026-06-01"), d("2026-06-01"), "[)"))
                .days
        ).toBe(0);

        const ii = instantInterval(
            inst("2026-06-15T09:00:00Z"),
            inst("2026-06-15T11:30:00Z")
        );
        expect(intervalDuration(ii).total("minutes")).toBe(150);

        // 23-hour spring-forward day in America/New_York
        const spring = zonedInterval(
            zdt("2026-03-08T00:00:00[America/New_York]"),
            zdt("2026-03-09T00:00:00[America/New_York]")
        );
        expect(intervalDuration(spring).hours).toBe(23);

        // 25-hour fall-back day in America/New_York
        const fall = zonedInterval(
            zdt("2026-11-01T00:00:00[America/New_York]"),
            zdt("2026-11-02T00:00:00[America/New_York]")
        );
        expect(intervalDuration(fall).hours).toBe(25);
    });

    test("subtractAll and intersectAll handle free-busy and mutual availability", () => {
        const work = [
            instantInterval(
                inst("2026-06-15T09:00:00Z"),
                inst("2026-06-15T17:00:00Z")
            ),
        ];
        const busy = [
            instantInterval(
                inst("2026-06-15T13:00:00Z"),
                inst("2026-06-15T14:00:00Z")
            ),
            instantInterval(
                inst("2026-06-15T10:00:00Z"),
                inst("2026-06-15T11:00:00Z")
            ),
            instantInterval(
                inst("2026-06-15T10:30:00Z"),
                inst("2026-06-15T11:30:00Z")
            ),
            instantInterval(
                inst("2026-06-15T16:30:00Z"),
                inst("2026-06-15T18:00:00Z")
            ),
        ];
        const free = subtractAll(work, busy);
        expect(
            free.map((iv) => `${iv.start.toString()}..${iv.end.toString()}`)
        ).toEqual([
            "2026-06-15T09:00:00Z..2026-06-15T10:00:00Z",
            "2026-06-15T11:30:00Z..2026-06-15T13:00:00Z",
            "2026-06-15T14:00:00Z..2026-06-15T16:30:00Z",
        ]);

        // Empty removals returns merged base; empty base returns []
        expect(subtractAll(work, [])).toHaveLength(1);
        expect(subtractAll([], busy)).toEqual([]);

        // Full coverage removes everything
        expect(
            subtractAll(work, [
                instantInterval(
                    inst("2026-06-15T08:00:00Z"),
                    inst("2026-06-15T19:00:00Z")
                ),
            ])
        ).toEqual([]);

        // Mutual availability via intersectAll
        const alice = [
            instantInterval(
                inst("2026-06-15T09:00:00Z"),
                inst("2026-06-15T12:00:00Z")
            ),
            instantInterval(
                inst("2026-06-15T14:00:00Z"),
                inst("2026-06-15T17:00:00Z")
            ),
        ];
        const bob = [
            instantInterval(
                inst("2026-06-15T10:30:00Z"),
                inst("2026-06-15T15:00:00Z")
            ),
        ];
        const mutual = intersectAll(alice, bob);
        expect(
            mutual.map((iv) => `${iv.start.toString()}..${iv.end.toString()}`)
        ).toEqual([
            "2026-06-15T10:30:00Z..2026-06-15T12:00:00Z",
            "2026-06-15T14:00:00Z..2026-06-15T15:00:00Z",
        ]);

        // DateRange support
        const drBase = [dateRange(d("2026-06-01"), d("2026-06-10"))];
        const drRem = [dateRange(d("2026-06-04"), d("2026-06-06"))];
        expect(
            subtractAll(drBase, drRem).map(
                (iv) => `${iv.start.toString()}..${iv.end.toString()}`
            )
        ).toEqual(["2026-06-01..2026-06-03", "2026-06-07..2026-06-10"]);

        // Kind and timeZoneId mismatch errors
        expect(() =>
            subtractAll(drBase, work as unknown as DateRange[])
        ).toThrow(TypeError);
        const ny = zonedInterval(
            zdt("2026-06-15T09:00[America/New_York]"),
            zdt("2026-06-15T11:00[America/New_York]")
        );
        const utc = zonedInterval(
            zdt("2026-06-15T13:00[UTC]"),
            zdt("2026-06-15T15:00[UTC]")
        );
        expect(() => intersectAll([ny], [utc])).toThrow(RangeError);
    });

    test("rejects unknown kinds and malformed step objects", () => {
        const range = dateRange(d("2026-01-01"), d("2026-01-03"));
        expect(() =>
            splitBy({ ...range, kind: "x" } as unknown as DateRange, {
                days: 1,
            })
        ).toThrow(/kind to be "date", "instant" or "zoned"/);
        for (const step of [5, null, []])
            expect(() =>
                splitBy(range, step as unknown as Temporal.DurationLike)
            ).toThrow(/Temporal.Duration or duration object/);
        for (const step of [{}, { foo: 1 }])
            expect(() =>
                splitBy(range, step as unknown as Temporal.DurationLike)
            ).toThrow(/specify a duration unit/);
    });
});
