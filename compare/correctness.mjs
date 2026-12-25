// Run after `bun run build` in the repository root: node correctness.mjs
import { Cron } from "croner";
import { CronExpressionParser } from "cron-parser";
import { TZDate } from "@date-fns/tz";
import { format as fnsFormat, isValid, parse as fnsParse } from "date-fns";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat.js";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import { DateTime } from "luxon";
import rrule from "rrule";
import { nextCronRun, parseCron } from "../dist/cron.js";
import { format } from "../dist/format.js";
import { parsePlainDate, parsePlainDateTime } from "../dist/parse.js";
import { occurrences, parseRecurrenceSet } from "../dist/recurrence.js";

dayjs.extend(customParseFormat);
dayjs.extend(utc);
dayjs.extend(timezone);

const iso = (ms) => new Date(ms).toISOString().slice(0, 16) + "Z";
const take = (count, next) => {
    const out = [];
    for (let i = 0; i < count; i++) out.push(next());
    return out;
};
const attempt = (fn) => {
    try {
        return fn();
    } catch {
        return "throws";
    }
};

const cronRunners = {
    "stellar-time": (expression, zone, from, count) => {
        const cron = parseCron(expression, { timeZone: zone });
        let at = Temporal.Instant.from(from);
        return take(count, () => {
            const run = nextCronRun(cron, at);
            at = run.toInstant();
            return iso(run.epochMilliseconds);
        });
    },
    croner: (expression, zone, from, count) =>
        new Cron(expression, { timezone: zone })
            .nextRuns(count, new Date(from))
            .map((date) => iso(date.getTime())),
    "cron-parser": (expression, zone, from, count) => {
        const it = CronExpressionParser.parse(expression, {
            tz: zone,
            currentDate: new Date(from),
        });
        return take(count, () => iso(it.next().getTime()));
    },
};

const NY = "America/New_York";
const cronCases = [
    ["Skipped time, fixed daily job", "30 2 * * *", NY, "2026-03-07T12:00Z", 2],
    [
        "Repeated time, fixed daily job",
        "30 1 * * *",
        NY,
        "2026-10-31T12:00Z",
        2,
    ],
    [
        "Every 30 minutes across fall-back",
        "*/30 * * * *",
        NY,
        "2026-11-01T04:45Z",
        6,
    ],
    [
        "Every 30 minutes across spring-forward",
        "*/30 * * * *",
        NY,
        "2026-03-08T06:15Z",
        4,
    ],
    ["Last day of month", "0 0 L * *", "UTC", "2028-01-15T00:00Z", 3],
    ["Last Friday", "0 9 * * 5L", "UTC", "2026-01-01T00:00Z", 3],
    ["First Monday", "0 9 * * MON#1", "UTC", "2026-01-01T00:00Z", 3],
    ["Day OR weekday", "0 0 1 * MON", "UTC", "2026-06-01T00:00Z", 4],
    [
        "Stepped day with weekday",
        "0 0 */2 * MON",
        "UTC",
        "2026-06-01T00:00Z",
        4,
    ],
    ["Leap day", "0 0 29 2 *", "UTC", "2026-01-01T00:00Z", 2],
];

console.log("## Cron");
for (const [name, expression, zone, from, count] of cronCases) {
    console.log(`\n${name}: "${expression}" (${zone}) after ${from}`);
    for (const [library, run] of Object.entries(cronRunners)) {
        console.log(
            `  ${library.padEnd(13)} ${[attempt(() => run(expression, zone, from, count))].flat().join(" ")}`
        );
    }
}

const parsers = {
    "stellar-time": (input) => String(parsePlainDate(input, "YYYY-MM-DD")),
    "date-fns": (input) => {
        const date = fnsParse(input, "yyyy-MM-dd", new Date(2026, 0, 1));
        return isValid(date) ? date.toDateString() : "invalid";
    },
    luxon: (input) => {
        const date = DateTime.fromFormat(input, "yyyy-MM-dd");
        return date.isValid ? date.toISODate() : "invalid";
    },
    "dayjs (strict)": (input) => {
        const date = dayjs(input, "YYYY-MM-DD", true);
        return date.isValid() ? date.format("YYYY-MM-DD") : "invalid";
    },
    "dayjs (default)": (input) => {
        const date = dayjs(input, "YYYY-MM-DD");
        return date.isValid() ? date.format("YYYY-MM-DD") : "invalid";
    },
};

console.log("\n## Parsing yyyy-MM-dd");
for (const input of [
    "2026-02-30",
    "2028-02-29",
    "2026-6-15",
    "2026-06-15junk",
    "26-06-15",
]) {
    console.log(`\n"${input}"`);
    for (const [library, run] of Object.entries(parsers)) {
        console.log(`  ${library.padEnd(16)} ${attempt(() => run(input))}`);
    }
}

