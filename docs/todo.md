# `stellar-time` Todo & Session Handoff

Ongoing working checklist and context handoff between development sessions. Update this file whenever tasks are completed, new issues surface, or priorities shift.

---

## Current State Snapshot

- **Version:** `0.1.0` (unreleased; private GitHub repo `masomh-personal/stellar-time`)
- **Branch:** `main` (pushed at `aaa3e00`)
- **Stack:** Zero-dep, pure-ESM, TypeScript 7 (`ESNext.Temporal`, `isolatedDeclarations`, `erasableSyntaxOnly`), Bun 1.4.5 (`bun:test`), Node 26 native + `temporal-polyfill` v1.0.9 dev-only parity, Oxlint + Oxfmt.
- **Completed `v0.1.0` Modules (`src/`):** `probe`, `compare`, `calendar`, `timezone`, `format`, `parse`, `relative`, `interop`, plus root barrel `index`.
- **Tests:** 56 tests passing locally in Bun (100% functions, 99.32% lines), Node 26 native & polyfilled smoke tests passing, `publint` passing, all subpath gzip budgets passing.
- **Known Issue:** GitHub Actions CI run `#47739988598` passed on `verify`, `smoke-node (24)`, and `smoke-node (26)`, but **failed on `smoke-node (22)`** because Node 22 lacks `Intl.DurationFormat`.

---

## Up Next (Prioritized)

### P0 — Fix CI on Node 22 & Workflow Warnings

- [ ] **Fix `formatDuration` on Node 22 (`src/relative.ts`)**: Node 22 (`v22.23.5`) does not ship `Intl.DurationFormat` (introduced in Node 23/24), and `temporal-polyfill/global` does not polyfill it. Decide and implement:
    - Option A (recommended): Add a lightweight zero-dep fallback formatter in `src/relative.ts` when `Intl.DurationFormat` is unavailable (preserving `"long"`, `"short"`, `"narrow"`, `"digital"` styles so Node 22 works seamlessly), and add a unit test mocking missing `Intl.DurationFormat`.
    - Option B: Document `Intl.DurationFormat` as Node 24+ and guard the `formatDuration` assertion in `scripts/smoke-node.mjs` on Node 22.
- [ ] **Update GitHub Actions versions in `.github/workflows/ci.yml`**: Bump `actions/checkout` and `actions/setup-node` to resolve the Node 20 runner deprecation warning.
- [ ] **Verify CI goes green** across `verify` and all `smoke-node` matrix legs (`22`, `24`, `26`).

### P1 — Repo Polish & `v0.1.0` Release Prep

- [ ] Remove local untracked `stellar-time-master-prompt.md` once no longer needed.
- [ ] Add `repository`, `bugs`, and `homepage` metadata to `package.json`.
- [ ] Run `env bun audit`, `env bun run check`, and `npx --yes publint` before cutting `v0.1.0`.
- [ ] Decide when to flip `masomh-personal/stellar-time` from private to public and publish `v0.1.0` to npm.

### P2 — `v0.2.0` Tier 2 Modules (see `docs/roadmap.md`)

- [ ] **`stellar-time/interval`**: `DateRange`, `InstantInterval`, `ZonedInterval` (`[start, end)` & `[start, end]` semantics; `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `clamp`, `splitBy`, lazy iterators).
- [ ] **`stellar-time/business`**: Composable `BusinessCalendar` (custom weekends, fixed/floating holidays, observance shifts, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, working-hours SLA math across IANA time zones).
- [ ] **`stellar-time/recurrence`**: DST-safe recurring rule engine (daily, weekly, monthly by day or nth weekday, yearly; `interval`, `count`, `until`, `exdates`, `disambiguation`; lazy `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`; RFC 5545 `RRULE` parse/serialize).

### P3 — Documentation Site (Post-API Stabilization)

- [ ] Scaffold isolated `docs-site/` (Astro Starlight + TypeDoc with its own `docs-site/package.json` and `docs-site/bun.lock`, matching `stellar-ds`).
- [ ] Add `scripts/verify-docs-examples.mjs` (`docs:verify-examples`) and wire it into `bun run check` and CI.

---

## Completed Log

- **2026-12-06 / 2026-12-07 (`v0.1.0` initial scaffold):**
    - Initialized repository, TypeScript 7 + Oxlint + Oxfmt + Bun test + CI configs (`4aae9d5`).
    - Wrote `docs/spec.md`, `docs/roadmap.md`, `README.md`, and `CHANGELOG.md` (`577a595`).
    - Implemented all 8 Tier 1 modules (`probe`, `compare`, `calendar`, `timezone`, `format`, `parse`, `relative`, `interop`), internal validators/bounded cache, and root barrel (`9f3a24b`).
    - Added 11 deterministic test suites (56 tests, 430 assertions), Node native + polyfilled smoke script, and subpath gzip size checks (`aaa3e00`).
    - Created private GitHub repo `masomh-personal/stellar-time` and pushed `main`.

---

## Key Reference Files

- `docs/spec.md` — `v0.1.0` API contract, validation rules, error semantics, and token grammar.
- `docs/roadmap.md` — `v0.2.0` Tier 2 feature roadmap and future `docs-site/` plan.
- `docs/temporal-feasibility-study.md` — Architectural rationale (why zero-polyfill, zero-TLA, non-wrapping).
- `.cursor/rules/core-standards.mdc` — Repo engineering & hygiene rules.
