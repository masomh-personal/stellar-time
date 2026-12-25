// Builds the site's changelog page from the repository's CHANGELOG.md, so
// release notes are written in one place only.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

const REPO = "https://github.com/masomh-personal/stellar-time";

const source = readFileSync(
    new URL("../../CHANGELOG.md", import.meta.url),
    "utf8"
);
const start = source.indexOf("\n## [");
assert.notEqual(start, -1, "CHANGELOG.md has no release sections.");

// Repository-relative links do not exist on the site.
const releases = source
    .slice(start)
    .replace(/\]\((?!https?:|#|\/)(?:\.\/)?/g, `](${REPO}/blob/main/`);

writeFileSync(
    new URL("../src/content/docs/changelog.md", import.meta.url),
    `---
title: Changelog
description: What changed in each stellar-time release.
editUrl: ${REPO}/edit/main/CHANGELOG.md
---

Versions follow [Semantic Versioning](https://semver.org/). Each release is also on
[GitHub](${REPO}/releases) and [npm](https://www.npmjs.com/package/stellar-time).
${releases}`
);
