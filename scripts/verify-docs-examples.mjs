import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "docs-site/src/content/docs");
const MD_FENCE_RE =
    /^[ \t]*```(ts|typescript|js|javascript|mts|mjs)\b([^\n]*)\n([\s\S]*?)^[ \t]*```[ \t]*$/gm;
const DOC_COMMENT_RE = /\/\*\*[\s\S]*?\*\//g;
const EXAMPLE_TAG_RE = /@example\b([\s\S]*?)(?=\n\s*\*\s*@|\s*\*\/)/g;
const OUTPUT_BLOCK_RE = /```text\s+title="Output"\n([\s\S]*?)```/g;
const MODES = [
    { name: "native", args: [] },
    {
        name: "forced polyfill",
        args: ["--import", "./scripts/force-polyfill.mjs"],
    },
];

/**
 * @typedef {{ id: string; source: string; code: string; output?: string }} ExtractedExample
 */

/**
 * Extract every JS/TS fence, including setup and Temporal-only snippets.
 *
 * @param {string} filePath
 * @returns {ExtractedExample[]}
 */
function extractExamples(filePath) {
    const content = readFileSync(filePath, "utf8").replaceAll("\r\n", "\n");
    const relPath = path.relative(ROOT, filePath);
    const tsdoc = filePath.endsWith(".ts");
    const blocks = tsdoc
        ? [...content.matchAll(DOC_COMMENT_RE)].flatMap(([comment]) =>
              [...comment.matchAll(EXAMPLE_TAG_RE)].map(([, block]) =>
                  block.replace(/^[ \t]*\* ?/gm, "")
              )
          )
        : [content];
    /** @type {ExtractedExample[]} */
    const examples = [];
    for (const block of blocks) {
        const fences = [...block.matchAll(MD_FENCE_RE)];
        if (tsdoc && !fences.length)
            throw new Error(
                `${relPath}: @example needs a fenced JS/TS snippet.`
            );
        for (const [i, match] of fences.entries()) {
            const index = examples.length + 1;
            const source = `${relPath}#example-${index}`;
            if (
                /\b(?:no-verify|skip-verify)\b/.test(match[2]) ||
                !match[3].trim()
            ) {
                throw new Error(
                    `${source}: provide a runnable snippet or an explicit fixture.`
                );
            }
            const following = block.slice(
                match.index + match[0].length,
                fences[i + 1]?.index
            );
            const outputs = [...following.matchAll(OUTPUT_BLOCK_RE)];
            if (outputs.length > 1)
                throw new Error(`${source}: ambiguous output blocks.`);
            examples.push({
                id: `${relPath.replaceAll(/[^\w.-]/g, "_")}-${index}`,
                source,
                code: match[3].trimEnd(),
                output: outputs[0]?.[1].trimEnd(),
            });
        }
    }

    return examples;
}

function assertionFor(value, literal) {
    if (literal.startsWith("[")) {
        return {
            actual: `Array.from(${value}, String)`,
            expected: literal.slice(1, -1).split(", ").filter(Boolean),
        };
    }
    if (/^\d{4}-|^\d\d:/.test(literal)) {
        return { actual: `String(${value})`, expected: literal };
    }
    return { actual: value, expected: JSON.parse(literal) };
}

// Assert literal result comments on complete, top-level calls. Leave prose alone.
function withAssertions(code) {
    const result =
        /^(?:const (\w+) = )?([a-zA-Z][\w.]*\([^;]*?\)[.\w]*);[ \t]*\n?[ \t]*\/\/ ("[^"\n]*"|true|false|null|-?\d+|\d{4}-\d\d-\d\d\S*|\d\d:\d\d:\d\d|\[(?:\d{4}-\d\d-\d\d(?:, )?)*\])(?: \([^\n]*\))?$/gm;
    return code.replace(result, (statement, binding, call, literal) => {
        const value = binding ?? call;
        const prefix = binding ? `${statement}\n` : "";
        const { actual, expected } = assertionFor(value, literal);
        return `${prefix}__assert.deepEqual(${actual}, ${JSON.stringify(expected)});`;
    });
}

function withContext({ source, code }) {
    if (!source.includes("/guides/compatibility-and-setup.mdx#")) return code;
    // The browser entry uses bundler resolution. Supply its app module for Node ESM.
    return code
        .replace('import("./app")', 'import("./app.mts")')
        .replace(/^bootstrap\(\);$/m, "await bootstrap();")
        .replace(
            "Temporal.Now.instant()",
            'Temporal.Instant.from("2026-06-15T16:00:00Z")'
        );
}

