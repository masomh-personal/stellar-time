import { describe, expect, test } from "bun:test";
import {
    cronRunsBetween,
    nextCronRun,
    parseCron,
    previousCronRun,
    type CronDisambiguation,
} from "../src/cron.js";

interface Job {
    readonly expression: string;
    /** Whether the seconds, minute or hour field starts with `*`. */
    readonly interval: boolean;
    readonly matches: (wall: Temporal.PlainDateTime) => boolean;
}

const JOBS: readonly Job[] = [
    {
        expression: "*/15 * * * *",
        interval: true,
        matches: (w) => w.second === 0 && w.minute % 15 === 0,
    },
    {
        expression: "@hourly",
        interval: true,
        matches: (w) => w.second === 0 && w.minute === 0,
    },
    {
        expression: "* 1 * * *",
        interval: true,
        matches: (w) => w.second === 0 && w.hour === 1,
    },
    {
        expression: "20-40/5 * * * *",
        interval: true,
        matches: (w) =>
            w.second === 0 &&
            w.minute >= 20 &&
            w.minute <= 40 &&
            w.minute % 5 === 0,
    },
    {
        expression: "*/20 30 1 * * *",
        interval: true,
        matches: (w) => w.hour === 1 && w.minute === 30 && w.second % 20 === 0,
    },
    {
        expression: "30 1 * * *",
        interval: false,
        matches: (w) => w.hour === 1 && w.minute === 30 && w.second === 0,
    },
    {
        expression: "15 45 1 * * *",
        interval: false,
        matches: (w) => w.hour === 1 && w.minute === 45 && w.second === 15,
    },
];

// Walks every wall-clock second and asks `Temporal` for its instants. A label
// with two is a repeated hour, one that does not read back is skipped.
function model(
    job: Job,
    timeZone: string,
    disambiguation: CronDisambiguation,
    start: Temporal.ZonedDateTime,
    end: Temporal.ZonedDateTime
): string[] {
    const runs = new Set<bigint>();
    const last = end.toPlainDateTime().add({ hours: 2 });
    for (
        let wall = start.toPlainDateTime().subtract({ hours: 2 });
        Temporal.PlainDateTime.compare(wall, last) <= 0;
        wall = wall.add({ seconds: 1 })
    ) {
        if (!job.matches(wall)) continue;
        const earlier = wall.toZonedDateTime(timeZone, {
            disambiguation: "earlier",
        });
        const later = wall.toZonedDateTime(timeZone, {
            disambiguation: "later",
        });
        const skipped = !earlier.toPlainDateTime().equals(wall);
        const chosen =
            disambiguation === "later" ||
            (skipped && disambiguation === "compatible")
                ? later
                : earlier;
        const instants = job.interval && !skipped ? [earlier, later] : [chosen];
        for (const { epochNanoseconds: ns } of instants) {
            if (ns >= start.epochNanoseconds && ns <= end.epochNanoseconds) {
                runs.add(ns);
            }
        }
    }
    return [...runs]
        .sort((a, b) => Number(a - b))
        .map((ns) => String(new Temporal.ZonedDateTime(ns, timeZone)));
}

// Bounds that no job lines up with.
const WINDOWS = [
    ["America/New_York", "2026-10-31T23:07:11", "2026-11-01T03:52:49"],
    ["America/New_York", "2026-11-01T01:30:07", "2026-11-01T02:13:03"],
    ["America/New_York", "2026-03-08T00:07:11", "2026-03-08T04:52:49"],
    ["Australia/Lord_Howe", "2026-04-04T23:07:11", "2026-04-05T03:52:49"],
    ["Australia/Lord_Howe", "2026-10-03T23:07:11", "2026-10-04T03:52:49"],
] as const;

describe("Basics", () => {
    const start = Temporal.ZonedDateTime.from(
        "2026-11-01T00:00[America/New_York]"
    );
    const end = start.add({ hours: 4 });
    const runs = (expression: string): string[] =>
        Array.from(
            cronRunsBetween(
                parseCron(expression, {
                    timeZone: "America/New_York",
                    repeatedTimes: "intervals",
                }),
                start,
                end
            ),
            (run) => `${run.toPlainTime().toString().slice(0, 5)}${run.offset}`
        );

    test("interval jobs run in both passes, fixed jobs once", () => {
        const expected = [["01:30-04:00", "01:30-05:00"], ["01:30-04:00"]];
        const result = [
            runs("30 * * * *").filter((run) => run.startsWith("01")),
            runs("30 1 * * *"),
        ];
        expect(result).toEqual(expected);
    });

    test("the option is exposed only when set", () => {
        const expected = ["intervals", undefined];
        const result = [
            parseCron("* * * * *", { repeatedTimes: "intervals" })
                .repeatedTimes,
            parseCron("* * * * *", { repeatedTimes: "once" }).repeatedTimes,
        ];
        expect(result).toEqual(expected as never);
    });
});

describe("Edge Cases", () => {
    test("rejects unknown values and reject disambiguation", () => {
        const expected = RangeError;
        for (const result of [
            () => parseCron("* * * * *", { repeatedTimes: "twice" as "once" }),
            () =>
                parseCron("* * * * *", {
                    repeatedTimes: "intervals",
                    disambiguation: "reject",
                }),
        ]) {
            expect(result).toThrow(expected);
        }
    });
});

describe("Stress Tests", () => {
    for (const disambiguation of ["compatible", "earlier", "later"] as const) {
        test(`next, previous and between agree with a model (${disambiguation})`, () => {
            for (const [timeZone, from, to] of WINDOWS) {
                const start = Temporal.ZonedDateTime.from(
                    `${from}[${timeZone}]`
                );
                const end = Temporal.ZonedDateTime.from(`${to}[${timeZone}]`);
                for (const job of JOBS) {
                    const expected = model(
                        job,
                        timeZone,
                        disambiguation,
                        start,
                        end
                    );
                    const cron = parseCron(job.expression, {
                        timeZone,
                        disambiguation,
                        repeatedTimes: "intervals",
                    });
                    const result = Array.from(
                        cronRunsBetween(cron, start, end),
                        String
                    );
                    expect(result).toEqual(expected);

                    const forward: string[] = [];
                    let next = nextCronRun(cron, start, { inclusive: true });
                    while (
                        next &&
                        Temporal.ZonedDateTime.compare(next, end) <= 0
                    ) {
                        forward.push(String(next));
                        next = nextCronRun(cron, next);
                    }
                    expect(forward).toEqual(expected);

                    const backward: string[] = [];
                    let last = previousCronRun(cron, end, { inclusive: true });
                    while (
                        last &&
                        Temporal.ZonedDateTime.compare(last, start) >= 0
                    ) {
                        backward.unshift(String(last));
                        last = previousCronRun(cron, last);
                    }
                    expect(backward).toEqual(expected);
                }
            }
        }, 60_000);
    }
});