const formatters = {
    "stellar-time": (at) =>
        format(Temporal.Instant.from(at), "YYYY-MM-DD HH:mm Z", {
            timeZone: NY,
        }),
    "date-fns": (at) =>
        fnsFormat(new TZDate(Date.parse(at), NY), "yyyy-MM-dd HH:mm xxx"),
    luxon: (at) =>
        DateTime.fromISO(at, { zone: NY }).toFormat("yyyy-MM-dd HH:mm ZZ"),
    dayjs: (at) => dayjs(at).tz(NY).format("YYYY-MM-DD HH:mm Z"),
};

console.log("\n## Formatting around DST (America/New_York)");
for (const at of [
    "2026-03-08T06:59:00Z",
    "2026-03-08T07:00:00Z",
    "2026-11-01T05:30:00Z",
    "2026-11-01T06:30:00Z",
]) {
    console.log(`\n${at}`);
    for (const [library, run] of Object.entries(formatters)) {
        console.log(`  ${library.padEnd(13)} ${attempt(() => run(at))}`);
    }
}

const zonedParsers = {
    // The pattern parser returns wall time; Temporal resolves it, so the policy is explicit.
    "stellar-time": (text) =>
        String(
            parsePlainDateTime(text, "YYYY-MM-DD HH:mm").toZonedDateTime(NY)
        ).slice(0, 22),
    "stellar-time (reject)": (text) =>
        String(
            parsePlainDateTime(text, "YYYY-MM-DD HH:mm").toZonedDateTime(NY, {
                disambiguation: "reject",
            })
        ),
    "date-fns": (text) =>
        fnsParse(text, "yyyy-MM-dd HH:mm", TZDate.tz(NY)).toISOString(),
    luxon: (text) =>
        DateTime.fromFormat(text, "yyyy-MM-dd HH:mm", { zone: NY }).toISO(),
    dayjs: (text) => dayjs.tz(text, "YYYY-MM-DD HH:mm", NY).format(),
};

console.log("\n## Parsing skipped and repeated local times (America/New_York)");
for (const text of ["2026-03-08 02:30", "2026-11-01 01:30"]) {
    console.log(`\n${text}`);
    for (const [library, run] of Object.entries(zonedParsers)) {
        console.log(`  ${library.padEnd(22)} ${attempt(() => run(text))}`);
    }
}

// Luxon and Day.js pick a repeated hour from the offset in force when the code
// runs, so show both halves of the year.
const RealDate = Date;
console.log("\n## Repeated time, by the month the code runs in");
for (const now of ["2026-01-15T12:00:00Z", "2026-07-15T12:00:00Z"]) {
    const at = RealDate.parse(now);
    globalThis.Date = class extends RealDate {
        constructor(...args) {
            super(...(args.length > 0 ? args : [at]));
        }
        static now() {
            return at;
        }
    };
    console.log(`\nrun in ${now.slice(0, 7)}, parsing 2026-11-01 01:30`);
    for (const [library, run] of Object.entries(zonedParsers)) {
        console.log(
            `  ${library.padEnd(22)} ${attempt(() => run("2026-11-01 01:30"))}`
        );
    }
}
globalThis.Date = RealDate;

// Both libraries read the same RFC 5545 text. rrule returns `Date` values, and
// is run under several host time zones because its TZID results depend on them.
const recurrenceRunners = {
    "stellar-time": (text) =>
        Array.from(occurrences(parseRecurrenceSet(text)), (date) =>
            iso(date.epochMilliseconds)
        ),
    rrule: (text) =>
        rrule
            .rrulestr(text)
            .all()
            .map((date) => iso(date.getTime())),
};

const recurrenceCases = [
    [
        "Weekly 09:00 New York",
        "DTSTART;TZID=America/New_York:20260302T090000\nRRULE:FREQ=WEEKLY;COUNT=2",
    ],
    [
        "Skipped 02:30 New York",
        "DTSTART;TZID=America/New_York:20260307T023000\nRRULE:FREQ=DAILY;COUNT=3",
    ],
    [
        "1st and 3rd Tuesday, UTC",
        "DTSTART:20260101T090000Z\nRRULE:FREQ=MONTHLY;BYDAY=1TU,3TU;COUNT=4",
    ],
    [
        "Day 31, UTC",
        "DTSTART:20260101T090000Z\nRRULE:FREQ=MONTHLY;BYMONTHDAY=31;COUNT=3",
    ],
    [
        "Last weekday, UTC",
        "DTSTART:20260101T090000Z\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3",
    ],
];

console.log("\n## Recurrence");
const hostZone = process.env.TZ;
for (const host of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) {
    process.env.TZ = host;
    console.log(`\nhost time zone ${host}`);
    for (const [name, text] of recurrenceCases) {
        console.log(`  ${name}`);
        for (const [library, run] of Object.entries(recurrenceRunners)) {
            console.log(
                `    ${library.padEnd(13)} ${[attempt(() => run(text))].flat().join(" ")}`
            );
        }
    }
}
if (hostZone === undefined) delete process.env.TZ;
else process.env.TZ = hostZone;
