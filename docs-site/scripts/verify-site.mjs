// Verifies that every internal href/src in the built site resolves to a file,
// and that every #fragment exists on its target page. Run after `astro build`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DIST = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../dist"
);
const SITE_ORIGIN = "https://stellar-time.hamadeh.dev";
const ATTR_RE = /\s(?:href|src)="([^"]*)"/g;
const ID_RE = /\sid="([^"]*)"/g;

if (!existsSync(DIST)) {
    throw new Error(`Missing ${DIST}. Run the site build first.`);
}

const pages = readdirSync(DIST, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
    .map((entry) => path.join(entry.parentPath, entry.name));

/** @type {Map<string, Set<string>>} */
const idsByFile = new Map();
function idsOf(file) {
    let ids = idsByFile.get(file);
    if (!ids) {
        const html = readFileSync(file, "utf8");
        ids = new Set(
            Array.from(html.matchAll(ID_RE), (m) => decodeHtml(m[1]))
        );
        idsByFile.set(file, ids);
    }
    return ids;
}

function decodeHtml(value) {
    return value
        .replaceAll("&amp;", "&")
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'");
}

/** Maps a site path to the built file that serves it, or null. */
function resolveTarget(pathname) {
    const local = path.join(DIST, decodeURIComponent(pathname));
    if (!local.startsWith(DIST)) return null;
    const bare = local.replace(/[\\/]+$/, "");
    for (const candidate of [
        local,
        path.join(local, "index.html"),
        `${bare}.html`,
    ]) {
        if (existsSync(candidate) && statSync(candidate).isFile())
            return candidate;
    }
    return null;
}

const failures = [];
let checked = 0;
for (const page of pages) {
    const html = readFileSync(page, "utf8");
    const pageUrl = new URL(
        `/${path.relative(DIST, page).split(path.sep).join("/")}`,
        SITE_ORIGIN
    );
    for (const [, raw] of html.matchAll(ATTR_RE)) {
        const value = decodeHtml(raw);
        if (!value || /^(?:mailto|tel|data|javascript):/i.test(value)) continue;
        const url = new URL(value, pageUrl);
        if (url.origin !== SITE_ORIGIN) continue;
        checked++;
        const target = resolveTarget(url.pathname);
        const where = `${path.relative(DIST, page)} → ${value}`;
        if (!target) {
            failures.push(`${where}: no such page or file`);
            continue;
        }
        const fragment = decodeURIComponent(url.hash.slice(1));
        if (
            fragment &&
            target.endsWith(".html") &&
            !idsOf(target).has(fragment)
        ) {
            failures.push(`${where}: missing #${fragment}`);
        }
    }
}

// SEO metadata: unique titles and descriptions, self-canonical URLs, sitemap coverage.
const sitemapFile = path.join(DIST, "sitemap-0.xml");
const sitemap = new Set(
    existsSync(sitemapFile)
        ? Array.from(
              readFileSync(sitemapFile, "utf8").matchAll(
                  /<loc>([^<]+)<\/loc>/g
              ),
              (m) => m[1]
          )
        : []
);
const seen = { title: new Map(), description: new Map() };
for (const page of pages) {
    const rel = path.relative(DIST, page).split(path.sep).join("/");
    if (rel === "404.html") continue;
    const html = readFileSync(page, "utf8");
    const url = `${SITE_ORIGIN}/${rel.replace(/(^|\/)index\.html$/, "$1")}`;
    const refresh = html.match(
        /<meta http-equiv="refresh" content="0;url=([^"]+)"/
    )?.[1];
    if (refresh) {
        // Legacy-URL redirect: must point search engines at its target only.
        const target = new URL(refresh, SITE_ORIGIN).href;
        const canonical = html.match(
            /<link rel="canonical" href="([^"]*)"/
        )?.[1];
        if (!html.includes('<meta name="robots" content="noindex"'))
            failures.push(`${rel}: redirect is not noindex`);
        if (canonical !== target)
            failures.push(
                `${rel}: redirect canonical ${canonical} is not ${target}`
            );
        if (sitemap.has(url)) failures.push(`${rel}: redirect is in sitemap`);
        continue;
    }
    const meta = {
        title: html.match(/<title>([^<]*)<\/title>/)?.[1],
        description: html.match(
            /<meta name="description" content="([^"]*)"/
        )?.[1],
    };
    for (const [kind, value] of Object.entries(meta)) {
        if (!value?.trim()) {
            failures.push(`${rel}: missing ${kind}`);
            continue;
        }
        const other = seen[kind].get(value);
        if (other)
            failures.push(
                `${rel}: duplicate ${kind} (also ${other}): ${decodeHtml(value)}`
            );
        else seen[kind].set(value, rel);
    }
    const canonical = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    if (canonical !== url)
        failures.push(`${rel}: canonical ${canonical} is not ${url}`);
    if (!sitemap.has(url)) failures.push(`${rel}: missing from sitemap`);
}

if (failures.length) {
    console.error(failures.slice(0, 50).join("\n"));
    throw new Error(`${failures.length} site verification failure(s).`);
}
console.log(
    `Verified ${checked} internal links and unique titles, descriptions, canonical URLs and sitemap entries across ${pages.length} pages.`
);
