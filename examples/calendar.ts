import {
    endOfQuarter,
    isLeapYear,
    isSameWeek,
    nextWeekday,
    localeWeekSettings,
    monthGrid,
    quarterOfYear,
    startOfQuarter,
    startOfWeek,
} from "stellar-time/calendar";

const target = Temporal.PlainDate.from("2026-06-15");

console.log(`Quarter: Q${quarterOfYear(target)}`);
console.log(
    `Quarter bounds: ${startOfQuarter(target).toString()} .. ${endOfQuarter(target).toString()}`
);
console.log(`Week start (Mon): ${startOfWeek(target).toString()}`);
console.log(
    `2024 leap year: ${isLeapYear(2024)}, 2026 leap year: ${isLeapYear(2026)}`
);

const grid = monthGrid(Temporal.PlainYearMonth.from("2026-06"), {
    weekStartsOn: 7,
    fixedWeeks: true,
});
console.log(
    `June 2026 picker grid: ${grid.length} weeks x ${grid[0]?.length} days`
);
console.log(
    `First cell: ${grid[0]?.[0]?.toString()}, last cell: ${grid[5]?.[6]?.toString()}`
);

// Locale week conventions from the runtime's CLDR data.
const us = localeWeekSettings("en-US");
console.log(
    `en-US week starts on ${us.firstDay}, weekend ${us.weekend.join(",")}`
);
console.log(
    `en-US week start: ${startOfWeek(target, { weekStartsOn: us.firstDay }).toString()}`
);
console.log(`Next Friday: ${nextWeekday(target, 5).toString()}`);
console.log(
    `Same week as Sunday: ${isSameWeek(target, target.add({ days: 6 }))}`
);
