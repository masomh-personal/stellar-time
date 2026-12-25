// Minified and gzipped browser bundles of one typical import per task.
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const here = import.meta.dir;
const dist = join(here, "..", "dist");
const cases = {
    "stellar-time: cron next run": `export { nextCronRun, parseCron } from "${dist}/cron.js";`,
    "croner: cron next run": `export { Cron } from "croner";`,
    "cron-parser: cron next run": `export { CronExpressionParser } from "cron-parser";`,
    "stellar-time: expand an RRULE": `export { occurrences, parseRRule } from "${dist}/recurrence.js";`,
    "rrule: expand an RRULE": `export { RRule } from "rrule";`,
    "stellar-time: expand a recurrence set": `export { occurrences, parseRecurrenceSet } from "${dist}/recurrence.js";`,
    "rrule: expand a recurrence set": `export { rrulestr } from "rrule";`,
    "stellar-time: parse and format": `export { format } from "${dist}/format.js"; export { parsePlainDate } from "${dist}/parse.js";`,
    "date-fns: parse and format": `export { format, parse } from "date-fns";`,
    "luxon: parse and format": `export { DateTime } from "luxon";`,
    "dayjs: parse and format": `import dayjs from "dayjs"; import p from "dayjs/plugin/customParseFormat.js"; dayjs.extend(p); export { dayjs };`,
    "temporal-polyfill (extra where Temporal is missing)": `import "temporal-polyfill/global";`,
};

const sizes = {};
for (const [name, code] of Object.entries(cases)) {
    const entry = join(here, "entry.js");
    const result = await Bun.build({
        entrypoints: [entry],
        target: "browser",
        minify: true,
        files: { [entry]: code },
    });
    if (!result.success) throw new Error(result.logs.join("\n"));
    const text = await result.outputs[0].text();
    sizes[name] = { min: text.length, gzip: gzipSync(text).length };
}

if (process.argv.includes("--json")) {
    console.log(JSON.stringify(sizes));
} else {
    for (const [name, { min, gzip }] of Object.entries(sizes)) {
        console.log(
            `${name.padEnd(52)} min ${String(min).padStart(6)} B | gzip ${String(gzip).padStart(6)} B`
        );
    }
}