/**
 * Verifies that `README.md`'s module table covers every subpath export in `package.json`
 * and that every listed export symbol exists on the built `dist/<subpath>.js` module.
 *
 * @param {string[]} expectedSlugs
 */
async function verifyReadmeModuleTable(expectedSlugs) {
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    const rowRe = /^\|\s*`stellar-time\/([^`]+)`\s*\|\s*([^|]+?)\s*\|$/gm;
    /** @type {Map<string, string[]>} */
    const documented = new Map();

    for (const match of readme.matchAll(rowRe)) {
        const slug = match[1];
        const exportsCell = match[2] ?? "";
        if (!slug) continue;
        const symbols = [...exportsCell.matchAll(/`([^`]+)`/g)].map(
            (m) => m[1] ?? ""
        );
        documented.set(slug, symbols);
    }

    const missingSubpaths = expectedSlugs.filter(
        (slug) => !documented.has(slug)
    );
    if (missingSubpaths.length > 0) {
        throw new Error(
            `README.md module table is missing subpath(s): ${missingSubpaths.join(", ")}.`
        );
    }

    for (const [slug, symbols] of documented.entries()) {
        const distPath = path.join(ROOT, "dist", `${slug}.js`);
        if (!existsSync(distPath)) {
            throw new Error(
                `README.md documents "stellar-time/${slug}", but ${path.relative(ROOT, distPath)} does not exist.`
            );
        }
        const mod = await import(pathToFileURL(distPath).href);
        const runtimeExports = new Set(Object.keys(mod));
        const missingSymbols = symbols.filter(
            (sym) => !runtimeExports.has(sym)
        );
        if (missingSymbols.length > 0) {
            throw new Error(
                `README.md lists unknown export(s) for "stellar-time/${slug}": ${missingSymbols.join(", ")}.`
            );
        }
        const unlisted = [...runtimeExports].filter(
            (sym) => !symbols.includes(sym)
        );
        if (unlisted.length > 0) {
            throw new Error(
                `README.md module table omits "stellar-time/${slug}" export(s): ${unlisted.join(", ")}.`
            );
        }
    }
}

const REPO_BLOB = "https://github.com/masomh-personal/stellar-time/blob/main/";
const SITE_URL = "https://stellar-time.hamadeh.dev/";
const SITE_CONTENT = path.join(ROOT, "docs-site/src/content/docs");
const MD_LINK_RE = /\]\(([^()\s]+)\)|\s(?:href|src)="([^"]+)"/g;

/** GitHub-style heading anchors, including `-1` suffixes for duplicates. */
function markdownAnchors(file) {
    const anchors = new Set();
    const content = readFileSync(file, "utf8").replace(
        /^```[\s\S]*?^```/gm,
        ""
    );
    for (const [, heading] of content.matchAll(
        /^#{1,6}[ \t]+(.+?)[ \t]*#*$/gm
    )) {
        const base = heading
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .replaceAll(" ", "-");
        let slug = base;
        for (let n = 1; anchors.has(slug); n++) slug = `${base}-${n}`;
        anchors.add(slug);
    }
    return anchors;
}

/** Maps a published site path to its source page or public asset, if any. */
function siteSourceExists(sitePath) {
    const clean = sitePath.replace(/\/+$/, "");
    // API pages are generated by TypeDoc; the built-site link check covers them.
    if (clean === "api" || clean.startsWith("api/")) return true;
    // Generated from CHANGELOG.md when the site builds.
    if (clean === "changelog")
        return existsSync(path.join(ROOT, "CHANGELOG.md"));
    const candidates = clean
        ? [`${clean}.mdx`, `${clean}.md`, `${clean}/index.mdx`].map((p) =>
              path.join(SITE_CONTENT, p)
          )
        : [path.join(SITE_CONTENT, "index.mdx")];
    candidates.push(path.join(ROOT, "docs-site/public", clean));
    return candidates.some((p) => existsSync(p));
}

/**
 * Verifies repository and documentation-site links in Markdown files: local
 * files and heading anchors, `blob/main` links to this repository, and site
 * pages. Other external URLs are not fetched.
 *
 * @param {string[]} files
 * @returns {number} Number of links checked.
 */
