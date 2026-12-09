import {
    cronRunsBetween,
    matchesCron,
    nextCronRun,
    parseCron,
    previousCronRun,
} from "stellar-time/cron";

// Weekday 09:30 AM job in America/New_York (DST-safe across EST/EDT).
const schedule = parseCron("30 9 * * MON-FRI", {
    timeZone: "America/New_York",
});

const fridayAfter = Temporal.ZonedDateTime.from(
    "2026-03-06T10:00:00[America/New_York]"
);
const nextRun = nextCronRun(schedule, fridayAfter);
const prevRun = previousCronRun(schedule, fridayAfter);

console.log(`Previous run: ${prevRun?.toString()}`);
console.log(`Next run (after spring-forward): ${nextRun?.toString()}`);
console.log(`Matches nextRun: ${matchesCron(schedule, nextRun!)}`);

// Stream 3 weekday runs across the DST transition weekend:
const runs = Array.from(
    cronRunsBetween(
        schedule,
        Temporal.ZonedDateTime.from("2026-03-06T00:00:00[America/New_York]"),
        Temporal.ZonedDateTime.from("2026-03-10T23:59:59[America/New_York]")
    )
);
console.log("Runs across DST weekend:");
for (const run of runs) {
    console.log(`  ${run.toString()}`);
}
