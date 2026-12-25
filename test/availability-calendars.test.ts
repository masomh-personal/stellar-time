import { describe, expect, test } from "bun:test";
import { eachAvailableSlot } from "../src/availability.js";
import {
    createBusinessCalendar,
    type BusinessCalendar,
} from "../src/business.js";
import { instantInterval } from "../src/interval.js";

const MINUTE = 60_000_000_000n;

type Window = readonly [start: string, end: string];

/** A calendar written out, so the model never asks the library about it. */
interface Hours {
    readonly timeZone: string;
    readonly start: string;
    readonly end: string;
    readonly weekend?: readonly (1 | 2 | 3 | 4 | 5 | 6 | 7)[];
    readonly holidays?: readonly string[];
    readonly overrides?: Readonly<Record<string, readonly Window[]>>;
}

const DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function calendar({
    timeZone,
    start,
    end,
    weekend = [],
    holidays = [],
    overrides = {},
}: Hours): BusinessCalendar {
    return createBusinessCalendar({
        weekendDays: weekend,
        holidays: holidays.map((date) => ({
            kind: "date",
            date: Temporal.PlainDate.from(date),
        })),
        workingSchedule: {
            timeZone,
            weekly: Object.fromEntries(
                DAYS.filter((day) => !weekend.includes(day)).map((day) => [
                    day,
                    [{ start, end }],
                ])
            ),
            overrides: Object.entries(overrides).map(([date, windows]) => ({
                date,
                windows: windows.map(([from, to]) => ({
                    start: from,
                    end: to,
                })),
            })),
        },
    });
}

// Names the window open at an instant from its wall clock, if any.
function windowAt(hours: Hours, ns: bigint): string | undefined {
    const wall = new Temporal.ZonedDateTime(ns, hours.timeZone);
    const date = wall.toPlainDate().toString();
    const time = wall.toPlainTime().toString().slice(0, 5);
    const override = hours.overrides?.[date];
    const closed =
        hours.holidays?.includes(date) ||
        hours.weekend?.includes(wall.dayOfWeek as 1);
    const windows: readonly Window[] =
        override ?? (closed ? [] : [[hours.start, hours.end]]);
    const index = windows.findIndex(([from, to]) => time >= from && time < to);
    return index < 0 ? undefined : `${date}#${index}`;
}

type Span = readonly [start: bigint, end: bigint];

// Tries every minute: a slot needs one window per calendar throughout, and lies
// on the grid of the latest of those windows' first instants.
function model(
    calendars: readonly Hours[],
    from: bigint,
    to: bigint,
    step: bigint,
    busy: readonly Span[]
): Span[] {
    const open = calendars.map((hours) => {
        const ids = new Map<bigint, string>();
        const origins = new Map<string, bigint>();
        const day = 1440n * MINUTE;
        for (let ns = from - 2n * day; ns < to + day; ns += MINUTE) {
            const id = windowAt(hours, ns);
            if (id === undefined) continue;
            ids.set(ns, id);
            if (!origins.has(id)) origins.set(id, ns);
        }
        return { ids, origins };
    });
    const length = 30n * MINUTE;
    const result: Span[] = [];
    for (let ns = from; ns + length <= to; ns += MINUTE) {
        let origin: bigint | undefined;
        const fits = open.every(({ ids, origins }) => {
            const id = ids.get(ns);
            if (id === undefined) return false;
            for (let at = ns; at < ns + length; at += MINUTE) {
                if (ids.get(at) !== id) return false;
            }
            const first = origins.get(id)!;
            if (origin === undefined || first > origin) origin = first;
            return true;
        });
        if (!fits || (ns - origin!) % step !== 0n) continue;
        if (busy.some(([lo, hi]) => ns < hi && ns + length > lo)) continue;
        result.push([ns, ns + length]);
    }
    return result;
}

const WEEKEND = [6, 7] as const;
const newYorkHours: Hours = {
    timeZone: "America/New_York",
    start: "09:00",
    end: "17:00",
    weekend: WEEKEND,
};
const londonHours: Hours = {
    timeZone: "Europe/London",
    start: "09:15",
    end: "17:45",
    weekend: WEEKEND,
};
const aucklandHours: Hours = {
    timeZone: "Pacific/Auckland",
    start: "08:00",
    end: "12:00",
};
const honoluluHours: Hours = {
    timeZone: "Pacific/Honolulu",
    start: "09:00",
    end: "17:00",
};
const nightHours: Hours = {
    timeZone: "America/New_York",
    start: "00:00",
    end: "03:00",
};
// Clocks go back half an hour at 15:00Z on 4 April 2026.
const lordHoweHours: Hours = {
    timeZone: "Australia/Lord_Howe",
    start: "01:00",
    end: "04:00",
    holidays: ["2026-04-06"],
    overrides: { "2026-04-07": [["01:10", "02:40"]] },
};
const utcHours: Hours = {
    timeZone: "UTC",
    start: "14:00",
    end: "18:00",
    holidays: ["2026-04-05"],
    overrides: { "2026-04-04": [["13:40", "17:20"]] },
};

