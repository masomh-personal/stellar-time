import assert from "node:assert/strict";
import * as root from "../dist/index.js";
import * as probe from "../dist/probe.js";
import * as compare from "../dist/compare.js";
import * as calendar from "../dist/calendar.js";
import * as timezone from "../dist/timezone.js";
import * as formatMod from "../dist/format.js";
import * as parse from "../dist/parse.js";
import * as relative from "../dist/relative.js";
import * as interop from "../dist/interop.js";
import * as interval from "../dist/interval.js";
import * as business from "../dist/business.js";
import * as recurrence from "../dist/recurrence.js";
import * as cron from "../dist/cron.js";
import * as availability from "../dist/availability.js";
import * as cronDescription from "../dist/cron-description.js";
import * as holidays from "../dist/holidays.js";
import * as recurrenceDescription from "../dist/recurrence-description.js";
import { execFileSync } from "node:child_process";

const subpaths = {
    probe,
    compare,
    calendar,
    timezone,
    format: formatMod,
    parse,
    relative,
    interop,
    interval,
    business,
    recurrence,
    cron,
    availability,
    "cron-description": cronDescription,
    holidays,
    "recurrence-description": recurrenceDescription,
};

// 1. Verify root barrel re-exports match every subpath export by reference.
for (const [name, mod] of Object.entries(subpaths)) {
    for (const [exportName, value] of Object.entries(mod)) {
        assert.strictEqual(
            root[exportName],
            value,
            `Root export "${exportName}" does not match subpath "${name}" by reference.`
        );
    }
}

const subpathNames = new Set(
    Object.values(subpaths).flatMap((mod) => Object.keys(mod))
);
for (const exportName of Object.keys(root)) {
    assert.ok(
        subpathNames.has(exportName),
        `Root export "${exportName}" is not exported by any subpath.`
    );
}

// 2. Exercise every subpath end-to-end.
assert.strictEqual(probe.hasTemporalSupport(), true);
probe.assertTemporalSupport();

const d1 = parse.parsePlainDate("2026-06-15", "YYYY-MM-DD");
const d2 = parse.parsePlainDate("2026-06-20", "YYYY-MM-DD");
assert.strictEqual(compare.compareTemporal(d1, d2), -1);
assert.strictEqual(compare.isBefore(d1, d2), true);
assert.strictEqual(compare.isAfter(d2, d1), true);
assert.strictEqual(compare.isEqual(d1, d1), true);
assert.strictEqual(compare.isBetween(d1, d1, d2, "[]"), true);
assert.strictEqual(compare.min([d2, d1]), d1);
assert.strictEqual(compare.max([d2, d1]), d2);
assert.strictEqual(compare.clamp(d2, d1, d1), d1);
assert.deepStrictEqual(compare.sortAsc([d2, d1]), [d1, d2]);
assert.deepStrictEqual(compare.sortDesc([d1, d2]), [d2, d1]);

assert.strictEqual(calendar.startOfWeek(d1).toString(), "2026-06-15");
assert.strictEqual(calendar.endOfMonth(d1).toString(), "2026-06-30");
assert.strictEqual(calendar.quarterOfYear(d1), 2);
assert.strictEqual(calendar.isLeapYear(2024), true);
assert.strictEqual(
    calendar.monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
        fixedWeeks: true,
    }).length,
    6
);

const inst = interop.fromDate(new Date("2026-06-15T16:00:00.000Z"));
assert.strictEqual(
    interop.toDate(inst).toISOString(),
    "2026-06-15T16:00:00.000Z"
);
assert.strictEqual(
    interop.fromUnixSeconds(interop.toUnixSeconds(inst)).toString(),
    inst.toString()
);
assert.strictEqual(
    interop.fromUnixMilliseconds(interop.toUnixMilliseconds(inst)).toString(),
    inst.toString()
);

assert.strictEqual(timezone.isValidTimeZone("America/New_York"), true);
assert.strictEqual(timezone.isValidTimeZone("Invalid/Zone"), false);
const zdt = timezone.inTimeZone(inst, "America/New_York");
assert.strictEqual(
    timezone.getTimeZoneOffset("America/New_York", inst),
    "-04:00"
);
assert.strictEqual(timezone.isDST(zdt), true);
assert.notStrictEqual(timezone.nextDSTTransition(zdt), null);
assert.notStrictEqual(timezone.previousDSTTransition(zdt), null);
assert.strictEqual(
    timezone.formatTimeZoneName(zdt, { locale: "en-US", style: "short" }),
    "EDT"
);
assert.strictEqual(
    timezone.compareTimeZones("UTC", "America/New_York", inst),
    14400
);

