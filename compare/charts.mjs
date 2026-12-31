// Measures with speed.mjs and size.mjs, then writes the chart data for the docs
// site and the SVG images for the README, so neither can disagree with a
// measurement. Run after `bun run build`.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dir;
const site = join(here, "..", "docs-site");

function measure(command, script) {
    return JSON.parse(
        execFileSync(command, [script, "--json"], {
            cwd: here,
            encoding: "utf8",
            timeout: 600_000,
        })
    );
}

const OURS = "stellar-time";
const NAMES = { luxon: "Luxon", dayjs: "Day.js" };
const SPEED_TASKS = {
    "next cron run, New York": {
        title: "Find the next cron run",
        detail: "New York time zone",
    },
    "expand 100 weekly dates": {
        title: "Expand a recurrence",
        detail: "100 weekly dates, New York",
    },
    "parse a date": { title: "Parse a date", detail: "2026-06-15" },
    "format a date": { title: "Format a date", detail: "YYYY-MM-DD" },
    "parse a month name": {
        title: "Parse a month name",
        detail: "15 June 2026",
    },
    "format a month name": {
        title: "Format a month name",
        detail: "D MMMM YYYY",
    },
};
const SIZE_TASKS = [
    {
        title: "Cron scheduling",
        detail: "find the next run",
        task: "cron next run",
        libraries: [OURS, "croner", "cron-parser"],
    },
    {
        title: "Recurrence",
        detail: "read and expand an RRULE",
        task: "expand an RRULE",
        libraries: [OURS, "rrule"],
    },
    {
        title: "Parsing and formatting",
        detail: "read and write a date",
        task: "parse and format",
        libraries: [OURS, "date-fns", "luxon", "dayjs"],
    },
];

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;
const microseconds = (us) => `${us.toFixed(us < 10 ? 1 : 0)} µs`;

/** A headline for the card, only when stellar-time actually wins. */
function lead(rows, word, suffix) {
    const [ours, ...others] = rows;
    const ratio = Math.min(...others.map((row) => row.value)) / ours.value;
    // Under 1.05 the headline would read "1.0×".
    return ratio >= 1.05 ? `${ratio.toFixed(1)}× ${word} ${suffix}` : "";
}

function collect() {
    const speed = measure("node", "speed.mjs");
    const size = measure("bun", "size.mjs");
    const polyfill =
        size["temporal-polyfill (extra where Temporal is missing)"].gzip;
    return {
        runtime: speed.runtime,
        speed: speed.results.map(({ task, values }) => {
            const rows = values.map(([library, value]) => ({
                library: NAMES[library] ?? library,
                value,
                label: microseconds(value),
            }));
            return {
                ...SPEED_TASKS[task],
                lead: lead(rows, "faster", "than the next best"),
                rows,
            };
        }),
        size: SIZE_TASKS.map(({ title, detail, task, libraries }) => {
            const rows = libraries.map((library) => {
                const value = size[`${library}: ${task}`].gzip;
                return {
                    library: NAMES[library] ?? library,
                    value,
                    label: kb(value),
                    ...(library === OURS
                        ? {
                              extra: polyfill,
                              extraLabel: `+${kb(polyfill)} polyfill`,
                          }
                        : {}),
                };
            });
            return {
                title,
                detail,
                lead: lead(rows, "smaller", "with built-in Temporal"),
                rows,
            };
        }),
    };
}

// GitHub's README column, so the text shows at the size drawn here.
const WIDTH = 830;
const LABEL = 150;
const BAR = 460;

const text = (x, y, content, attributes = "") =>
    `<text x="${x}" y="${y}" ${attributes}>${content}</text>`;
const rect = (x, y, width, height, attributes) =>
    `<rect x="${x.toFixed(1)}" y="${y}" width="${width.toFixed(1)}" height="${height}" ${attributes}/>`;

/** One panel per task, each value written where its bar ends. */
function svg({ title, subtitle, tasks, footnote }) {
    let y = 70;
    const body = [];
    for (const task of tasks) {
        const height = 56 + task.rows.length * 30;
        body.push(
            rect(12, y, WIDTH - 24, height, 'rx="10" class="panel"'),
            text(
                28,
                y + 28,
                `<tspan class="task">${task.title}</tspan><tspan class="note" dx="10">${task.detail}</tspan>`
            ),
            text(
                WIDTH - 28,
                y + 28,
                task.lead,
                'text-anchor="end" class="ours"'
            )
        );
        const max = Math.max(...task.rows.map((r) => r.value + (r.extra ?? 0)));
        task.rows.forEach((row, i) => {
            const rowY = y + 46 + i * 30;
            const ours = row.library === OURS;
            const width = (row.value / max) * BAR;
            const extra = ((row.extra ?? 0) / max) * BAR;
            body.push(
                text(
                    LABEL - 12,
                    rowY + 15,
                    row.library,
                    `text-anchor="end"${ours ? ' class="ours"' : ""}`
                ),
                rect(
                    LABEL,
                    rowY,
                    width,
                    20,
                    `rx="3" fill="${ours ? "#f5b971" : "#64748b"}"`
                ),
                extra
                    ? rect(
                          LABEL + width,
                          rowY,
                          extra,
                          20,
                          'rx="3" fill="#7c5c34"'
                      )
                    : "",
                text(
                    (LABEL + width + extra + 10).toFixed(1),
                    rowY + 15,
                    `${row.label}${row.extraLabel ? `<tspan class="note" dx="6">${row.extraLabel}</tspan>` : ""}`,
                    ours ? 'class="ours"' : ""
                )
            );
        });
        y += height + 14;
    }
    const height = y + 22;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-label="${title}. ${subtitle}">
<style>text{font:14px system-ui,sans-serif;fill:#cbd5e1}.title{font-size:20px;font-weight:700;fill:#f8fafc}.task{font-size:16px;font-weight:700;fill:#f8fafc}.ours{font-weight:700;fill:#f5b971}.note{font-size:12.5px;font-weight:400;fill:#94a3b8}.panel{fill:#1c2231;stroke:#2f384d}</style>
${rect(0, 0, WIDTH, height, 'rx="12" fill="#131722"')}
${text(28, 34, title, 'class="title"')}
${text(28, 56, subtitle, 'class="note"')}
${body.filter(Boolean).join("\n")}
${text(28, y + 6, footnote, 'class="note"')}
</svg>
`;
}

const data = collect();

mkdirSync(join(site, "public", "charts"), { recursive: true });
mkdirSync(join(site, "src", "data"), { recursive: true });
writeFileSync(
    join(site, "src", "data", "benchmarks.json"),
    `${JSON.stringify(data, null, 4)}\n`
);
writeFileSync(
    join(site, "public", "charts", "speed.svg"),
    svg({
        title: "Speed",
        subtitle: "Time per call. Shorter is better.",
        tasks: data.speed,
        footnote: `${data.runtime}, one machine. Scripts are in compare/ in the repository.`,
    })
);
writeFileSync(
    join(site, "public", "charts", "size.svg"),
    svg({
        title: "Code shipped to your users",
        subtitle: "Minified and gzipped. Shorter is better.",
        tasks: data.size,
        footnote:
            "The polyfill is needed only where Temporal is missing (Node 22/24, older Safari, Hermes).",
    })
);
console.log(`Wrote chart data and images (${data.runtime}).`);
