# `stellar-time` Todo & Session Handoff

Ongoing working checklist and context handoff between development sessions. Update this file whenever tasks are completed, new issues surface, or priorities shift.

---

## Current State Snapshot

- **Version:** `0.1.0` (unreleased; private GitHub repo `masomh-personal/stellar-time`)
- **Branch:** `main` (pushed at `5ccff25`)
- **Stack:** Zero-dep, pure-ESM, TypeScript 7 (`ESNext.Temporal`, `isolatedDeclarations`, `erasableSyntaxOnly`), Bun 1.4.5 (`bun:test`), Node 26 native + `temporal-polyfill` v1.0.9 dev-only parity, Oxlint + Oxfmt.
- **Completed `v0.1.0` Modules (`src/`):** `probe`, `compare`, `calendar`, `timezone`, `format`, `parse`, `relative`, `interop`, plus root barrel `index`.
- **Tests & CI:** 57 tests passing locally in Bun (100% functions, 99.56% lines), Node 26 native & polyfilled smoke tests passing, `publint` passing, `bun audit` clean (0 vulnerabilities), all subpath gzip budgets passing. GitHub Actions CI run `#47960871327` is **green** across `verify`, `smoke-node (22)`, `smoke-node (24)`, and `smoke-node (26)`.

---

## Up Next (Prioritized)

### P1 — `v0.1.0` Release

- [ ] Decide when to flip `masomh-personal/stellar-time` from private to public and publish `v0.1.0` to npm.

### P2 — `v0.2.0` Tier 2 Modules (see `docs/roadmap.md`)

- [ ] **`stellar-time/interval`**: `DateRange`, `InstantInterval`, `ZonedInterval` (`[start, end)` & `[start, end]` semantics; `contains`, `overlaps`, `abuts`, `intersection`, `union`, `subtract`, `merge`, `gaps`, `clamp`, `splitBy`, lazy iterators).
- [ ] **`stellar-time/business`**: Composable `BusinessCalendar` (custom weekends, fixed/floating holidays, observance shifts, `isBusinessDay`, `nextBusinessDay`, `previousBusinessDay`, `addBusinessDays`, `subtractBusinessDays`, `countBusinessDays`, `eachBusinessDay`, working-hours SLA math across IANA time zones).
- [ ] **`stellar-time/recurrence`**: DST-safe recurring rule engine (daily, weekly, monthly by day or nth weekday, yearly; `interval`, `count`, `until`, `exdates`, `disambiguation`; lazy `occurrencesBetween`, `nextOccurrence`, `previousOccurrence`; RFC 5545 `RRULE` parse/serialize).

### P3 — Documentation Site (Post-API Stabilization)

- [ ] Scaffold isolated `docs-site/` (Astro Starlight + TypeDoc with its own `docs-site/package.json` and `docs-site/bun.lock`, matching `stellar-ds`).
- [ ] Add `scripts/verify-docs-examples.mjs` (`docs:verify-examples`) and wire it into `bun run check` and CI.

---

## Completed Ledger

- **2026-12-07:** Added `repository`/`bugs`/`homepage` metadata to `package.json` and verified `bun run check`, `bun audit`, and `publint`.
- **2026-12-07:** Fixed Node 22 `formatDuration` fallback (`f76fa99`), bumped GitHub Actions to `v7` (`932f20e`), and verified CI `#47960871327` green on Node 22/24/26.
- **2026-12-06 / 2026-12-07:** Scaffolded `v0.1.0` repo, docs, all 8 Tier 1 modules, 56 tests, smoke/size checks, and pushed to `masomh-personal/stellar-time` (`4aae9d5`..`aaa3e00`).

---

## Key Reference Files

- `docs/spec.md` — `v0.1.0` API contract, validation rules, error semantics, and token grammar.
- `docs/roadmap.md` — `v0.2.0` Tier 2 feature roadmap and future `docs-site/` plan.
- `docs/temporal-feasibility-study.md` — Architectural rationale (why zero-polyfill, zero-TLA, non-wrapping).
- `.cursor/rules/core-standards.mdc` — Repo engineering & hygiene rules.
