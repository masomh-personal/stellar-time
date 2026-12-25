import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
    cpSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium, firefox, webkit } from "playwright";

const HERE = fileURLToPath(new URL("./", import.meta.url));
const REPO_ROOT = resolve(HERE, "..");

const publishedArg = process.argv
    .find((arg) => arg.startsWith("--published="))
    ?.slice("--published=".length);
const enginesArg = process.argv
    .find((arg) => arg.startsWith("--engines="))
    ?.slice("--engines=".length);
const selectedEngines = enginesArg
    ? enginesArg
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
    : ["chromium", "firefox", "webkit"];
const jsonFlag = process.argv.find(
    (arg) => arg === "--json" || arg.startsWith("--json=")
);
const jsonOnly = jsonFlag === "--json";
const jsonOutPath = jsonFlag?.startsWith("--json=")
    ? resolve(process.cwd(), jsonFlag.slice("--json=".length))
    : null;

const MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".map": "application/json; charset=utf-8",
    ".json": "application/json; charset=utf-8",
};

function readJson(filePath) {
    return JSON.parse(readFileSync(filePath, "utf8"));
}

function assertFixtureResult(result, label) {
    assert.equal(result.probe.hasSupport, true, `${label}: probe.hasSupport`);
    assert.equal(
        result.timezone.newYorkGap.status,
        "skipped",
        `${label}: New York gap`
    );
    assert.equal(
        result.timezone.berlinOverlap.status,
        "ambiguous",
        `${label}: Berlin overlap`
    );
    assert.equal(
        result.timezone.lordHoweGap.status,
        "skipped",
        `${label}: Lord Howe gap`
    );
    assert.equal(
        result.timezone.lordHoweOverlap.status,
        "ambiguous",
        `${label}: Lord Howe overlap`
    );
    assert.equal(
        result.timezone.apiaSkippedDate.status,
        "skipped",
        `${label}: Apia skipped date`
    );
    assert.equal(
        result.business.due,
        "2026-03-09T11:00:00-04:00[America/New_York]",
        `${label}: business.due`
    );
    assert.equal(
        result.business.elapsedHours,
        4,
        `${label}: business.elapsedHours`
    );
    assert.equal(
        result.parity.zonedIso,
        "2026-03-08T03:30:00-04:00[America/New_York]",
        `${label}: parity.zonedIso`
    );
    assert.deepEqual(
        result.parity.calendarFields,
        {
            year: 2026,
            month: 3,
            day: 8,
            hour: 3,
            minute: 30,
            second: 0,
            offset: "-04:00",
        },
        `${label}: parity.calendarFields`
    );
    assert.equal(
        result.parity.formatted,
        "Sunday, March 8, 2026 03:30 EDT",
        `${label}: parity.formatted`
    );
    assert.deepEqual(
        result.additions,
        {
            range: "Jun 15 – 18, 2026",
            easter: "2027-03-28",
            series: [
                "2026-03-03T09:00:00-05:00[America/New_York]",
                "2026-03-17T09:00:00-04:00[America/New_York]",
                "2026-04-07T09:00:00-04:00[America/New_York]",
            ],
            greekMonth: "Μάρτιος 2026",
            hasModernZone: true,
        },
        `${label}: 2.3.0 additions`
    );
}

