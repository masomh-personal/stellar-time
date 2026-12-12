import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
    options: { json: { type: "boolean" }, polyfill: { type: "boolean" } },
    allowPositionals: true,
});
if (positionals.length > 1) throw new Error("Expected one optional filter.");
if (values.polyfill) await import("./force-polyfill.mjs");
assert(globalThis.Temporal, "Use native Temporal or pass --polyfill.");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(path.join(ROOT, "dist", "index.js"))) {
    console.error(
        'Missing built output in "dist/". Run `bun run build` before `bun run bench`.'
    );
    process.exit(1);
}

const [
    compare,
    calendar,
    timezone,
    formatMod,
    parse,
    relative,
    interop,
    interval,
    business,
    recurrence,
    cron,
] = await Promise.all([
    import("../dist/compare.js"),
    import("../dist/calendar.js"),
    import("../dist/timezone.js"),
    import("../dist/format.js"),
    import("../dist/parse.js"),
    import("../dist/relative.js"),
    import("../dist/interop.js"),
    import("../dist/interval.js"),
    import("../dist/business.js"),
    import("../dist/recurrence.js"),
    import("../dist/cron.js"),
]);

/**
 * Deterministic LCG so benchmark inputs are identical across runs.
 *
 * @param {number} seed
 */
function createLcg(seed) {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

// Let results escape the timed loop without retaining an entire sample.
const sink = new Array(16);

/**
 * Runs a single microbenchmark with warmup and batched samples.
 *
 * @param {string} name
 * @param {() => unknown} fn
 * @param {{ warmup?: number; samples?: number; minSampleMs?: number; check?: (result: any) => void }} [opts]
 */
function runBench(name, fn, opts = {}) {
    const warmup = opts.warmup ?? 200;
    const samples = opts.samples ?? 25;
    const minSampleMs = opts.minSampleMs ?? 8;

    function measure(count) {
        const start = performance.now();
        for (let i = 0; i < count; i++) sink[i % sink.length] = fn();
        const elapsed = performance.now() - start;
        const result = sink[(count - 1) % sink.length];
        assert(result != null, `${name}: missing result`);
        opts.check?.(result);
        return elapsed;
    }
    measure(warmup);

    // Calibrate batch size so each sample runs at least `minSampleMs`.
    let batch = 1;
    for (;;) {
        const dt = measure(batch);
        if (dt >= minSampleMs || batch >= 1_000_000) {
            break;
        }
        batch *= dt < 0.5 ? 10 : 2;
    }

    /** @type {number[]} */
    const perOpUs = [];
    for (let s = 0; s < samples; s++) {
        const elapsedMs = measure(batch);
        perOpUs.push((elapsedMs * 1000) / batch);
    }

    perOpUs.sort((a, b) => a - b);
    const meanUs = perOpUs.reduce((acc, v) => acc + v, 0) / perOpUs.length;
    const p50Us = perOpUs[Math.floor(perOpUs.length * 0.5)] ?? meanUs;
    const p95Us = perOpUs[Math.floor(perOpUs.length * 0.95)] ?? meanUs;
    const opsPerSec = 1_000_000 / meanUs;

    return { name, warmup, samples, batch, opsPerSec, meanUs, p50Us, p95Us };
}

/**
 * @param {number} us
 */
function formatLatency(us) {
    if (us < 1) {
        return `${(us * 1000).toFixed(0)} ns`;
    }
    if (us < 1000) {
        return `${us.toFixed(2)} µs`;
    }
    return `${(us / 1000).toFixed(2)} ms`;
}

/**
 * @param {number} ops
 */
function formatOps(ops) {
    if (ops >= 1_000_000) {
        return `${(ops / 1_000_000).toFixed(2)}M ops/s`;
    }
    if (ops >= 1_000) {
        return `${(ops / 1_000).toFixed(1)}k ops/s`;
    }
    return `${ops.toFixed(1)} ops/s`;
}

// --- Deterministic fixtures ---
const d1 = Temporal.PlainDate.from("2026-06-15");
const d2 = Temporal.PlainDate.from("2026-06-20");
const ym = Temporal.PlainYearMonth.from("2026-06");
const inst = Temporal.Instant.from("2026-06-15T16:00:00Z");
const instLater = Temporal.Instant.from("2026-06-15T19:00:00Z");
const zdtNy = Temporal.ZonedDateTime.from(
    "2026-06-15T12:00:00[America/New_York]"
);
const zdtUtc = Temporal.ZonedDateTime.from("2026-06-15T12:00:00[UTC]");
const dur = Temporal.Duration.from({ hours: 2, minutes: 30, seconds: 5 });
const jsDate = new Date("2026-06-15T16:00:00.123Z");

const instantRand = createLcg(2026);
const slotRand = createLcg(1337);
const baseNs = Temporal.Instant.from("2026-01-01T00:00:00Z").epochNanoseconds;
const unsortedInstants = Array.from({ length: 1000 }, () =>
    Temporal.Instant.fromEpochNanoseconds(
        baseNs + BigInt(Math.floor(instantRand() * 31_536_000)) * 1_000_000_000n
    )
);
const plainDates1k = Array.from({ length: 1000 }, (_, i) =>
    d1.add({ days: i })
);

const slotBase = Temporal.Instant.from("2026-01-01T00:00:00Z");
const slots1k = Array.from({ length: 1000 }, (_, i) =>
    interval.instantInterval(
        slotBase.add({ hours: i * 2 }),
        slotBase.add({ hours: i * 2 + 1 })
    )
);
for (let i = slots1k.length - 1; i > 0; i--) {
    const j = Math.floor(slotRand() * (i + 1));
    const tmp = slots1k[i];
    slots1k[i] = slots1k[j];
    slots1k[j] = tmp;
}
const slotsBounds = interval.instantInterval(
    slotBase,
    slotBase.add({ hours: 2000 })
);
const dayWindow = interval.zonedInterval(
    Temporal.ZonedDateTime.from("2026-03-08T00:00[America/New_York]"),
    Temporal.ZonedDateTime.from("2026-03-09T00:00[America/New_York]")
);

const defaultBiz = business.createBusinessCalendar();
const usBiz = business.createBusinessCalendar({
    holidays: [
        { kind: "fixed", month: 1, day: 1, observance: "nearestWeekday" },
        { kind: "nthWeekday", month: 5, weekday: 1, nth: -1 },
        { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" },
        { kind: "nthWeekday", month: 11, weekday: 4, nth: 4 },
        { kind: "fixed", month: 12, day: 25, observance: "nearestWeekday" },
    ],
    workingHours: {
        start: Temporal.PlainTime.from("09:00"),
        end: Temporal.PlainTime.from("17:00"),
        timeZone: "America/New_York",
    },
});
const slaStart = Temporal.ZonedDateTime.from(
    "2026-03-01T09:00[America/New_York]"
);
const slaEnd = Temporal.ZonedDateTime.from(
    "2026-03-31T17:00[America/New_York]"
);

const monthlyRule = recurrence.createRecurrenceRule({
    dtstart: Temporal.ZonedDateTime.from("2026-01-01T09:00[America/New_York]"),
    frequency: "monthly",
    nthWeekday: { weekday: 2, nth: 3 },
    count: 100,
});
const daily50y = recurrence.createRecurrenceRule({
    dtstart: Temporal.ZonedDateTime.from("1976-01-01T09:00[America/New_York]"),
    frequency: "daily",
});
const rruleAnchor = Temporal.ZonedDateTime.from(
    "2026-01-01T09:00[America/New_York]"
);
const rruleStr = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR;COUNT=10;WKST=SU";

// --- Naive baselines for head-to-head algorithmic comparisons ---
function naiveQuadraticGaps(slots, bounds) {
    const merged = interval.merge(slots);
    let remaining = [bounds];
    for (const iv of merged) {
        const next = [];
        for (const piece of remaining) {
            next.push(...interval.subtract(piece, iv));
        }
        remaining = next;
        if (remaining.length === 0) break;
    }
    return remaining;
}

function naiveScanNextOccurrence(rule, after) {
    const afterNs = after.epochNanoseconds;
    for (const occ of recurrence.occurrences(rule)) {
        if (occ.epochNanoseconds > afterNs) return occ;
    }
    return null;
}

function naiveAddBusinessDays(date, days) {
    let remaining = days;
    let cursor = date;
    while (remaining > 0) {
        cursor = cursor.add({ days: 1 });
        if (cursor.dayOfWeek !== 6 && cursor.dayOfWeek !== 7) {
            remaining -= 1;
        }
    }
    return cursor;
}

function naiveUncachedLocalizedFormat(zdt) {
    const dt = new Date(zdt.epochMilliseconds);
    const weekday = new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        timeZone: "UTC",
    }).format(new Date(Date.UTC(2024, 0, zdt.dayOfWeek, 12)));
    const month = new Intl.DateTimeFormat("en-US", {
        month: "long",
        timeZone: "UTC",
    }).format(new Date(Date.UTC(2000, zdt.month - 1, 15, 12)));
    const tzPart = new Intl.DateTimeFormat("en-US", {
        timeZone: zdt.timeZoneId,
        timeZoneName: "short",
    })
        .formatToParts(dt)
        .find((p) => p.type === "timeZoneName");
    return `${weekday}, ${month} ${zdt.day}, ${zdt.year} ${tzPart?.value ?? zdt.offset}`;
}