const newYork = calendar(newYorkHours);
const london = calendar(londonHours);

const starts = (
    calendars: BusinessCalendar[],
    from: Temporal.Instant,
    to: Temporal.Instant,
    busy: readonly Span[] = []
): { spans: Span[]; zones: string[] } => {
    const slots = Array.from(
        eachAvailableSlot(from, to, {
            calendars,
            duration: { minutes: 30 },
            step: { minutes: 20 },
            busy: busy.map(([lo, hi]) =>
                instantInterval(
                    Temporal.Instant.fromEpochNanoseconds(lo),
                    Temporal.Instant.fromEpochNanoseconds(hi)
                )
            ),
        })
    );
    return {
        spans: slots.map((slot) => [
            slot.start.epochNanoseconds,
            slot.end.epochNanoseconds,
        ]),
        zones: [...new Set(slots.map((slot) => slot.start.timeZoneId))],
    };
};

describe("Basics", () => {
    test("one calendar equals the calendar option", () => {
        const from = Temporal.Instant.from("2026-06-15T00:07Z");
        const to = from.add({ hours: 96 });
        const expected = Array.from(
            eachAvailableSlot(from, to, {
                calendar: newYork,
                duration: { minutes: 45 },
            }),
            String
        );
        const result = Array.from(
            eachAvailableSlot(from, to, {
                calendars: [newYork],
                duration: { minutes: 45 },
            }),
            String
        );
        expect(result).toEqual(expected);
    });

    test("slots are in the first calendar's zone", () => {
        const expected = "America/New_York";
        const result = eachAvailableSlot(
            Temporal.Instant.from("2026-06-15T00:00Z"),
            Temporal.Instant.from("2026-06-17T00:00Z"),
            { calendars: [newYork, london], duration: { minutes: 30 } }
        ).next().value?.start.timeZoneId;
        expect(result).toBe(expected);
    });
});

describe("Edge Cases", () => {
    test("matches a brute-force model across zones, folds and bookings", () => {
        const cases: [Hours[], string, number][] = [
            [[newYorkHours, londonHours], "2026-03-06T13:07Z", 120],
            [[londonHours, newYorkHours], "2026-10-23T00:00Z", 120],
            [[aucklandHours, honoluluHours], "2026-06-14T00:11Z", 72],
            [[nightHours, nightHours], "2026-11-01T00:00Z", 24],
            [[lordHoweHours, utcHours], "2026-04-04T14:07Z", 3],
            [[utcHours, lordHoweHours], "2026-04-03T00:07Z", 108],
        ];
        for (const [hours, first, length] of cases) {
            const from = Temporal.Instant.from(first);
            const to = from.add({ hours: length });
            const at = (minutes: number): bigint =>
                from.epochNanoseconds + BigInt(minutes) * MINUTE;
            const busy: Span[] = [
                [at(63), at(71)],
                [at(1_500), at(1_544)],
            ];
            const expected = model(
                hours,
                from.epochNanoseconds,
                to.epochNanoseconds,
                20n * MINUTE,
                busy
            );
            const result = starts(hours.map(calendar), from, to, busy);
            expect(expected.length).toBeGreaterThan(0);
            expect(result.spans).toEqual(expected);
            expect(result.zones).toEqual([hours[0]!.timeZone]);
        }
    }, 60_000);

    test("never-overlapping calendars give no slots", () => {
        const from = Temporal.Instant.from("2026-06-15T00:00Z");
        const expected: Span[] = [];
        const result = starts(
            [
                calendar({ timeZone: "UTC", start: "09:00", end: "10:00" }),
                calendar({ timeZone: "UTC", start: "10:00", end: "11:00" }),
            ],
            from,
            from.add({ hours: 240 })
        );
        expect(result.spans).toEqual(expected);
    });

    test("validates the choice of hours", () => {
        const from = Temporal.Instant.from("2026-06-15T00:00Z");
        const duration = { minutes: 30 };
        const run = (options: object) => () =>
            eachAvailableSlot(from, from, { duration, ...options } as never);
        const expected = [
            TypeError,
            TypeError,
            RangeError,
            TypeError,
            TypeError,
        ];
        const result = [
            run({}),
            run({ calendar: newYork, calendars: [london] }),
            run({ calendars: [] }),
            run({ calendars: newYork }),
            run({ calendars: [{}] }),
        ];
        result.forEach((value, i) => expect(value).toThrow(expected[i]!));
    });
});