function htmlPage(scriptFile) {
    return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>stellar-time browser verify</title></head>
<body>
<script type="module" src="./${scriptFile}"></script>
</body>
</html>
`;
}

async function buildBundle(entrypoint, outdir) {
    mkdirSync(outdir, { recursive: true });
    const result = await Bun.build({
        entrypoints: [entrypoint],
        outdir,
        target: "browser",
        minify: true,
        splitting: true,
        sourcemap: "external",
    });
    if (!result.success) {
        const message = result.logs.map((log) => log.message).join("\n");
        throw new Error(`Bun.build failed for ${entrypoint}:\n${message}`);
    }
    return result;
}

function measureProdChunks(outdir, buildResult) {
    const chunks = [];
    for (const output of buildResult.outputs) {
        if (!output.path.endsWith(".js")) continue;
        const file = basename(output.path);
        const content = readFileSync(output.path);
        const mapPath = `${output.path}.map`;
        let sources = [];
        try {
            const map = readJson(mapPath);
            sources = Array.isArray(map.sources) ? map.sources : [];
        } catch {
            sources = [];
        }
        const hasPolyfill = sources.some((src) =>
            src.includes("node_modules/temporal-polyfill/")
        );
        const hasStellar = sources.some((src) =>
            src.includes("node_modules/stellar-time/")
        );
        chunks.push({
            file,
            kind: output.kind,
            minifiedBytes: content.length,
            gzipBytes: gzipSync(content).length,
            hasPolyfill,
            hasStellar,
        });
    }

    const entryChunk = chunks.find((chunk) => chunk.kind === "entry-point");
    assert.ok(entryChunk, "Expected entry-point chunk in production build");
    assert.equal(
        entryChunk.hasPolyfill,
        false,
        "Initial production chunk must not bundle temporal-polyfill"
    );

    const lazyPolyfillChunks = chunks.filter(
        (chunk) => chunk.kind !== "entry-point" && chunk.hasPolyfill
    );
    assert.ok(
        lazyPolyfillChunks.length > 0,
        "Expected separate lazy polyfill chunk in production build"
    );

    const lazyAppChunks = chunks.filter(
        (chunk) => chunk.kind !== "entry-point" && !chunk.hasPolyfill
    );

    const sum = (items, key) =>
        items.reduce((total, item) => total + item[key], 0);

    return {
        initial: {
            file: entryChunk.file,
            minifiedBytes: entryChunk.minifiedBytes,
            gzipBytes: entryChunk.gzipBytes,
        },
        lazyApp: {
            files: lazyAppChunks.map((chunk) => chunk.file),
            minifiedBytes: sum(lazyAppChunks, "minifiedBytes"),
            gzipBytes: sum(lazyAppChunks, "gzipBytes"),
        },
        lazyPolyfill: {
            files: lazyPolyfillChunks.map((chunk) => chunk.file),
            minifiedBytes: sum(lazyPolyfillChunks, "minifiedBytes"),
            gzipBytes: sum(lazyPolyfillChunks, "gzipBytes"),
        },
        allChunks: chunks.map(({ file, kind, minifiedBytes, gzipBytes }) => ({
            file,
            kind,
            minifiedBytes,
            gzipBytes,
        })),
        polyfillChunkFiles: new Set(
            lazyPolyfillChunks.map((chunk) => chunk.file)
        ),
    };
}

function startStaticServer(rootDir) {
    return new Promise((resolvePromise, rejectPromise) => {
        const server = createServer((req, res) => {
            const url = new URL(req.url ?? "/", "http://127.0.0.1");
            const pathname = decodeURIComponent(url.pathname);
            const rel = pathname.replace(/^\/+/, "");
            const filePath = resolve(rootDir, rel);
            if (!filePath.startsWith(rootDir)) {
                res.writeHead(403).end("Forbidden");
                return;
            }
            try {
                const body = readFileSync(filePath);
                const contentType =
                    MIME_TYPES[extname(filePath)] ?? "application/octet-stream";
                res.writeHead(200, { "content-type": contentType });
                res.end(body);
            } catch {
                res.writeHead(404).end("Not found");
            }
        });
        server.on("error", rejectPromise);
        server.listen(0, "127.0.0.1", () => {
            const address = server.address();
            assert.ok(address && typeof address === "object");
            resolvePromise({
                server,
                baseUrl: `http://127.0.0.1:${address.port}`,
            });
        });
    });
}