const dense = cron.parseCron("* * * * * *", { timeZone: "America/New_York" });
const january = Temporal.Instant.from("2026-01-01T14:00Z");

/** @type {Array<{ group: string; name: string; fn: () => unknown; warmup?: number; samples?: number; check?: (result: any) => void }>} */
const benchmarks = [
    ...["2026-03-07", "2026-03-08"].map((day, i) => {
        const noon = Temporal.ZonedDateTime.from(
            `${day}T12:00[America/New_York]`
        );
        const expected = noon.add({ seconds: 1 });
        return {
            group: "lookup",
            name: `cron nextCronRun (dense, ${i ? "transition" : "ordinary"})`,
            fn: () => cron.nextCronRun(dense, noon),
            check: (result) => assert(result.equals(expected)),
            warmup: 5,
        };
    }),
    ...[2025, 1900].map((year) => {
        const rule = recurrence.createRecurrenceRule({
            dtstart: Temporal.ZonedDateTime.from(
                `${year}-01-01T09:00[America/New_York]`
            ),
            frequency: "daily",
            byMonth: [1],
            byMonthDay: [1],
        });
        return {
            group: "lookup",
            name: `recurrence previousOccurrence (sparse, ${year})`,
            fn: () => recurrence.previousOccurrence(rule, zdtNy),
            check: (result) => assert(result.toInstant().equals(january)),
            warmup: 5,
        };
    }),
    // head-to-head algorithmic baselines
    {
        group: "baseline",
        name: "gaps (1k slots) — O(n log n) sweep",
        fn: () => interval.gaps(slots1k, slotsBounds),
        warmup: 15,
        samples: 15,
    },
    {
        group: "baseline",
        name: "gaps (1k slots) — naive O(n^2) subtract",
        fn: () => naiveQuadraticGaps(slots1k, slotsBounds),
        warmup: 1,
        samples: 3,
    },
    {
        group: "baseline",
        name: "nextOccurrence (50y) — O(1) fast-forward",
        fn: () => recurrence.nextOccurrence(daily50y, zdtNy),
        warmup: 100,
    },
    {
        group: "baseline",
        name: "nextOccurrence (50y) — naive scan",
        fn: () => naiveScanNextOccurrence(daily50y, zdtNy),
        warmup: 2,
        samples: 5,
    },
    {
        group: "baseline",
        name: "addBusinessDays (+10k d) — O(1) fast path",
        fn: () => business.addBusinessDays(d1, 10_000, defaultBiz),
        warmup: 100,
    },
    {
        group: "baseline",
        name: "addBusinessDays (+10k d) — naive day loop",
        fn: () => naiveAddBusinessDays(d1, 10_000),
        warmup: 5,
        samples: 15,
    },
    {
        group: "baseline",
        name: "format (localized) — 64-entry LRU cache",
        fn: () =>
            formatMod.format(zdtNy, "dddd, MMMM D, YYYY zzz", {
                locale: "en-US",
            }),
    },
    {
        group: "baseline",
        name: "format (localized) — uncached Intl",
        fn: () => naiveUncachedLocalizedFormat(zdtNy),
        warmup: 50,
    },
    // compare
    {
        group: "compare",
        name: "compareTemporal (PlainDate)",
        fn: () => compare.compareTemporal(d1, d2),
    },
    {
        group: "compare",
        name: "sortAsc (1,000 Instants)",
        fn: () => compare.sortAsc(unsortedInstants),
        warmup: 30,
    },
    {
        group: "compare",
        name: "min (1,000 PlainDates)",
        fn: () => compare.min(plainDates1k),
        warmup: 50,
    },
    // calendar
    {
        group: "calendar",
        name: "startOfWeek (ZonedDateTime)",
        fn: () => calendar.startOfWeek(zdtNy),
    },
    {
        group: "calendar",
        name: "monthGrid (fixedWeeks: true)",
        fn: () => calendar.monthGrid(ym, { weekStartsOn: 7, fixedWeeks: true }),
    },
    // timezone
    {
        group: "timezone",
        name: "isValidTimeZone (IANA)",
        fn: () => timezone.isValidTimeZone("America/New_York"),
    },
    {
        group: "timezone",
        name: "isDST (America/New_York)",
        fn: () => timezone.isDST(zdtNy),
    },
    {
        group: "timezone",
        name: "isDST (UTC fast-path)",
        fn: () => timezone.isDST(zdtUtc),
    },
    {
        group: "timezone",
        name: "formatTimeZoneName (cached)",
        fn: () => timezone.formatTimeZoneName(zdtNy, { locale: "en-US" }),
    },
    // format
    {
        group: "format",
        name: "format (YYYY-MM-DD HH:mm:ss)",
        fn: () => formatMod.format(zdtNy, "YYYY-MM-DD HH:mm:ss"),
    },
    {
        group: "format",
        name: "format (localized dddd MMMM D YYYY zzz)",
        fn: () =>
            formatMod.format(zdtNy, "dddd, MMMM D, YYYY zzz", {
                locale: "en-US",
            }),
    },
    // parse
    {
        group: "parse",
        name: "parsePlainDate (cached pattern)",
        fn: () => parse.parsePlainDate("2026-06-15", "YYYY-MM-DD"),
    },
    {
        group: "parse",
        name: "parsePlainDateTime (12h pattern)",
        fn: () =>
            parse.parsePlainDateTime(
                "2026-06-15 02:30:45 PM",
                "YYYY-MM-DD hh:mm:ss A"
            ),
    },
    {
        group: "parse",
        name: "parseZonedDateTime (RFC 9557)",
        fn: () =>
            parse.parseZonedDateTime(
                "2026-06-15T12:00:00-04:00[America/New_York]"
            ),
    },
    // relative
    {
        group: "relative",
        name: "formatRelative (auto-unit)",
        fn: () =>
            relative.formatRelative(instLater, { now: inst, locale: "en-US" }),
    },
    {
        group: "relative",
        name: "formatDuration (short)",
        fn: () =>
            relative.formatDuration(dur, { locale: "en-US", style: "short" }),
    },
    // interop
    {
        group: "interop",
        name: "fromUnixSeconds (decimal)",
        fn: () => interop.fromUnixSeconds(1700000000.123),
    },
    {
        group: "interop",
        name: "fromDate + toDate round-trip",
        fn: () => interop.toDate(interop.fromDate(jsDate)),
    },
    // interval
    {
        group: "interval",
        name: "merge (1,000 unsorted slots)",
        fn: () => interval.merge(slots1k),
        warmup: 30,
    },
    {
        group: "interval",
        name: "gaps (1,000 slots w/ bounds)",
        fn: () => interval.gaps(slots1k, slotsBounds),
        warmup: 30,
    },
    {
        group: "interval",
        name: "splitBy (23h DST day -> 1h chunks)",
        fn: () => interval.splitBy(dayWindow, { hours: 1 }),
    },
    // business
    {
        group: "business",
        name: "isBusinessDay (US calendar)",
        fn: () => business.isBusinessDay(d1, usBiz),
    },
    {
        group: "business",
        name: "addBusinessDays (+1,000d O(1) fast path)",
        fn: () => business.addBusinessDays(d1, 1000, defaultBiz),
    },
    {
        group: "business",
        name: "addBusinessDays (+30d US holidays)",
        fn: () => business.addBusinessDays(d1, 30, usBiz),
    },
    {
        group: "business",
        name: "businessHoursBetween (30d across DST)",
        fn: () => business.businessHoursBetween(slaStart, slaEnd, usBiz),
        warmup: 50,
    },
    // recurrence
    {
        group: "recurrence",
        name: "occurrences (100 monthly 3rd-Tue)",
        fn: () => [...recurrence.occurrences(monthlyRule)],
        warmup: 30,
    },
    {
        group: "recurrence",
        name: "nextOccurrence (50y O(1) fast-forward)",
        fn: () => recurrence.nextOccurrence(daily50y, zdtNy),
    },
    {
        group: "recurrence",
        name: "parseRRule + toRRule round-trip",
        fn: () =>
            recurrence.toRRule(recurrence.parseRRule(rruleStr, rruleAnchor)),
    },
];

