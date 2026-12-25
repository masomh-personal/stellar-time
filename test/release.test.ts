import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

describe("Basics", () => {
    // The GitHub release notes and the site's changelog page are copied from
    // this section, so a version bump without it would publish empty notes.
    test("CHANGELOG.md has a section for the package version", () => {
        const read = (file: string): string =>
            readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
        const { version } = JSON.parse(read("package.json")) as {
            version: string;
        };
        const expected = true;
        const result = read("CHANGELOG.md").includes(`\n## [${version}] - `);
        expect(result).toBe(expected);
    });
});