async function verifyEngine({
    name,
    browserType,
    baseUrl,
    polyfillChunkFiles,
    nodeSsrResult,
}) {
    const browser = await browserType.launch({ headless: true });
    const engineVersion = browser.version();
    try {
        // 1. Native Temporal path (production conditional-fallback bundle)
        const nativeContext = await browser.newContext();
        const nativePage = await nativeContext.newPage();
        const requestedFiles = [];
        nativePage.on("request", (req) => {
            const url = new URL(req.url());
            requestedFiles.push(basename(url.pathname));
        });
        await nativePage.goto(`${baseUrl}/prod/index.html`, {
            waitUntil: "networkidle",
        });
        const prodOutcome = await nativePage.evaluate(() =>
            globalThis.__stellarBootstrap()
        );
        await nativeContext.close();

        const polyfillRequests = requestedFiles.filter((file) =>
            polyfillChunkFiles.has(file)
        );

        let nativeReport;
        if (prodOutcome.nativeSupported) {
            assert.equal(
                prodOutcome.loadedPolyfill,
                false,
                `${name}: native path should not load polyfill`
            );
            assert.equal(
                polyfillRequests.length,
                0,
                `${name}: native path made ${polyfillRequests.length} polyfill HTTP request(s): ${polyfillRequests.join(", ")}`
            );
            assertFixtureResult(prodOutcome.result, `${name} native`);
            nativeReport = {
                status: "pass",
                nativeTemporal: true,
                loadedPolyfill: false,
                fallbackRequests: 0,
                initMs: prodOutcome.initMs,
            };
        } else {
            assert.equal(
                prodOutcome.loadedPolyfill,
                true,
                `${name}: missing native Temporal should trigger lazy polyfill`
            );
            assert.ok(
                polyfillRequests.length > 0,
                `${name}: expected lazy polyfill HTTP request`
            );
            assertFixtureResult(
                prodOutcome.result,
                `${name} conditional-fallback`
            );
            nativeReport = {
                status: "unavailable",
                nativeTemporal: false,
                conditionalFallbackStatus: "pass",
                loadedPolyfill: true,
                fallbackRequests: polyfillRequests.length,
                initMs: prodOutcome.initMs,
            };
        }

        // 2. Forced polyfill path (isolated page)
        const forcedContext = await browser.newContext();
        const forcedPage = await forcedContext.newPage();
        await forcedPage.goto(`${baseUrl}/forced/index.html`, {
            waitUntil: "networkidle",
        });
        const forcedOutcome = await forcedPage.evaluate(() =>
            globalThis.__stellarForcedPolyfill()
        );
        await forcedContext.close();

        assert.equal(
            forcedOutcome.polyfillActive,
            true,
            `${name}: forced polyfill must replace globalThis.Temporal`
        );
        assertFixtureResult(forcedOutcome.result, `${name} forced-polyfill`);

        const forcedReport = {
            status: "pass",
            hadNative: forcedOutcome.hadNative,
            polyfillActive: forcedOutcome.polyfillActive,
            initMs: forcedOutcome.initMs,
        };

        // 3. Missing Temporal path (isolated page)
        const missingContext = await browser.newContext();
        const missingPage = await missingContext.newPage();
        await missingPage.goto(`${baseUrl}/missing/index.html`, {
            waitUntil: "networkidle",
        });
        const missingOutcome = await missingPage.evaluate(() =>
            globalThis.__stellarMissingTemporal()
        );
        await missingContext.close();

        assert.equal(
            missingOutcome.removed,
            true,
            `${name}: failed to remove globalThis.Temporal`
        );
        assert.equal(
            missingOutcome.hasSupport,
            false,
            `${name}: hasTemporalSupport() must return false when Temporal is missing`
        );
        assert.equal(
            missingOutcome.threwActionableError,
            true,
            `${name}: assertTemporalSupport() must throw actionable error referencing temporal-polyfill/global`
        );
        assert.equal(
            missingOutcome.globalUnmutated,
            true,
            `${name}: probe must not mutate globalThis.Temporal`
        );

        const missingReport = {
            status: "pass",
            hasSupport: missingOutcome.hasSupport,
            threwActionableError: missingOutcome.threwActionableError,
            globalUnmutated: missingOutcome.globalUnmutated,
        };

        // 4. Server (Node SSR) and client (browser) parity
        const comparisons = [];
        const mismatches = [];
        const pairs = [
            [
                prodOutcome.nativeSupported ? "native" : "conditionalFallback",
                prodOutcome.result,
            ],
            ["forcedPolyfill", forcedOutcome.result],
        ];
        for (const [label, clientResult] of pairs) {
            comparisons.push(label);
            try {
                assert.deepEqual(clientResult, nodeSsrResult);
            } catch (error) {
                mismatches.push({
                    mode: label,
                    message:
                        error instanceof Error ? error.message : String(error),
                });
            }
        }
        assert.equal(
            mismatches.length,
            0,
            `${name}: SSR vs browser parity mismatch:\n${JSON.stringify(mismatches, null, 2)}`
        );

        const parityReport = {
            status: "pass",
            comparedAgainst: comparisons,
            formatted: prodOutcome.result.parity.formatted,
            zonedIso: prodOutcome.result.parity.zonedIso,
        };

        return {
            engine: name,
            version: engineVersion,
            ...(name === "webkit"
                ? {
                      note: "Playwright WebKit build; does not represent shipping Safari on macOS or iOS.",
                  }
                : {}),
            paths: {
                native: nativeReport,
                forcedPolyfill: forcedReport,
                missingTemporal: missingReport,
                ssrParity: parityReport,
            },
        };
    } finally {
        await browser.close();
    }
}

