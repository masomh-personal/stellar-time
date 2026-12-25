import { parseCron } from "stellar-time/cron";
import { describeCron } from "stellar-time/cron-description";

for (const expression of [
    "0 9 * * MON-FRI",
    "*/15 * * * *",
    "0 18 L * *",
    "0 9 * * 5L",
    "0 9 * * MON#1",
    "30 9-17 * * 1-5",
]) {
    console.log(`${expression} → ${describeCron(parseCron(expression))}`);
}
