import {
    compareTimeZones,
    formatTimeZoneName,
    getTimeZoneOffset,
    inTimeZone,
    isDST,
    isValidTimeZone,
    listTimeZones,
    nextDSTTransition,
} from "stellar-time/timezone";

const meetingUtc = Temporal.Instant.from("2026-06-15T16:00:00Z");
const ny = inTimeZone(meetingUtc, "America/New_York");
const tokyo = inTimeZone(meetingUtc, "Asia/Tokyo");

console.log(`Valid Europe/London: ${isValidTimeZone("Europe/London")}`);
console.log(`Valid Mars/Olympus: ${isValidTimeZone("Mars/Olympus")}`);
console.log(
    `New York: ${ny.toPlainDateTime().toString()} ${formatTimeZoneName(ny, { locale: "en-US", style: "short" })} (${getTimeZoneOffset("America/New_York", meetingUtc)})`
);
console.log(
    `Tokyo: ${tokyo.toPlainDateTime().toString()} (${getTimeZoneOffset("Asia/Tokyo", meetingUtc)})`
);
console.log(`NY in DST: ${isDST(ny)}, Tokyo in DST: ${isDST(tokyo)}`);
console.log(
    `Tokyo ahead of NY by: ${compareTimeZones("Asia/Tokyo", "America/New_York", meetingUtc) / 3600} hours`
);
console.log(`Next NY DST transition: ${nextDSTTransition(ny)?.toString()}`);
console.log(
    `Picker includes Asia/Kolkata: ${listTimeZones().includes("Asia/Kolkata")}`
);