async function main() {
    const tempDir = mkdtempSync(join(tmpdir(), "stellar-browser-verify-"));
    let serverHandle = null;
    try {
        const localPolyfillPkg = readJson(
            join(HERE, "node_modules/temporal-polyfill/package.json")
        );
        const localPlaywrightPkg = readJson(
            join(HERE, "node_modules/playwright/package.json")
        );

        // Pack local checkout or published npm tarball into isolated temp consumer
        const packTarget = publishedArg
            ? `stellar-time@${publishedArg}`
            : REPO_ROOT;
        const [packInfo] = JSON.parse(
            execFileSync(
                "npm",
                [
                    "pack",
                    packTarget,
                    "--json",
                    "--ignore-scripts",
                    "--pack-destination",
                    tempDir,
                ],
                { cwd: tempDir, encoding: "utf8" }
            )
        );
        if (publishedArg) {
            assert.equal(packInfo.version, publishedArg);
        }

        writeFileSync(
            join(tempDir, "package.json"),
            '{"private":true,"type":"module"}'
        );
        execFileSync(
            "npm",
            [
                "install",
                "--ignore-scripts",
                "--no-audit",
                "--no-fund",
                "--no-save",
                "--prefer-offline",
                publishedArg
                    ? `stellar-time@${publishedArg}`
                    : `./${packInfo.filename}`,
                `temporal-polyfill@${localPolyfillPkg.version}`,
            ],
            { cwd: tempDir, stdio: "pipe", timeout: 180_000 }
        );

        const installedStellarPkg = readJson(
            join(tempDir, "node_modules/stellar-time/package.json")
        );

        // Copy fixture & entrypoints into temp consumer
        const srcDir = join(tempDir, "src");
        cpSync(join(HERE, "src"), srcDir, { recursive: true });

        // Run Node SSR fixture in the isolated consumer
        const nodeVersion = execFileSync("node", ["-v"], {
            encoding: "utf8",
        }).trim();
        const ssrRunner = join(tempDir, "ssr-runner.mjs");
        writeFileSync(
            ssrRunner,
            `import { runFixture } from "./src/fixture.ts";\nconsole.log(JSON.stringify(runFixture()));\n`
        );
        const nodeSsrOutput = execFileSync("node", [ssrRunner], {
            cwd: tempDir,
            encoding: "utf8",
            timeout: 30_000,
        }).trim();
        const nodeSsrResult = JSON.parse(nodeSsrOutput);
        assertFixtureResult(nodeSsrResult, `Node SSR (${nodeVersion})`);

        // Bundle browser apps with Bun.build (target: browser, minify: true, splitting: true)
        const distDir = join(tempDir, "dist");
        const prodDir = join(distDir, "prod");
        const forcedDir = join(distDir, "forced");
        const missingDir = join(distDir, "missing");

        const prodBuild = await buildBundle(
            join(srcDir, "bootstrap.ts"),
            prodDir
        );
        const bundleMetrics = measureProdChunks(prodDir, prodBuild);
        writeFileSync(
            join(prodDir, "index.html"),
            htmlPage(bundleMetrics.initial.file)
        );

        await buildBundle(join(srcDir, "forced-polyfill.ts"), forcedDir);
        writeFileSync(
            join(forcedDir, "index.html"),
            htmlPage("forced-polyfill.js")
        );

        await buildBundle(join(srcDir, "missing-temporal.ts"), missingDir);
        writeFileSync(
            join(missingDir, "index.html"),
            htmlPage("missing-temporal.js")
        );

        // Serve built bundles over local static HTTP server
        serverHandle = await startStaticServer(distDir);

        // Execute across requested Playwright browser engines (default: Chromium, Firefox, WebKit)
        const engineMap = { chromium, firefox, webkit };
        const browsers = {};
        for (const name of selectedEngines) {
            const browserType = engineMap[name];
            assert.ok(
                browserType,
                `Unknown browser engine "${name}". Expected one of: chromium, firefox, webkit.`
            );
            browsers[name] = await verifyEngine({
                name,
                browserType,
                baseUrl: serverHandle.baseUrl,
                polyfillChunkFiles: bundleMetrics.polyfillChunkFiles,
                nodeSsrResult,
            });
        }

        const report = {
            verifiedAt: new Date().toISOString(),
            source: publishedArg ? `published:${publishedArg}` : "local",
            versions: {
                stellarTime: installedStellarPkg.version,
                temporalPolyfill: localPolyfillPkg.version,
                playwright: localPlaywrightPkg.version,
                node: nodeVersion,
                bun: Bun.version,
                platform: `${process.platform}-${process.arch}`,
            },
            bundles: {
                initial: bundleMetrics.initial,
                lazyApp: bundleMetrics.lazyApp,
                lazyPolyfill: bundleMetrics.lazyPolyfill,
            },
            nodeSsr: {
                status: "pass",
                nodeVersion,
                formatted: nodeSsrResult.parity.formatted,
                zonedIso: nodeSsrResult.parity.zonedIso,
            },
            browsers,
        };

        if (jsonOutPath) {
            writeFileSync(
                jsonOutPath,
                `${JSON.stringify(report, null, 2)}\n`,
                "utf8"
            );
        }

        if (jsonOnly) {
            console.log(JSON.stringify(report, null, 2));
        } else {
            console.log(
                `Browser & SSR verification passed for stellar-time@${report.versions.stellarTime} (${report.source})`
            );
            console.log(
                `Bundles (Bun ${report.versions.bun}, browser, minified, splitting):`
            );
            console.log(
                `  Initial chunk (${report.bundles.initial.file}): ${report.bundles.initial.minifiedBytes} B min / ${report.bundles.initial.gzipBytes} B gzip`
            );
            console.log(
                `  Lazy app chunk(s): ${report.bundles.lazyApp.minifiedBytes} B min / ${report.bundles.lazyApp.gzipBytes} B gzip`
            );
            console.log(
                `  Lazy polyfill chunk(s): ${report.bundles.lazyPolyfill.minifiedBytes} B min / ${report.bundles.lazyPolyfill.gzipBytes} B gzip`
            );
            console.log(
                `Node SSR (${report.versions.node}): pass (${report.nodeSsr.formatted})`
            );
            for (const engine of Object.values(report.browsers)) {
                const { native, forcedPolyfill, missingTemporal, ssrParity } =
                    engine.paths;
                const nativeSummary =
                    native.status === "pass"
                        ? `pass (0 fallback fetches, ${native.initMs} ms)`
                        : `unavailable (conditional fallback: ${native.conditionalFallbackStatus}, ${native.fallbackRequests} fetch, ${native.initMs} ms)`;
                console.log(
                    `  ${engine.engine.padEnd(8)} ${engine.version.padEnd(16)} | native: ${nativeSummary} | forced: ${forcedPolyfill.status} (${forcedPolyfill.initMs} ms) | missing: ${missingTemporal.status} | parity: ${ssrParity.status}`
                );
            }
        }
    } finally {
        if (serverHandle) {
            await new Promise((done) => serverHandle.server.close(done));
        }
        rmSync(tempDir, { recursive: true, force: true });
    }
}

await main();