assert.strictEqual(
    formatMod.format(zdt, "YYYY-MM-DD HH:mm Z zzz", { locale: "en-US" }),
    "2026-06-15 12:00 -04:00 EDT"
);

assert.strictEqual(
    parse.parsePlainTime("02:30 PM", "hh:mm A").toString(),
    "14:30:00"
);
assert.strictEqual(
    parse.parsePlainDateTime("2026-06-15 14:30", "YYYY-MM-DD HH:mm").toString(),
    "2026-06-15T14:30:00"
);
assert.strictEqual(
    parse.parseZonedDateTime("2026-06-15T12:00:00-04:00[America/New_York]")
        .offset,
    "-04:00"
);
assert.strictEqual(
    parse.parseInstant("2026-06-15T16:00:00Z").toString(),
    "2026-06-15T16:00:00Z"
);

const later = Temporal.Instant.from("2026-06-15T19:00:00Z");
assert.strictEqual(
    relative.formatRelative(later, { now: inst, locale: "en-US" }),
    "in 3 hours"
);
assert.strictEqual(
    relative.formatDuration(Temporal.Duration.from({ hours: 2, minutes: 30 }), {
        locale: "en-US",
        style: "short",
    }),
    "2 hr, 30 min"
);

const dr1 = interval.dateRange(d1, d2);
const dr2 = interval.dateRange(
    Temporal.PlainDate.from("2026-06-21"),
    Temporal.PlainDate.from("2026-06-25")
);
assert.strictEqual(interval.abuts(dr1, dr2), true);
assert.strictEqual(interval.merge([dr2, dr1]).length, 1);
assert.strictEqual(
    interval.contains(dr1, Temporal.PlainDate.from("2026-06-18")),
    true
);
const slot = interval.instantInterval(inst, later);
assert.strictEqual(interval.splitBy(slot, { hours: 1 }).length, 3);
assert.deepStrictEqual(
    interval
        .splitBy(
            interval.dateRange(
                Temporal.PlainDate.from("2026-01-31"),
                Temporal.PlainDate.from("2026-03-31")
            ),
            { months: 1 }
        )
        .map((part) => String(part.start)),
    ["2026-01-31", "2026-02-28", "2026-03-31"]
);
assert.strictEqual([...interval.eachHour(slot)].length, 3);
assert.strictEqual(
    String(interval.eachInterval(slot, { hours: 1 }).next().value?.end),
    String(inst.add({ hours: 1 }))
);
assert.strictEqual(
    formatMod.formatIsoWeekDate(Temporal.PlainDate.from("2027-01-01")),
    "2026-W53-5"
);
assert.strictEqual(
    parse.parseIsoWeekDate("2026-W53-5").toString(),
    "2027-01-01"
);
assert.throws(() => parse.parseIsoWeekDate("2025-W53-1"), RangeError);
assert.strictEqual(calendar.localeWeekSettings("de-DE").firstDay, 1);

