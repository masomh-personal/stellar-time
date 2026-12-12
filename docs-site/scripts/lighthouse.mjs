// Runs Lighthouse (mobile defaults) against representative pages of a served
// site and requires 100 for accessibility, best practices and SEO. Performance
// is reported but not asserted: shared CI runners are too noisy for it.
// Usage: node scripts/lighthouse.mjs [baseUrl]  (CHROME_PATH selects Chrome)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const base = (process.argv[2] ?? "http://127.0.0.1:4321").replace(/\/$/, "");
const pages = [
    "/",
    "/guides/getting-started/",
    "/guides/migrating-to-v2/",
    "/examples/business/",
    "/api/functions/splitby/",
];
const required = ["accessibility", "best-practices", "seo"];
const work = mkdtempSync(path.join(tmpdir(), "stellar-lighthouse-"));
const failures = [];

try {
    for (const page of pages) {
        const report = path.join(work, "report.json");
        execFileSync(
            "npx",
            [
                "--yes",
                "lighthouse@13",
                base + page,
                "--quiet",
                "--chrome-flags=--headless=new --no-sandbox",
                "--output=json",
                `--output-path=${report}`,
            ],
            { stdio: ["ignore", "ignore", "inherit"] }
        );
        const { categories, audits } = JSON.parse(readFileSync(report, "utf8"));
        const scores = Object.fromEntries(
            Object.entries(categories).map(([k, c]) => [
                k,
                Math.round(c.score * 100),
            ])
        );
        console.log(
            `${page.padEnd(28)} perf ${scores.performance} a11y ${scores.accessibility} bp ${scores["best-practices"]} seo ${scores.seo} LCP ${audits["largest-contentful-paint"].displayValue}`
        );
        for (const kind of required) {
            if (scores[kind] === 100) continue;
            const failed = categories[kind].auditRefs
                .filter(
                    (ref) =>
                        ref.weight > 0 &&
                        audits[ref.id].score !== null &&
                        audits[ref.id].score < 1
                )
                .map((ref) => ref.id);
            failures.push(
                `${page}: ${kind} ${scores[kind]} (${failed.join(", ")})`
            );
        }
    }
} finally {
    rmSync(work, { recursive: true, force: true });
}

if (failures.length) {
    console.error(failures.join("\n"));
    throw new Error(`${failures.length} Lighthouse requirement(s) failed.`);
}
console.log(
    `Accessibility, best practices and SEO are 100 on ${pages.length} pages.`
);
