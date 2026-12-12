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

if (failures.length) {
    console.error(failures.slice(0, 50).join("\n"));
    throw new Error(
        `${failures.length} broken internal link(s) in the built site.`
    );
}
console.log(`Verified ${checked} internal links across ${pages.length} pages.`);
