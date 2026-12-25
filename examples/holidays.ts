import {
    addBusinessDays,
    createBusinessCalendar,
    holidaysInYear,
} from "stellar-time/business";
import {
    easterHoliday,
    easterSunday,
    US_FEDERAL_HOLIDAYS,
} from "stellar-time/holidays";

console.log(`Easter 2027: ${easterSunday(2027).toString()}`);
console.log(
    `Orthodox Easter 2027: ${easterSunday(2027, { tradition: "orthodox" }).toString()}`
);

const office = createBusinessCalendar({
    holidays: [...US_FEDERAL_HOLIDAYS, easterHoliday(-2, "Good Friday")],
});
for (const holiday of holidaysInYear(2027, office).slice(0, 4)) {
    console.log(`Closed: ${holiday.toString()}`);
}
const due = addBusinessDays(Temporal.PlainDate.from("2027-03-25"), 1, office);
console.log(`Next working day after 2027-03-25: ${due.toString()}`);
