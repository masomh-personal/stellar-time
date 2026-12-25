// Run after `bun run build` in the repository root, with node or bun.
import { Cron } from "croner";
import { CronExpressionParser } from "cron-parser";
import { format as fnsFormat, parse as fnsParse } from "date-fns";
import dayjs from "dayjs";
import customParseFormat from "dayjs/plugin/customParseFormat.js";
import { DateTime } from "luxon";
import { nextCronRun, parseCron } from "../dist/cron.js";
import { format } from "../dist/format.js";
import { parsePlainDate } from "../dist/parse.js";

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

const suites = {
    "next cron run, New York": {
        "stellar-time": () => nextCronRun(cron, instant),
        croner: () => job.nextRun(from),
        "cron-parser": () => {
            expression.reset();
            return expression.next();
        },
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
};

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
const results = Object.entries(suites).map(([task, cases]) => ({
    task,
    values: Object.entries(cases).map(([library, fn]) => [
        library,
        measure(fn),
    ]),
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