const bizCal = business.createBusinessCalendar({
    holidays: [
        { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" },
    ],
});
assert.strictEqual(
    business.isBusinessDay(Temporal.PlainDate.from("2026-07-03"), bizCal),
    false
);
assert.strictEqual(
    business
        .addBusinessDays(Temporal.PlainDate.from("2026-07-02"), 1, bizCal)
        .toString(),
    "2026-07-06"
);

const rrule = recurrence.parseRRule(
    "FREQ=MONTHLY;BYDAY=3TU;COUNT=3",
    Temporal.ZonedDateTime.from("2026-01-01T09:00[America/New_York]")
);
assert.strictEqual([...recurrence.occurrences(rrule)].length, 3);
assert.strictEqual(recurrence.toRRule(rrule), "FREQ=MONTHLY;BYDAY=3TU;COUNT=3");

assert.strictEqual(
    calendar.fiscalYear(Temporal.PlainDate.from("2026-10-01"), {
        startMonth: 10,
    }),
    2027
);
assert.strictEqual(
    calendar.endOfDay(Temporal.PlainDateTime.from("2026-06-15T10:00")).hour,
    23
);
assert.strictEqual(
    timezone.classifyWallTime(
        Temporal.PlainDateTime.from("2026-03-08T02:30:00"),
        "America/New_York"
    ).status,
    "skipped"
);
assert.strictEqual(interval.intervalDuration(dr1).days, 6);
assert.strictEqual(interval.subtractAll([dr1], [dr2]).length, 1);
assert.strictEqual(interval.intersectAll([dr1], [dr1]).length, 1);
assert.strictEqual(business.holidaysInYear(2026, bizCal).length, 1);
assert.strictEqual(
    [
        ...business.eachHoliday(
            Temporal.PlainDate.from("2026-01-01"),
            Temporal.PlainDate.from("2026-12-31"),
            bizCal
        ),
    ].length,
    1
);

const cronExpr = cron.parseCron("0 9 * * MON-FRI", {
    timeZone: "America/New_York",
});
assert.strictEqual(
    cron.matchesCron(
        cronExpr,
        Temporal.ZonedDateTime.from("2026-06-15T09:00:00[America/New_York]")
    ),
    true
);
assert.strictEqual(
    cron
        .nextCronRun(
            cronExpr,
            Temporal.ZonedDateTime.from("2026-06-12T10:00:00[America/New_York]")
        )
        ?.toPlainDate()
        .toString(),
    "2026-06-15"
);
assert.strictEqual(
    cron
        .previousCronRun(
            cronExpr,
            Temporal.ZonedDateTime.from("2026-06-15T08:00:00[America/New_York]")
        )
        ?.toPlainDate()
        .toString(),
    "2026-06-12"
);
assert.strictEqual(
    [
        ...cron.cronRunsBetween(
            cronExpr,
            Temporal.ZonedDateTime.from(
                "2026-06-15T00:00:00[America/New_York]"
            ),
            Temporal.ZonedDateTime.from("2026-06-19T23:59:59[America/New_York]")
        ),
    ].length,
    5
);

// 2.2.0: weekly hours, slots, durations, strict tokens and cron syntax.
const weekly = business.createBusinessCalendar({
    workingSchedule: {
        timeZone: "UTC",
        weekly: { 1: [{ start: "09:00", end: "10:00" }] },
    },
});
const monday = Temporal.Instant.from("2026-06-15T00:00Z");
assert.strictEqual(
    Array.from(
        availability.eachAvailableSlot(monday, monday.add({ hours: 24 }), {
            calendar: weekly,
            duration: { minutes: 30 },
        })
    ).length,
    2
);
assert.strictEqual(parse.parseDuration("1h 30m").toString(), "PT1H30M");
assert.strictEqual(
    relative.formatDuration(Temporal.Duration.from({ seconds: 5400 }), {
        largestUnit: "hour",
        maxUnits: 1,
    }),
    "2 hours"
);
assert.throws(() => formatMod.format(d1, "yyyy", { strict: true }), RangeError);
assert.strictEqual(
    cronDescription.describeCron(cron.parseCron("0 9 * * 5L")),
    "At 09:00, on the last Friday of the month"
);

// 2.3.0: ranges, holidays, recurrence sets, descriptions and time zones.
assert.strictEqual(
    formatMod.formatRange(d1, d2, { dateStyle: "medium" }),
    "Jun 15\u2009–\u200920, 2026"
);
assert.strictEqual(holidays.easterSunday(2027).toString(), "2027-03-28");
const series = recurrence.parseRecurrenceSet(
    "DTSTART:20260602T090000Z\nRRULE:FREQ=MONTHLY;BYDAY=1TU,3TU;COUNT=2"
);
assert.strictEqual([...recurrence.occurrences(series)].length, 2);
assert.match(
    recurrenceDescription.describeRecurrence(series),
    /1st and 3rd Tuesday/
);
assert.ok(timezone.listTimeZones().includes("Asia/Kolkata"));

// Node's ICU aborts the process on some Scottish Gaelic calls, so a child
// process turns a regression into a failure here.
execFileSync(process.execPath, [
    ...process.execArgv,
    "--input-type=module",
    "-e",
    `
    import { format, formatRange } from ${JSON.stringify(import.meta.resolve("../dist/format.js"))};
    import { parsePlainDate } from ${JSON.stringify(import.meta.resolve("../dist/parse.js"))};
    const date = Temporal.PlainDate.from("2026-03-15");
    for (const pattern of ["D MMM YYYY", "D MMMM YYYY", "MMM YYYY", "MMMM YYYY"]) {
        const text = format(date, pattern, { locale: "gd" });
        parsePlainDate(pattern.startsWith("D") ? text : "15 " + text, pattern.startsWith("D") ? pattern : "D " + pattern, { locale: "gd" });
    }
    const month = date.toPlainYearMonth();
    for (const options of [{ month: "short", year: "numeric" }, { dateStyle: "medium" }]) {
        formatRange(date, date.add({ months: 2 }), { locale: "gd", ...options });
    }
    formatRange(month, month.add({ months: 2 }), { locale: "gd", month: "short", year: "numeric" });
    const at = Temporal.ZonedDateTime.from("2026-03-01T09:00[America/New_York]");
    formatRange(at, at.add({ months: 1 }), { locale: "gd", month: "short", year: "numeric", hour: "numeric" });
    `,
]);

console.log(
    `Node ESM smoke test passed on Node ${process.version} (all ${Object.keys(subpaths).length} subpaths + root barrel verified).`
);