const filter = positionals[0]?.toLowerCase();
const selected = filter
    ? benchmarks.filter(
          (b) =>
              b.group.toLowerCase().includes(filter) ||
              b.name.toLowerCase().includes(filter)
      )
    : benchmarks;

if (selected.length === 0) {
    console.error(`No benchmarks matched filter "${filter}".`);
    process.exit(1);
}

const runtimeName =
    "Bun" in globalThis
        ? `Bun ${process.versions.bun}`
        : `Node ${process.version}`;
const cpu = os.cpus()[0]?.model ?? "unknown CPU";

const environment = {
    runtime: runtimeName,
    temporal: values.polyfill ? "temporal-polyfill" : "native",
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    cpu,
    icu: process.versions.icu,
    tzdata: process.versions.tz,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
};
const results = selected.map((entry) =>
    runBench(`${entry.group}: ${entry.name}`, entry.fn, entry)
);
if (values.json) {
    console.log(JSON.stringify({ environment, results }, null, 2));
} else {
    console.log(
        `stellar-time benchmarks — ${Object.values(environment).filter(Boolean).join(" | ")}`
    );
    if (filter) {
        console.log(`Filter: "${filter}" (${selected.length} benchmarks)`);
    }
    console.log("");

    const nameCol = Math.max(...results.map((result) => result.name.length));
    console.log(
        `${"Benchmark".padEnd(nameCol)} ${"Throughput".padStart(14)} ${"Mean".padStart(11)} ${"p50".padStart(11)} ${"p95".padStart(11)}`
    );
    console.log("-".repeat(nameCol + 51));

    let lastGroup = "";
    for (const [i, entry] of selected.entries()) {
        if (entry.group !== lastGroup) {
            if (lastGroup !== "") {
                console.log("");
            }
            lastGroup = entry.group;
        }
        const res = results[i];
        console.log(
            `${res.name.slice(0, nameCol).padEnd(nameCol)} ${formatOps(res.opsPerSec).padStart(14)} ${formatLatency(res.meanUs).padStart(11)} ${formatLatency(res.p50Us).padStart(11)} ${formatLatency(res.p95Us).padStart(11)}`
        );
    }
}
