import {
    addBusinessHours,
    businessHoursBetween,
    createBusinessCalendar,
} from "stellar-time/business";
import { format, formatRange } from "stellar-time/format";
import { easterSunday } from "stellar-time/holidays";
import { occurrences, parseRecurrenceSet } from "stellar-time/recurrence";
import { assertTemporalSupport, hasTemporalSupport } from "stellar-time/probe";
import { classifyWallTime, listTimeZones } from "stellar-time/timezone";

function serializeWallTime(isoWall: string, timeZone: string) {
    const result = classifyWallTime(
        Temporal.PlainDateTime.from(isoWall),
        timeZone
    );
    return {
        status: result.status,
        earlier: result.earlier.toString(),
        later: result.later.toString(),
    };
}

export function runFixture() {
    const hasSupport = hasTemporalSupport();
    assertTemporalSupport();

    // Timezone edge cases: New York gap, Berlin overlap, Lord Howe 30-min shift, Apia skipped date
    const timezone = {
        newYorkGap: serializeWallTime(
            "2026-03-08T02:30:00",
            "America/New_York"
        ),
        berlinOverlap: serializeWallTime(
            "2026-10-25T02:30:00",
            "Europe/Berlin"
        ),
        lordHoweGap: serializeWallTime(
            "2026-10-04T02:15:00",
            "Australia/Lord_Howe"
        ),
        lordHoweOverlap: serializeWallTime(
            "2026-04-05T01:45:00",
            "Australia/Lord_Howe"
        ),
        apiaSkippedDate: serializeWallTime(
            "2011-12-30T12:00:00",
            "Pacific/Apia"
        ),
    };

    // Business hours across observed holiday (Sat 2026-03-07 -> Fri 2026-03-06) + DST spring-forward (2026-03-08)
    const calendar = createBusinessCalendar({
        workingHours: {
            start: Temporal.PlainTime.from("09:00"),
            end: Temporal.PlainTime.from("17:00"),
            timeZone: "America/New_York",
        },
        holidays: [
            { kind: "fixed", month: 3, day: 7, observance: "nearestWeekday" },
        ],
    });
    const opened = Temporal.ZonedDateTime.from(
        "2026-03-05T15:00[America/New_York]"
    );
    const due = addBusinessHours(opened, { hours: 4 }, calendar);
    const elapsedHours = businessHoursBetween(opened, due, calendar).total(
        "hours"
    );

    const business = {
        opened: opened.toString(),
        due: due.toString(),
        elapsedHours,
    };

    // Fixed instant, time zone, and locale for SSR vs browser parity
    const ssrInstant = Temporal.Instant.from("2026-03-08T07:30:00Z");
    const zoned = ssrInstant.toZonedDateTimeISO("America/New_York");
    const parity = {
        instant: ssrInstant.toString(),
        timeZone: "America/New_York",
        locale: "en-US",
        zonedIso: zoned.toString(),
        calendarFields: {
            year: zoned.year,
            month: zoned.month,
            day: zoned.day,
            hour: zoned.hour,
            minute: zoned.minute,
            second: zoned.second,
            offset: zoned.offset,
        },
        formatted: format(zoned, "dddd, MMMM D, YYYY HH:mm zzz", {
            locale: "en-US",
        }),
    };

    const series = parseRecurrenceSet(
        "DTSTART;TZID=America/New_York:20260303T090000\nRRULE:FREQ=MONTHLY;BYDAY=1TU,3TU;COUNT=3"
    );
    const additions = {
        // ICU versions space range parts differently.
        range: formatRange(
            Temporal.PlainDate.from("2026-06-15"),
            Temporal.PlainDate.from("2026-06-18"),
            { dateStyle: "medium" }
        ).replace(/\s/g, " "),
        easter: easterSunday(2027).toString(),
        series: Array.from(occurrences(series), String),
        greekMonth: format(Temporal.PlainDate.from("2026-03-15"), "MMMM YYYY", {
            locale: "el",
        }),
        hasModernZone: listTimeZones().includes("Asia/Kolkata"),
    };

    return {
        additions,
        probe: { hasSupport },
        timezone,
        business,
        parity,
    };
}