function verifyMarkdownLinks(files) {
    const failures = [];
    let checked = 0;
    for (const file of files) {
        const content = readFileSync(file, "utf8").replace(
            /^```[\s\S]*?^```/gm,
            ""
        );
        for (const match of content.matchAll(MD_LINK_RE)) {
            const link = match[1] ?? match[2] ?? "";
            const where = `${path.relative(ROOT, file)} → ${link}`;
            const [target, anchor] = link.split("#", 2);
            if (link.startsWith(SITE_URL)) {
                checked++;
                if (!siteSourceExists(target.slice(SITE_URL.length)))
                    failures.push(`${where}: no such site page`);
                continue;
            }
            let local;
            if (link.startsWith(REPO_BLOB))
                local = path.join(ROOT, target.slice(REPO_BLOB.length));
            else if (/^[a-z][a-z\d+.-]*:/i.test(link)) continue;
            else
                local = target
                    ? path.resolve(path.dirname(file), target)
                    : file;
            checked++;
            if (!existsSync(local)) {
                failures.push(`${where}: no such file`);
            } else if (
                anchor &&
                local.endsWith(".md") &&
                !markdownAnchors(local).has(anchor)
            ) {
                failures.push(`${where}: missing heading anchor`);
            }
        }
    }
    if (failures.length > 0) {
        throw new Error(`Broken documentation links:\n${failures.join("\n")}`);
    }
    return checked;
}

/**
 * Optional verification for standalone `examples/*.ts` + `docs-site` pages once scaffolded.
 *
 * @param {string[]} expectedSlugs
 * @returns {number}
 */
function verifyStandaloneDocsSiteExamples(expectedSlugs) {
    const examplesTsDir = path.join(ROOT, "examples");
    const examplesMdxDir = path.join(
        ROOT,
        "docs-site",
        "src",
        "content",
        "docs",
        "examples"
    );

    if (!existsSync(examplesTsDir) || !existsSync(examplesMdxDir)) {
        return 0;
    }

    const tsSlugs = readdirSync(examplesTsDir)
        .filter((name) => name.endsWith(".ts"))
        .map((name) => name.replace(/\.ts$/, ""))
        .sort();
    const mdxSlugs = readdirSync(examplesMdxDir)
        .filter((name) => name.endsWith(".mdx"))
        .map((name) => name.replace(/\.mdx$/, ""))
        .sort();

    for (const [label, actual] of [
        ["examples/*.ts files", tsSlugs],
        ["docs-site examples/*.mdx pages", mdxSlugs],
    ]) {
        const missing = expectedSlugs.filter((s) => !actual.includes(s));
        const extra = actual.filter((s) => !expectedSlugs.includes(s));
        if (missing.length > 0 || extra.length > 0) {
            const details = [
                missing.length > 0 ? `missing: ${missing.join(", ")}` : null,
                extra.length > 0 ? `unexpected: ${extra.join(", ")}` : null,
            ]
                .filter(Boolean)
                .join("; ");
            throw new Error(
                `${label} do not match package.json exports (${details}).`
            );
        }
    }

    for (const slug of expectedSlugs) {
        const tsPath = path.join(examplesTsDir, `${slug}.ts`);
        const mdxPath = path.join(examplesMdxDir, `${slug}.mdx`);
        const mdxContent = readFileSync(mdxPath, "utf8");

        const expectedImport = `examples/${slug}.ts?raw`;
        if (!mdxContent.includes(expectedImport)) {
            throw new Error(
                `Expected ${path.relative(ROOT, mdxPath)} to import "${expectedImport}".`
            );
        }

        const outMatch = mdxContent.match(new RegExp(OUTPUT_BLOCK_RE.source));
        if (!outMatch?.[1]) {
            throw new Error(
                `Missing \`\`\`text title="Output" block in ${slug}.mdx.`
            );
        }
        const expectedOutput = outMatch[1].trimEnd();
        for (const mode of MODES) {
            const actualOutput = runNode(mode.args, tsPath);
            if (actualOutput !== expectedOutput) {
                throw new Error(
                    `[${mode.name}] Output mismatch in examples/${slug}.ts:\n--- expected ---\n${expectedOutput}\n--- actual ---\n${actualOutput}`
                );
            }
        }
    }

    return expectedSlugs.length;
}

