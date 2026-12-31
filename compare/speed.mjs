// Run after `bun run build` in the repository root, with node or bun.
import assert from "node:assert/strict";
import { Cron } from "croner";
import { CronExpressionParser } from "cron-parser";
import { format as fnsFormat, parse as fnsParse } from "date-fns";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat.js";
import { DateTime } from "luxon";
import rrule from "rrule";
import { nextCronRun, parseCron } from "../dist/cron.js";
import { format } from "../dist/format.js";
import { parsePlainDate } from "../dist/parse.js";
import { occurrences, parseRRule } from "../dist/recurrence.js";

dayjs.extend(customParseFormat);

const zone = "America/New_York";
const from = new Date("2026-06-15T12:00:00Z");
const instant = Temporal.Instant.from("2026-06-15T12:00:00Z");
const cron = parseCron("30 9 * * MON-FRI", { timeZone: zone });
const job = new Cron("30 9 * * MON-FRI", { timezone: zone });
const expression = CronExpressionParser.parse("30 9 * * MON-FRI", {
    tz: zone,
    currentDate: from,
});
const plain = Temporal.PlainDate.from("2026-06-15");
const date = new Date(2026, 5, 15);
const luxon = DateTime.fromISO("2026-06-15");
const day = dayjs("2026-06-15");

const rule = parseRRule(
    "FREQ=WEEKLY;BYDAY=MO,FR;COUNT=100",
    Temporal.ZonedDateTime.from(`2026-06-15T09:30[${zone}]`)
);
// `noCache` makes each call expand the rule instead of copying the last result.
const rruleRule = new rrule.RRule(
    {
        freq: rrule.RRule.WEEKLY,
        byweekday: [rrule.RRule.MO, rrule.RRule.FR],
        count: 100,
        dtstart: rrule.datetime(2026, 6, 15, 9, 30),
        tzid: zone,
    },
    true
);

const english = { locale: "en-US" };
const luxonEnglish = luxon.setLocale("en-US");

const RECURRENCE = "expand 100 weekly dates";
const MONTH_PARSE = "parse a month name";
const MONTH_FORMAT = "format a month name";
const suites = {
    "next cron run, New York": {
        "stellar-time": () => nextCronRun(cron, instant),
        croner: () => job.nextRun(from),
        "cron-parser": () => {
            expression.reset();
            return expression.next();
        },
    },
    [RECURRENCE]: {
        "stellar-time": () => Array.from(occurrences(rule)),
        rrule: () => rruleRule.all(),
    },
    "parse a date": {
        "stellar-time": () => parsePlainDate("2026-06-15", "YYYY-MM-DD"),
        "date-fns": () => fnsParse("2026-06-15", "yyyy-MM-dd", date),
        luxon: () => DateTime.fromFormat("2026-06-15", "yyyy-MM-dd"),
        dayjs: () => dayjs("2026-06-15", "YYYY-MM-DD", true),
    },
    "format a date": {
        "stellar-time": () => format(plain, "YYYY-MM-DD"),
        "date-fns": () => fnsFormat(date, "yyyy-MM-dd"),
        luxon: () => luxon.toFormat("yyyy-MM-dd"),
        dayjs: () => day.format("YYYY-MM-DD"),
    },
    [MONTH_PARSE]: {
        "stellar-time": () => parsePlainDate("15 June 2026", "D MMMM YYYY"),
        "date-fns": () => fnsParse("15 June 2026", "d MMMM yyyy", date),
        luxon: () =>
            DateTime.fromFormat("15 June 2026", "d MMMM yyyy", english),
        dayjs: () => dayjs("15 June 2026", "D MMMM YYYY", true),
    },
    [MONTH_FORMAT]: {
        "stellar-time": () => format(plain, "D MMMM YYYY"),
        "date-fns": () => fnsFormat(date, "d MMMM yyyy"),
        luxon: () => luxonEnglish.toFormat("d MMMM yyyy"),
        dayjs: () => day.format("D MMMM YYYY"),
    },
};

// Every library must give the same answer, or its time means nothing.
const PARSED_DATE = {
    "stellar-time": (result) => result.toString(),
    "date-fns": (result) => fnsFormat(result, "yyyy-MM-dd"),
    luxon: (result) => result.toISODate(),
    dayjs: (result) => result.format("YYYY-MM-DD"),
};

function assertSameResults(task, cases) {
    for (const [library, fn] of Object.entries(cases)) {
        if (task === MONTH_PARSE) {
            const parsed = PARSED_DATE[library](fn());
            assert.equal(parsed, "2026-06-15", library);
        }
        if (task === MONTH_FORMAT) {
            assert.equal(fn(), "15 June 2026", library);
        }
    }
}

let sink;
function measure(fn) {
    for (let i = 0; i < 2000; i++) sink = fn();
    const samples = [];
    for (let s = 0; s < 30; s++) {
        const start = performance.now();
        for (let i = 0; i < 500; i++) sink = fn();
        samples.push(((performance.now() - start) * 1000) / 500);
    }
    return samples.sort((a, b) => a - b)[15];
}

const runtime = process.versions.bun
    ? `Bun ${process.versions.bun}`
    : `Node ${process.version}`;
// rrule's `TZID` results follow the host time zone; they are real instants
// only under UTC, so that suite runs there, and only if both libraries agree.
function measureSuite(task, cases) {
    assertSameResults(task, cases);
    const host = process.env.TZ;
    if (task === RECURRENCE) {
        process.env.TZ = "UTC";
        const expected = cases["stellar-time"]().map(
            (date) => date.epochMilliseconds
        );
        assert.equal(expected.length, 100);
        assert.deepEqual(
            cases.rrule().map((date) => date.getTime()),
            expected
        );
    }
    const values = Object.entries(cases).map(([library, fn]) => [
        library,
        measure(fn),
    ]);
    if (host === undefined) delete process.env.TZ;
    else process.env.TZ = host;
    return values;
}

const results = Object.entries(suites).map(([task, cases]) => ({
    task,
    values: measureSuite(task, cases),
}));
if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ runtime, results }));
} else {
    console.log(runtime);
    for (const { task, values } of results) {
        console.log(`\n${task} (median µs)`);
        for (const [library, us] of values) {
            console.log(`  ${library.padEnd(13)} ${us.toFixed(2)}`);
        }
    }
}
if (sink === Symbol.for("never")) console.log(sink);
