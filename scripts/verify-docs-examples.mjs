import { execFileSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMP_DIR = path.join(ROOT, "dist", ".verify-docs-examples");
const STELLAR_IMPORT_RE = /from\s+["']stellar-time(?:\/[^"']*)?["']/;
const MD_FENCE_RE = /```(ts|typescript)([^\n]*)\n([\s\S]*?)```/g;
const DOC_COMMENT_RE = /\/\*\*[\s\S]*?\*\//g;
const EXAMPLE_TAG_RE = /@example\b([\s\S]*?)(?=\n\s*\*\s*@|\s*\*\/)/g;
const OUTPUT_BLOCK_RE = /```text\s+title="Output"\n([\s\S]*?)```/;

/**
 * @typedef {{ id: string; source: string; code: string }} ExtractedExample
 */

/**
 * Extracts runnable TypeScript examples referencing `stellar-time` from a Markdown file.
 *
 * @param {string} filePath
 * @returns {ExtractedExample[]}
 */
function extractMarkdownExamples(filePath) {
    const content = readFileSync(filePath, "utf8");
    const relPath = path.relative(ROOT, filePath);
    /** @type {ExtractedExample[]} */
    const examples = [];
    let index = 0;

    for (const match of content.matchAll(MD_FENCE_RE)) {
        const info = match[2] ?? "";
        const code = match[3] ?? "";
        if (/\b(?:no-verify|skip-verify)\b/.test(info)) {
            continue;
        }
        if (!STELLAR_IMPORT_RE.test(code)) {
            continue;
        }
        index += 1;
        examples.push({
            id: `md-${relPath.replaceAll(/[^\w.-]/g, "_")}-${index}`,
            source: `${relPath}#example-${index}`,
            code: code.trimEnd(),
        });
    }

    return examples;
}

/**
 * Extracts fenced TypeScript `@example` blocks from JSDoc comments in a source file.
 *
 * @param {string} filePath
 * @returns {ExtractedExample[]}
 */
function extractTSDocExamples(filePath) {
    const content = readFileSync(filePath, "utf8");
    const relPath = path.relative(ROOT, filePath);
    /** @type {ExtractedExample[]} */
    const examples = [];
    let index = 0;

    for (const commentMatch of content.matchAll(DOC_COMMENT_RE)) {
        const comment = commentMatch[0];
        for (const exMatch of comment.matchAll(EXAMPLE_TAG_RE)) {
            const rawBlock = (exMatch[1] ?? "")
                .split("\n")
                .map((line) => line.replace(/^\s*\*\s?/, ""))
                .join("\n");

            for (const fenceMatch of rawBlock.matchAll(MD_FENCE_RE)) {
                const info = fenceMatch[2] ?? "";
                const code = fenceMatch[3] ?? "";
                if (/\b(?:no-verify|skip-verify)\b/.test(info)) {
                    continue;
                }
                if (!STELLAR_IMPORT_RE.test(code)) {
                    continue;
                }
                index += 1;
                examples.push({
                    id: `tsdoc-${relPath.replaceAll(/[^\w.-]/g, "_")}-${index}`,
                    source: `${relPath}#@example-${index}`,
                    code: code.trimEnd(),
                });
            }
        }
    }

    return examples;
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
    }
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

        const outMatch = OUTPUT_BLOCK_RE.exec(mdxContent);
        if (!outMatch?.[1]) {
            throw new Error(
                `Missing \`\`\`text title="Output" block in ${slug}.mdx.`
            );
        }
        const expectedOutput = outMatch[1].trimEnd();
        const actualOutput = execFileSync(process.execPath, [tsPath], {
            cwd: ROOT,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "pipe"],
        }).trimEnd();

        if (actualOutput !== expectedOutput) {
            throw new Error(
                `Output mismatch in examples/${slug}.ts:\n--- expected ---\n${expectedOutput}\n--- actual ---\n${actualOutput}`
            );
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

await verifyReadmeModuleTable(expectedSlugs);

/** @type {ExtractedExample[]} */
const examples = [];

examples.push(...extractMarkdownExamples(path.join(ROOT, "README.md")));

const docsDir = path.join(ROOT, "docs");
if (existsSync(docsDir)) {
    for (const entry of readdirSync(docsDir).sort()) {
        if (entry.endsWith(".md")) {
            examples.push(
                ...extractMarkdownExamples(path.join(docsDir, entry))
            );
        }
    }
}

const srcDir = path.join(ROOT, "src");
for (const entry of readdirSync(srcDir).sort()) {
    if (entry.endsWith(".ts")) {
        examples.push(...extractTSDocExamples(path.join(srcDir, entry)));
    }
}

if (examples.length === 0) {
    throw new Error("No runnable documentation examples were found to verify.");
}

rmSync(TEMP_DIR, { recursive: true, force: true });
mkdirSync(TEMP_DIR, { recursive: true });

try {
    /** @type {{ example: ExtractedExample; filePath: string }[]} */
    const written = [];
    for (const example of examples) {
        const filePath = path.join(TEMP_DIR, `${example.id}.mts`);
        writeFileSync(
            filePath,
            `// Source: ${example.source}\n${example.code}\nexport {};\n`,
            "utf8"
        );
        written.push({ example, filePath });
    }

    const tsconfigPath = path.join(TEMP_DIR, "tsconfig.json");
    writeFileSync(
        tsconfigPath,
        JSON.stringify(
            {
                compilerOptions: {
                    target: "ES2022",
                    module: "NodeNext",
                    moduleResolution: "NodeNext",
                    lib: ["ES2022", "ESNext.Temporal"],
                    strict: true,
                    noUncheckedIndexedAccess: true,
                    exactOptionalPropertyTypes: true,
                    skipLibCheck: true,
                    noEmit: true,
                },
                include: ["./*.mts"],
            },
            null,
            4
        ),
        "utf8"
    );

    const tscBin = path.join(ROOT, "node_modules", ".bin", "tsc");
    execFileSync(tscBin, ["--noEmit", "-p", tsconfigPath], {
        cwd: ROOT,
        stdio: "inherit",
    });

    for (const { example, filePath } of written) {
        try {
            await import(pathToFileURL(filePath).href);
        } catch (error) {
            throw new Error(
                `Runtime failure in ${example.source}: ${error instanceof Error ? error.message : String(error)}`,
                { cause: error }
            );
        }
    }
} finally {
    rmSync(TEMP_DIR, { recursive: true, force: true });
}

const standaloneCount = verifyStandaloneDocsSiteExamples(expectedSlugs);
const standaloneSummary =
    standaloneCount > 0 ? ` + ${standaloneCount} docs-site examples` : "";

console.log(
    `Verified ${examples.length} documentation examples (typecheck + Node execution) and ${expectedSlugs.length} README subpath export tables${standaloneSummary}.`
);
