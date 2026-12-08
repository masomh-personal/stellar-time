import {
    parseInstant,
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
    parseZonedDateTime,
} from "stellar-time/parse";

const date = parsePlainDate("15/06/2026", "DD/MM/YYYY");
const time = parsePlainTime("02:45 PM", "hh:mm A");
const dt = parsePlainDateTime("2026-06-15 14:45:00", "YYYY-MM-DD HH:mm:ss");
const zdt = parseZonedDateTime("2026-06-15T14:45:00-04:00[America/New_York]");
const instant = parseInstant("2026-06-15T18:45:00Z");

console.log(`PlainDate: ${date.toString()}`);
console.log(`PlainTime: ${time.toString()}`);
console.log(`PlainDateTime: ${dt.toString()}`);
console.log(`ZonedDateTime: ${zdt.timeZoneId} (${zdt.offset})`);
console.log(`Instant: ${instant.toString()}`);

try {
    parsePlainDate("2026-02-30", "YYYY-MM-DD");
} catch (error) {
    console.log(`Invalid date rejected: ${(error as Error).name}`);
}
