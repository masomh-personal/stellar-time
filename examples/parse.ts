import {
    parseInstant,
    parseIsoDate,
    parseIsoWeekDate,
    parsePlainDate,
    parsePlainDateTime,
    parsePlainTime,
    parseRfc3339Instant,
    parseRfc9557ZonedDateTime,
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

// Strict interchange profiles for APIs and logs: exact syntax, no extensions.
console.log(`ISO date: ${parseIsoDate("2026-06-15").toString()}`);
console.log(`ISO week date: ${parseIsoWeekDate("2026-W53-5").toString()}`);
console.log(
    `RFC 3339: ${parseRfc3339Instant("2026-06-15T14:45:00.123456789-04:00").toString()}`
);
const fold = parseRfc9557ZonedDateTime(
    "2026-11-01T01:30:00-05:00[America/New_York]"
);
console.log(`RFC 9557 (second 01:30): ${fold.toInstant().toString()}`);
console.log(
    `Microseconds: ${parsePlainTime("14:45:00.123456", "HH:mm:ss.SSSSSS").microsecond}`
);

try {
    parsePlainDate("2026111", "YYYYMD");
} catch (error) {
    console.log(`Ambiguous pattern rejected: ${(error as Error).name}`);
}

const named = parsePlainDate("15 juin 2026", "D MMMM YYYY", {
    locale: "fr-FR",
});
console.log(`Month name: ${named.toString()}`);
