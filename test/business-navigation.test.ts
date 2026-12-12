import { expect, test } from "bun:test";
import {
    createBusinessCalendar,
    eachWorkingInterval,
    nextWorkingTime,
    previousWorkingTime,
    subtractBusinessHours,
    addBusinessHours,
} from "../src/business.js";

test("calendar snapshots getters and exposes complete set algebra without mutable state", () => {
    let reads = 0;
    const { weekendDays: days, holidays } = createBusinessCalendar({
        holidays: [
            {
                kind: "fixed",
                get month() {
                    return ++reads;
                },
                day: 15,
            },
        ],
    });
    expect(reads).toBe(1);
    expect(holidays[0]).toMatchObject({ month: 1 });
    const other = new Set([1, 7]);
    expect([...days.union(other)]).toEqual([6, 7, 1]);
    expect([...days.intersection(other)]).toEqual([7]);
    expect([...days.difference(other)]).toEqual([6]);
    expect([...days.symmetricDifference(other)]).toEqual([6, 1]);
    expect(days.isSubsetOf(other)).toBeFalse();
    expect(days.isSupersetOf(other)).toBeFalse();
    expect(days.isDisjointFrom(other)).toBeFalse();
    for (const opts of [
        { weekendDays: null },
        { holidays: null },
        { holidays: Array(2) },
        { workingHours: null },
    ]) {
        expect(() => createBusinessCalendar(opts as never)).toThrow(TypeError);
    }
});

test("reverse navigation includes a working instant but excludes closing time", () => {
    const monday = Temporal.Instant.from("2026-06-15T09:00Z");
    const sunday = monday.subtract({ hours: 24 });
    expect(nextWorkingTime(sunday).toInstant().equals(monday)).toBeTrue();
    expect(previousWorkingTime(monday).toInstant().equals(monday)).toBeTrue();
    expect(String(previousWorkingTime(sunday).toInstant())).toBe(
        "2026-06-12T16:59:59.999999999Z"
    );
    expect(
        String(subtractBusinessHours(monday, { hours: 1 }).toInstant())
    ).toBe("2026-06-12T16:00:00Z");
    expect(
        subtractBusinessHours(sunday, { minutes: 0 }).toInstant().equals(sunday)
    ).toBeTrue();
    expect(() => eachWorkingInterval(monday, sunday)).toThrow(RangeError);
    expect([...eachWorkingInterval(sunday, monday)]).toEqual([]);
});

test("fold windows are distinct, clipped and reversible to a nanosecond", () => {
    const cal = createBusinessCalendar({
        weekendDays: [],
        workingHours: {
            timeZone: "America/New_York",
            start: Temporal.PlainTime.from("01:15"),
            end: Temporal.PlainTime.from("01:45"),
        },
    });
    const a = Temporal.Instant.from("2026-11-01T05:30Z");
    const b = a.add({ hours: 1 });
    const windows = [...eachWorkingInterval(a, b, cal)];
    expect(
        windows.map((w) => [
            w.start.toInstant().toString(),
            w.end.toInstant().toString(),
            w.bounds,
        ])
    ).toEqual([
        ["2026-11-01T05:30:00Z", "2026-11-01T05:45:00Z", "[)"],
        ["2026-11-01T06:15:00Z", "2026-11-01T06:30:00Z", "[)"],
    ]);
    const duration = { minutes: 15, nanoseconds: 1 };
    const target = addBusinessHours(a, duration, cal);
    expect(
        subtractBusinessHours(target, duration, cal).toInstant().equals(a)
    ).toBeTrue();
});
