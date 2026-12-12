import { expect, test } from "bun:test";
import {
    createRecurrenceRule,
    nextOccurrence,
    occurrencesBetween,
    parseRRule,
    previousOccurrence,
    toRRule,
    type RecurrenceRuleOptions,
} from "../src/recurrence.js";

// Independent RFC 5545 §3.3.10 subset: scan every UTC day, never expand
// periods. Ordinals are ranks in the complete year/month, even before DTSTART.
function reference(options: RecurrenceRuleOptions, end: number): number[] {
    const {
        dtstart,
        frequency,
        interval = 1,
        byMonth,
        byMonthDay,
        byWeekday,
        nthWeekday,
        weekStartsOn = 1,
    } = options;
    const start = dtstart.epochMilliseconds;
    const dayMs = 86_400_000;
    const excluded = new Set(
        options.exdates?.map((date) => date.toString().slice(0, 10))
    );
    const result: number[] = [];
    let count = 0;
    for (
        let ms = start;
        ms <= Math.min(end, options.until?.epochMilliseconds ?? end);
        ms += dayMs
    ) {
        const date = new Date(ms);
        const year = date.getUTCFullYear();
        const month = date.getUTCMonth() + 1;
        const day = date.getUTCDate();
        const weekday = date.getUTCDay() || 7;
        const days = (ms - start) / dayMs;
        const years = year - dtstart.year;
        const period = {
            daily: days,
            weekly: Math.floor(
                (days + ((dtstart.dayOfWeek - weekStartsOn + 7) % 7)) / 7
            ),
            monthly: years * 12 + month - dtstart.month,
            yearly: years,
        }[frequency];
        if (period % interval || (byMonth && !byMonth.includes(month)))
            continue;
        if (byWeekday && !byWeekday.some((w) => w === weekday)) continue;
        if (
            frequency === "weekly" &&
            !byWeekday &&
            weekday !== dtstart.dayOfWeek
        )
            continue;
        const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
        if (
            byMonthDay &&
            !byMonthDay.some((n) => n === day || n === day - length - 1)
        )
            continue;
        if (nthWeekday) {
            if (weekday !== nthWeekday.weekday) continue;
            const wholeYear = frequency === "yearly" && !byMonth;
            const from = Date.UTC(year, wholeYear ? 0 : month - 1, 1);
            const to = Date.UTC(year, wholeYear ? 12 : month, 1);
            const rank =
                nthWeekday.nth > 0
                    ? Math.floor((ms - from) / (7 * dayMs)) + 1
                    : -Math.ceil((to - ms) / (7 * dayMs));
            if (rank !== nthWeekday.nth) continue;
        } else if (
            !byWeekday &&
            !byMonthDay &&
            (frequency === "yearly" || frequency === "monthly")
        ) {
            if (
                day !== dtstart.day ||
                (frequency === "yearly" && !byMonth && month !== dtstart.month)
            )
                continue;
        }
        if (!excluded.has(date.toISOString().slice(0, 10))) result.push(ms);
        if (++count === options.count) break;
    }
    return result;
}

const selectors: Partial<RecurrenceRuleOptions>[] = [
    {},
    { byMonth: [2, 7] },
    { byMonthDay: [31] },
    { byMonthDay: [-1, 1] },
    { byWeekday: [1, 3] },
    { byWeekday: [5], byMonthDay: [13] },
    { byMonth: [2], byMonthDay: [29] },
    { byMonth: [2, 4], byWeekday: [2, 4] },
    { byMonth: [1, 2], byMonthDay: [-1, 28], byWeekday: [3, 4] },
    { nthWeekday: { nth: 5, weekday: 1 } },
    { nthWeekday: { nth: -1, weekday: 5 } },
    { byMonth: [2, 10], nthWeekday: { nth: 3, weekday: 2 } },
];

for (const seed of [17, 4271]) {
    test(`UTC day-scan recurrence model, seed ${seed}`, () => {
        let state = seed;
        const random = (n: number): number => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return state % n;
        };
        for (const frequency of [
            "yearly",
            "monthly",
            "weekly",
            "daily",
        ] as const) {
            for (let i = 0; i < (frequency === "yearly" ? 264 : 36); i++) {
                const selector = selectors[i % selectors.length]!;
                if (
                    selector.nthWeekday &&
                    (frequency === "weekly" || frequency === "daily")
                )
                    continue;
                const dtstart = Temporal.ZonedDateTime.from({
                    year: 1996 + random(30),
                    month: 1 + random(12),
                    day: i % 3 === 0 ? 31 : 1 + random(28),
                    hour: 9,
                    timeZone: "UTC",
                });
                const end = dtstart.add({
                    years: frequency === "yearly" ? 4 : 1,
                });
                const options: RecurrenceRuleOptions = {
                    dtstart,
                    frequency,
                    ...selector,
                    interval: 1 + random(3),
                    weekStartsOn: random(2) ? 7 : 1,
                    ...(random(3)
                        ? { count: 1 + random(19) }
                        : { until: end.subtract({ days: random(90) }) }),
                    exdates: [dtstart.toPlainDate()],
                };
                const expected = reference(options, end.epochMilliseconds);
                const rule = createRecurrenceRule(options);
                const text = toRRule(rule);
                const parsed = parseRRule(text, dtstart, {
                    exdates: rule.exdates,
                });
                const label = `${seed}:${i} ${dtstart.toString()} ${text}`;
                expect(
                    [...occurrencesBetween(parsed, dtstart, end)].map(
                        (d) => d.epochMilliseconds
                    ),
                    label
                ).toEqual(expected);
                expect(
                    previousOccurrence(rule, end, { inclusive: true })
                        ?.epochMilliseconds,
                    label
                ).toBe(expected.at(-1));
                if (expected.length)
                    expect(
                        nextOccurrence(rule, dtstart)?.epochMilliseconds,
                        label
                    ).toBe(expected[0]);
            }
        }
    });
}
