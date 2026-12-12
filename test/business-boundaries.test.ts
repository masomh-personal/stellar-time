import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    addBusinessHours,
    businessHoursBetween,
    createBusinessCalendar,
    eachBusinessDay,
    holidaysInYear,
    countBusinessDays,
} from "../src/business.js";

function windowCalendar(timeZone: string, start: string, end: string) {
    return createBusinessCalendar({
        weekendDays: [],
        workingHours: {
            timeZone,
            start: Temporal.PlainTime.from(start),
            end: Temporal.PlainTime.from(end),
        },
    });
}

test("ST-001: unsafe adjacent-year traversal cannot hang the test process", () => {
    const result = spawnSync(
        process.execPath,
        [
            "-e",
            `
        import { createBusinessCalendar, holidaysInYear } from "./src/business.ts";
        const cal = createBusinessCalendar({ holidays: [{kind:"custom", resolve:()=>null}] });
        try { holidaysInYear(Number.MAX_SAFE_INTEGER, cal); }
        catch (error) { if (error instanceof RangeError) process.exit(0); throw error; }
        process.exit(1);
    `,
        ],
        { timeout: 2000, killSignal: "SIGKILL" }
    );
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
});

test("partial ISO years retain only representable observed dates", () => {
    const cal = createBusinessCalendar({
        weekendDays: [],
        holidays: [
            { kind: "fixed", month: 4, day: 18, observance: "followingMonday" },
            { kind: "nthWeekday", month: 4, weekday: 1, nth: 3 },
            { kind: "fixed", month: 9, day: 13, observance: "followingMonday" },
            { kind: "fixed", month: 12, day: 31 },
            {
                kind: "custom",
                resolve(year) {
                    expect(year).toBeWithin(-271821, 275761);
                    return null;
                },
            },
        ],
    });
    expect(holidaysInYear(-271821, cal).map(String)).toEqual([
        "-271821-04-19",
        "-271821-09-13",
        "-271821-12-31",
    ]);
    expect(holidaysInYear(275760, cal).every((d) => d.month === 4)).toBeTrue();
    for (const y of [-271822, 275761])
        expect(() => holidaysInYear(y)).toThrow(RangeError);
    const last = Temporal.PlainDate.from("+275760-09-13");
    expect([...eachBusinessDay(last, last, cal)]).toHaveLength(1);
    expect(countBusinessDays(last, last, cal)).toBe(1);
});

test("ST-002: exact transition start never snaps to the previous fall", () => {
    const zone = "America/New_York";
    const cal = windowCalendar(zone, "02:00", "03:15");
    const a = Temporal.ZonedDateTime.from(`2026-03-07T23:00[${zone}]`);
    expect(String(addBusinessHours(a, { minutes: 10 }, cal))).toBe(
        "2026-03-08T03:10:00-04:00[America/New_York]"
    );
});

test("ST-003: skipped dates have no elapsed time", () => {
    const cal = windowCalendar("Pacific/Apia", "09:00", "17:00");
    const a = Temporal.Instant.from("2011-12-29T10:00Z");
    expect(businessHoursBetween(a, a.add({ hours: 48 }), cal).hours).toBe(16);
});

test("ST-004: partial fold windows credit each pass and exclude time between", () => {
    const cal = windowCalendar("America/New_York", "01:15", "01:45");
    const a = Temporal.Instant.from("2026-11-01T05:00Z")
        .toZonedDateTimeISO("UTC")
        .withCalendar("hebrew");
    const b = Temporal.Instant.from("2026-11-01T07:00Z");
    expect(businessHoursBetween(a, b, cal).minutes).toBe(0);
    expect(businessHoursBetween(a, b, cal).hours).toBe(1);
    const target = addBusinessHours(a, { minutes: 30, nanoseconds: 1 }, cal);
    expect(target.calendarId).toBe("hebrew");
    expect(String(target.toInstant())).toBe("2026-11-01T06:15:00.000000001Z");
});

test("SLA queries clip at representable instants", () => {
    for (const n of [-8640000000000000, 8640000000000000]) {
        const edge = Temporal.Instant.fromEpochMilliseconds(n);
        const lo = n < 0 ? edge : edge.subtract({ nanoseconds: 1 });
        const hi = lo.add({ nanoseconds: 1 });
        const cal = windowCalendar("+01:00", "00:00", "02:00");
        expect(businessHoursBetween(lo, hi, cal).nanoseconds).toBe(1);
        expect(
            addBusinessHours(lo, { nanoseconds: 1 }, cal).toInstant().equals(hi)
        ).toBeTrue();
    }
});