const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
const expectedSlugs = Object.keys(pkg.exports)
    .filter((key) => key !== ".")
    .map((key) => key.replace(/^\.\//, ""))
    .sort();

if (!existsSync(path.join(ROOT, "dist", "index.js"))) {
    throw new Error(
        'Missing built package output in "dist/". Run `bun run build` before `bun run docs:verify-examples`.'
    );
}

// GitHub release notes and the site's changelog page are copied from this
// section, so a version bump without it would publish empty notes.
assert(
    readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8").includes(
        `\n## [${pkg.version}] - `
    ),
    `CHANGELOG.md has no section for version ${pkg.version}.`
);
await verifyReadmeModuleTable(expectedSlugs);
const linkCount = verifyMarkdownLinks([
    path.join(ROOT, "README.md"),
    path.join(ROOT, "CHANGELOG.md"),
    ...readdirSync(path.join(ROOT, "docs"))
        .filter((name) => name.endsWith(".md"))
        .map((name) => path.join(ROOT, "docs", name)),
]);

/** @param {string} dir @param {(name: string) => boolean} keep @returns {string[]} */
function listFiles(dir, keep) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile() && keep(entry.name))
        .map((entry) => path.join(entry.parentPath, entry.name))
        .filter((file) => !file.includes(`${path.sep}api${path.sep}`))
        .sort();
}

const sources = [
    path.join(ROOT, "README.md"),
    ...listFiles(path.join(ROOT, "docs"), (name) => name.endsWith(".md")),
    ...listFiles(path.join(ROOT, "src"), (name) => name.endsWith(".ts")),
    ...listFiles(SITE, (name) => name.endsWith(".mdx") || name.endsWith(".md")),
];
const examples = sources.flatMap(extractExamples);
if (examples.length === 0) {
    throw new Error("No runnable documentation examples were found to verify.");
}

let assertionCount = 0;
// Self-referencing `stellar-time` imports resolve only inside the package scope.
const tempDir = mkdtempSync(path.join(ROOT, "dist", ".verify-docs-"));

/** @param {string[]} args @param {string} file */
function runNode(args, file) {
    return execFileSync(process.execPath, [...args, file], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 30_000,
    }).trimEnd();
}

try {
    // Fixture for the setup guide's dynamically imported application module.
    writeFileSync(
        path.join(tempDir, "app.mts"),
        "export function mountApp(): void {}\n"
    );
    const written = examples.map((example) => {
        const filePath = path.join(tempDir, `${example.id}.mts`);
        const code = withAssertions(withContext(example));
        assertionCount += code.split("__assert.deepEqual(").length - 1;
        writeFileSync(
            filePath,
            `// Source: ${example.source}\nimport __assert from "node:assert/strict";\n${code}\nexport {};\n`
        );
        return { example, filePath };
    });

    writeFileSync(
        path.join(tempDir, "tsconfig.json"),
        JSON.stringify({
            compilerOptions: {
                target: "ES2022",
                module: "NodeNext",
                moduleResolution: "NodeNext",
                lib: ["ES2022", "ES2025.Collection", "ESNext.Temporal"],
                types: ["node"],
                strict: true,
                noUncheckedIndexedAccess: true,
                exactOptionalPropertyTypes: true,
                allowImportingTsExtensions: true,
                skipLibCheck: true,
                noEmit: true,
            },
            include: ["./*.mts"],
        })
    );
    execFileSync(
        path.join(ROOT, "node_modules", ".bin", "tsc"),
        ["--noEmit", "-p", path.join(tempDir, "tsconfig.json")],
        { cwd: ROOT, stdio: "inherit" }
    );

    // Examples with an expected output run alone; the rest share one runner.
    const batched = written.filter(
        ({ example }) => example.output === undefined
    );
    const runner = path.join(tempDir, "runner.mjs");
    writeFileSync(
        runner,
        batched
            .map(
                ({ example, filePath }) =>
                    `try { await import(${JSON.stringify(pathToFileURL(filePath).href)}); } catch (error) { throw new Error(${JSON.stringify(`Runtime failure in ${example.source}`)}, { cause: error }); }`
            )
            .join("\n")
    );
    for (const mode of MODES) {
        try {
            runNode(mode.args, runner);
        } catch (error) {
            throw new Error(`[${mode.name}] ${error.stderr ?? error}`, {
                cause: error,
            });
        }
        for (const { example, filePath } of written) {
            if (example.output === undefined) continue;
            const actual = runNode(mode.args, filePath);
            assert.equal(
                actual,
                example.output,
                `[${mode.name}] Output mismatch in ${example.source}`
            );
        }
    }
} finally {
    rmSync(tempDir, { recursive: true, force: true });
}

const standaloneCount = verifyStandaloneDocsSiteExamples(expectedSlugs);
const withOutput = examples.filter(
    (example) => example.output !== undefined
).length;

console.log(
    `Verified ${examples.length} documentation examples (${assertionCount} result-comment assertions, ${withOutput} with expected output; typecheck + ${MODES.map((m) => m.name).join(" and ")} Node execution), ${expectedSlugs.length} README subpath export tables (complete), ${linkCount} Markdown links and ${standaloneCount} standalone examples.`
);
