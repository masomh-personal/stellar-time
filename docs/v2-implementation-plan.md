# Stellar Time — Comprehensive Engineering Hardening & v2.0.0

> Saved Build Mode prompt. The execution instructions below apply when the
> user explicitly asks to begin implementation.

## Mission

Implement a comprehensive engineering hardening, correctness, performance,
developer experience, feature expansion, testing, documentation and release
readiness initiative for Stellar Time.

- Repository: masomh-personal/stellar-time
- Current audited version: 1.0.1
- Audited commit: `93cd72a`
- Target version: 2.0.0
- Website: https://stellar-time.hamadeh.dev

This initiative follows the engineering philosophy used for Stellar DS v2.0.0.

We are targeting ONE coordinated major release. Do not introduce intermediate
1.0.2 or 1.1.0 releases.

The goal is to establish Stellar Time as a production-grade, zero-dependency
utility and scheduling library for JavaScript Temporal.

Prioritize:

1. Correctness and reliability.
2. Architectural quality and maintainability.
3. Production-ready edge-case handling.
4. Developer experience and type safety.
5. Comprehensive, meaningful testing.
6. Evidence-based performance and bundle efficiency.
7. Useful, cohesive API expansion.
8. Exceptional documentation and examples.
9. Reliable CI/CD and package distribution.
10. Long-term maintainability.

Do not optimize for completing the work quickly. Optimize for the quality
of the finished library.

---

## 1. Execution instructions

Read the repository instructions, existing architecture, specifications,
roadmap, TODO, package configuration, source, tests, scripts, documentation
and workflows before making changes.

Follow all global and repository-specific engineering rules.

You are authorized to implement this initiative locally.

- Verify the working tree and current branch.
- Preserve existing user changes.
- Create a dedicated feature branch: `feat/v2.0.0`
- Establish fresh baselines before implementation.
- Update `docs/spec.md` before changing behavioral contracts.
- Maintain `docs/todo.md` as the implementation tracker.
- Work incrementally in logical, independently verifiable phases.
- Run affected checks throughout implementation.
- Run the complete verification suite at major milestones.
- Investigate failures rather than weakening tests or thresholds.
- Keep documentation synchronized with implementation.
- Maintain context across sessions using the session-handoff workflow
  when necessary.

Do not stop after producing another audit or plan. Execute the work.

You may use parallel subagents for bounded independent research, testing,
verification or implementation tasks when beneficial. The primary agent
remains responsible for architecture, integration and final verification.

Use the relevant available skills, including architecture-planning,
performance, browser, cli-first and release when applicable.

Do not commit, push, merge, tag, deploy or publish without my explicit
approval.

Prepare logical conventional commit groups for review at the end.

---

## 2. Non-negotiable architectural constraints

Preserve the existing successful architecture.

- Zero runtime dependencies.
- Zero peer dependencies.
- Pure ESM.
- Tree-shakeable exports.
- `sideEffects: false`.
- Native `globalThis.Temporal` values.
- No wrapper classes around Temporal's eight built-in classes.
- No internal polyfill loading or detection-based fallback machinery.
- No top-level await.
- Fully synchronous public APIs.
- TypeScript 7 strict configuration.
- Native Temporal types.
- Explicit public declarations.
- Existing focused module/subpath structure.
- Immutable configuration factories.
- Bounded caches.
- Deterministic behavior.
- Actionable `TypeError` and `RangeError` messages.
- Eager validation for lazy public iterators.
- Complete TSDoc for every public API.
- Oxlint and Oxfmt.
- Bun development tooling and `bun:test`.
- Node native and polyfilled consumer compatibility.
- `temporal-polyfill` remains development-only.

Keep the documentation website isolated from the library package.

Prefer small, focused pure functions and shared internal invariants over
duplicated logic.

Extract shared utilities into `src/internal/` only where real reuse,
correctness or testability justifies them.

Do not rewrite the library, introduce unnecessary abstractions or add
dependencies without justification.

Use `env bun` and `env bunx` for Bun commands.

---

## 3. Previous audit baseline

A comprehensive read-only audit was previously performed.

Treat these numbers as historical evidence. Reproduce and update them
rather than assuming they remain accurate.

Library baseline:

- 15 source files.
- 12 public module subpaths.
- 104 public functions.
- 25 public interfaces.
- 27 public type aliases.
- Approximately 8,688 source lines.
- Approximately 4,827 test lines.
- 16 test suites.
- 116 tests.
- 1,153 assertions.
- 99.64% function coverage.
- 98.74% line coverage.
- Branch and statement coverage not independently established.
- 12 standalone examples.

Distribution baseline:

- Published npm artifact verified against the repository release.
- All 63 package files matched.
- npm provenance verified.
- TypeScript 6 and 7 consumer resolution previously passed.

Real minified consumer bundle baseline:

- Entire root namespace: 74,538 bytes.
- Entire root namespace gzip: 19,994 bytes.
- Recurrence gzip: 4,532 bytes.
- Business gzip: 3,706 bytes.
- Interval gzip: 3,470 bytes.
- Cron gzip: 2,971 bytes.

These are consumer bundle measurements, not emitted module sizes.

Website baseline:

- 177 deployed sitemap routes.
- 156 generated API symbols.
- 79 of 104 functions had individual examples.
- Approximately 20 unique page descriptions.
- Missing or incomplete SEO and social metadata.

Independent audit evidence included:

- 146,097 Gregorian dates.
- 692 timezone transitions.
- 3,460 wall-time classifications per engine.
- 108,076 historical calendar-boundary probes.
- 673,290 interval checks.
- 85,344 ordinary business-calendar checks.
- 952 working-time elapsed comparisons.
- 929 working-time addition comparisons.
- 1,020 cron DST comparisons per implementation.
- 1,825 Vixie cron comparisons.
- 510 RFC yearly recurrence comparisons.

The previous audit's independent experiments were executed in memory.
Create durable, reproducible verification suites rather than assuming
those experiments exist in the repository.

---

## 4. Authoritative references

Verify behavior against current authoritative documentation when needed:

- TC39 Temporal specification:
  https://tc39.es/proposal-temporal/
- RFC 5545 recurrence:
  https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10
- RFC 5545 verified errata, especially 3779 and 4271.
- RFC 9557:
  https://www.rfc-editor.org/rfc/rfc9557
- IANA timezone database and relevant historical transitions.
- Original Vixie cron source and semantics.
- Current TypeScript, Node, Bun, Intl and Temporal documentation.
- Current npm package publishing and provenance documentation.

Do not use an existing date library as the sole correctness oracle.

Explicitly document supported standards subsets, intentional extensions
and deviations.

---

## 5. Phase 0 — Baselines and specifications

Before implementation:

1. Verify current repository and npm state.
2. Establish clean build, test, lint, typecheck and coverage baselines.
3. Record benchmark baselines on Bun and Node.
4. Record actual consumer bundle measurements.
5. Establish documentation build and website quality baselines.
6. Review every public API and exported type.
7. Reproduce the previously identified high-priority defects.
8. Update `docs/spec.md` with intended v2 contracts.
9. Update `docs/roadmap.md` and `docs/todo.md`.

Preserve backwards compatibility wherever reasonable.

Use the major release to correct genuinely defective behavior, unsafe
contracts and misleading APIs.

Document every intentional breaking change and its migration path.

Use the recommended behavioral policies below unless authoritative
evidence establishes a better approach. Raise material unresolved product
decisions with me rather than silently inventing new behavior.

---

## 6. Phase 1 — Independent correctness infrastructure

Build deterministic, reusable, independent reference models.

Include:

- Gregorian calendar arithmetic.
- ISO week-date calculations.
- Calendar boundary invariants.
- Timezone transition classification.
- Historical timezone boundary behavior.
- Discrete interval set algebra.
- Naive business-day traversal.
- Instant-based working-time membership.
- Working-time accumulation and addition.
- RFC recurrence expansion.
- Cron expression matching and ordered enumeration.
- Parsing and formatting round trips.
- Epoch conversion precision.
- Relative time rounding.

Requirements:

- Multiple deterministic random seeds.
- Reproducible failure information.
- Minimal regression fixtures for discovered defects.
- Explicitly injected clocks and timezones.
- Independent algorithms rather than copies of production logic.
- Native and polyfilled engine parity.
- Meaningful edge-case and scenario coverage reporting.
- Separate routine CI tests from expensive extended verification.

Include ordinary, adversarial, historical, extreme and invalid inputs.

Exercise transitions across representative zones including:

- UTC
- America/New_York
- America/Los_Angeles
- America/St_Johns
- America/Goose_Bay
- Europe/London
- Europe/Berlin
- Australia/Lord_Howe
- Pacific/Apia
- Pacific/Chatham
- Asia/Kathmandu
- Asia/Almaty
- Africa/Casablanca

Include other historically relevant zones as necessary.

Never allow a known non-termination reproducer to hang the test runner.
Use appropriately bounded isolated execution for such regression tests.

---

## 7. Phase 2 — Critical business-calendar correctness

Primary file: `src/business.ts`

### ST-001 — Holiday year non-termination

`holidaysInYear(Number.MAX_SAFE_INTEGER, calendar)` can enter an infinite
loop when adjacent-year arithmetic stops progressing.

Fix:

- Validate representable calendar years.
- Use bounded offsets rather than unsafe increment loops.
- Handle Temporal minimum and maximum years correctly.
- Audit every similar arithmetic loop throughout the library.

### ST-002 — Working-hours addition can travel backwards

Reproducer:

- Timezone: `America/New_York`.
- Working hours: 02:00–03:15.
- No weekend days.
- Start: `2026-03-07T23:00[America/New_York]`.
- Add 10 working minutes.

Incorrect historical result:

`2025-11-02T01:10-05:00[America/New_York]`

Expected:

`2026-03-08T03:10-04:00[America/New_York]`

Correct the underlying transition-resolution algorithm.

Positive working-time addition must never travel backwards.

### ST-003 — Skipped civil dates

Pacific/Apia skipped 2011-12-30.

Do not manufacture working time for nonexistent civil dates.

### ST-004 — Partial repeated-hour windows

Repeated-hour working windows currently miscount elapsed working time.

Adopt the following invariant:

Working time consists of actual instants whose local civil date is a
business day and whose local wall-clock time belongs to the configured
half-open working window.

A civil working day can therefore contain zero, one or multiple actual
instant intervals.

Use a shared, transition-aware working-interval primitive for:

- `businessHoursBetween`
- `addBusinessHours`
- Working-time subtraction and navigation
- Working-interval iteration

Prove behavior across:

- Spring-forward gaps.
- Fall-back folds.
- Partial repeated windows.
- Entirely skipped windows.
- Non-hour transitions.
- Midnight transitions.
- Skipped civil dates.
- Holidays and observance shifts.
- Zero-duration operations.
- Nanosecond precision.
- Cross-timezone inputs.
- Mixed-calendar inputs.
- Temporal representable extrema.

Previous independent testing found:

- 154 mismatches in 952 elapsed-time scenarios.
- 144 mismatches in 929 working-time addition scenarios.

Reproduce and eliminate these categories of mismatch.

---

## 8. Phase 3 — Calendar and interval correctness

Primary files:

- `src/calendar.ts`
- `src/interval.ts`
- `src/compare.ts`
- `src/timezone.ts`

### Historical calendar boundaries

Historical America/Goose_Bay transitions can cause `endOfDay` to precede
the original input.

Previous testing found 153 historical boundary failures.

Correct day, week, month, quarter and year boundaries.

Investigate historical dates whose local representation is discontinuous.

Guarantee documented containment and ordering semantics.

### Fiscal and non-ISO calendars

Fix Hebrew leap-month fiscal containment failures.

Define the supported fiscal calendar domain explicitly.

Reject unsupported calendar structures consistently rather than returning
incorrect results.

Preserve calendar identity where required.

### Maximum-date interval algebra

Closed intervals ending at `+275760-09-13` currently throw in valid
operations.

Previous testing found 9,520 maximum-date interval failures.

Correct the discrete endpoint representation so valid closed intervals
do not require constructing an unrepresentable Temporal endpoint.

Test both representable extrema for:

- `contains`
- `overlaps`
- `abuts`
- `intersection`
- `union`
- `subtract`
- `merge`
- `gaps`
- `subtractAll`
- `intersectAll`
- `intervalDuration`
- `clampInterval`
- `splitBy`
- Lazy iterators

Use independent discrete-set reference models.

### Zoned iteration

Zoned `eachDay` must not invent nonexistent dates such as
Pacific/Apia 2011-12-30.

Define and verify transition-aware day and hour iteration.

### Additional corrections

- Prevent terminal generator increments from overflowing.
- Preserve calendar identity through interval operations.
- Validate compatible calendars and timezone identities.
- Correct excluded-endpoint clamping semantics.
- Define empty-interval behavior consistently.
- Validate split durations and progress consistently.
- Ensure lazy iteration terminates correctly.
- Verify minimal and maximal valid ranges.

Review `isDST` and transition helpers.

Document that DST classification using offset heuristics is not an
authoritative timezone designation.

Avoid misleading claims about permanent political offset changes.

---

## 9. Phase 4 — Recurrence and cron correctness

Primary files:

- `src/recurrence.ts`
- `src/cron.ts`

### Cron transition semantics

Previous independent testing found 98 mismatches in 1,020 DST scenarios
per implementation.

Correct:

- Gap projection.
- Fold projection.
- Non-hour transitions.
- Midnight transitions.
- Forward and reverse enumeration.
- Actual epoch ordering.
- Duplicate projected instants.
- Inclusive and exclusive query boundaries.
- Bounded-query reject behavior.
- Dense transition-day schedules.
- Historical offset changes.

Avoid arbitrary fixed-hour transition lookback assumptions.

Maintain explicit disambiguation policies.

Ensure `matchesCron`, `nextCronRun`, `previousCronRun` and `cronRunsBetween` have
coherent documented semantics.

### Vixie DOM/DOW semantics

Expression:

`0 0 */2 * MON`

Historical implementation produces 212 executions during 2026.

Expected under Vixie leading-star semantics: 26.

Preserve syntactic wildcard flags rather than inferring unrestricted
fields solely from expanded values.

Verify wildcard, stepped wildcard, range, list, named and explicitly
restricted expressions.

Previous testing found 732 mismatches in 1,825 Vixie comparisons.

### RFC yearly recurrence

YEARLY rules with selectors incorrectly default to the anchor month.

Implement correct supported RFC expansion and limitation behavior.

Test:

- BYMONTH
- BYMONTHDAY
- BYDAY
- Positive and negative month days
- Ordinal weekdays
- Multiple selectors
- Leap days
- INTERVAL
- COUNT
- UNTIL
- WKST
- EXDATE
- DTSTART relationships

Previous testing found 239 mismatches in 510 yearly recurrence
comparisons.

### Additional recurrence defects

- Rejected wall times outside bounded queries must not cause unrelated
  failures.
- Pacific/Apia transitions must not produce duplicate occurrence instants.
- Impossible large-stride schedules must terminate safely.
- Use stride-aware Gregorian reachability checks where applicable.
- Avoid overflowing before proving a schedule unreachable.
- Preserve COUNT-before-EXDATE semantics.
- Define projection deduplication and COUNT interaction explicitly.
- Correct lossy fractional UNTIL serialization.
- Reject unsupported serialization rather than silently losing precision.
- Enforce safe integer constraints and strict grammar.
- Verify forward/reverse query equivalence.
- Verify parse/serialize round trips within the supported subset.

Do not claim full RFC 5545 support unless implemented and independently
verified.

---

## 10. Phase 5 — Parsing, formatting, localization and interop

Primary files:

- `src/parse.ts`
- `src/format.ts`
- `src/relative.ts`
- `src/interop.ts`

### Ambiguous numeric patterns

Historical example:

`format(2026-01-11, "YYYYMD")`

can parse back as November 1 instead of January 11.

Previous exhaustive testing found:

- 18 silently incorrect date results in 2026.
- 130 silently incorrect results for `Hm` clock patterns.

Reject ambiguous numeric layouts with an actionable `RangeError`.

Preserve safely unambiguous fixed-width and separated patterns.

Test exhaustive representative round trips.

### Formatting and calendars

Correct cases where locale calendar extensions disagree with numeric
calendar fields.

Ensure non-ISO calendar formatting is independent of the host timezone.

Define precedence between:

- Input Temporal calendar.
- Locale calendar extensions.
- Explicit formatting options.

Validate using multiple locales, calendars and process `TZ` settings.

### Relative time

- Correct non-ISO plain targets against injected ISO references.
- Avoid unnecessary floating-point precision loss.
- Verify exact rounding around thresholds and negative values.
- Test subsecond and nanosecond boundaries.
- Preserve deterministic clock injection.
- Improve digital duration fallback localization.
- Verify behavior with and without `Intl.DurationFormat`.

### Interop

Explicitly define and test:

- Unix seconds precision.
- Unix milliseconds precision.
- Negative timestamps.
- Fractional values.
- Rounding semantics.
- Floating-point limitations.
- Temporal extrema.
- Invalid Date handling.
- Lossy Date conversions.

Do not promise precision that JavaScript numbers cannot represent.

---

## 11. Phase 6 — Public contracts and type safety

Audit all runtime boundaries, public declarations and return types.

Correct:

- Explicit null values silently accepted as omitted options.
- Invalid option object shapes.
- Unsafe integer values.
- NaN and Infinity.
- Sparse arrays.
- Mutable configuration getters.
- Escaping mutable collections.
- Incomplete modern `ReadonlySet` implementations.
- Forged configuration objects.
- Generic subtype promises that cannot be guaranteed at runtime.
- Mixed Temporal-class arguments.
- Mixed calendar and timezone behavior.
- Missing or misleading error documentation.
- Inconsistent validation order and iterator validation.
- Unexpected native errors leaking through public APIs.

Preserve forgery-resistant immutable factories.

Use behavior-focused negative type tests and consumer compilation tests.

Verify public declarations with:

- TypeScript 6 where supported.
- TypeScript 7.
- NodeNext resolution.
- Bundler resolution.
- Strict compiler options.
- Root and all subpath imports.
- Positive and negative type cases.

Do not accidentally expose internal types or implementation details.

Document intentional v2 type-level breaking changes.

---

## 12. Phase 7 — Performance engineering

Use the performance skill.

Measure before optimizing.

Do not pursue speculative micro-optimizations.

Previously measured concerns:

- Dense cron transition-day next-run:
  approximately 18.74 ms versus 8.38 microseconds on an ordinary day.
- Historical sparse previous recurrence:
  approximately 63.62 ms versus 584 microseconds for the comparison case.

Investigate the algorithms responsible.

Prioritize reducing unnecessary candidate enumeration, repeated Temporal
construction, repeated timezone conversion and reverse traversal.

Preserve correctness before improving speed.

Improve `scripts/bench.mjs`:

- Warmup.
- Repeated samples.
- Median and percentile reporting where appropriate.
- Result consumption and correctness assertions.
- Independent deterministic random inputs.
- Avoid correlated random inputs.
- Separate setup from measurement.
- Explicit runtime and environment information.
- Stable, representative scenarios.
- Native and polyfilled comparisons.
- Ordinary and pathological workloads.
- Machine-readable output when useful.

Improve performance tests:

- Prefer measurable algorithmic invariants.
- Avoid fragile machine-specific timing assertions.
- Detect accidental complexity regressions.
- Include large ranges, lazy early termination and cache behavior.

Measure before-and-after performance and explain meaningful regressions
or improvements.

Do not publish benchmarks that cannot be reproduced.

---

## 13. Phase 8 — Cohesive v2 API expansion

Implement the following recommended features where they provide clear
value beyond native Temporal and fit the established architecture.

Define exact signatures, contracts and tests before implementation.

Do not add redundant aliases merely to increase API count.

### A. Lazy interval partitioning

Add `eachInterval` or an equivalently clear lazy partitioning API.

- Support existing interval families where meaningful.
- Share core logic with `splitBy`.
- Preserve bounds, identity, precision and DST semantics.
- Support early termination without allocating all partitions.

### B. Working interval enumeration

Add `eachWorkingInterval`.

Expose the same reliable working-time model used internally by SLA
operations.

Support clipping to supplied bounds and lazy traversal.

### C. Working-time arithmetic and navigation

Add useful complementary APIs such as:

- `subtractBusinessHours`
- Next working-time navigation
- Previous working-time navigation

Choose consistent final names and semantics.

Share the working-interval implementation.

### D. Strict interchange parsing

Add clearly named standards-specific parsing helpers where native
Temporal parsing is more permissive than the intended interchange format.

Define supported RFC 3339, ISO and RFC 9557 profiles explicitly.

Avoid claiming unsupported standards compliance.

### E. ISO week-date interchange

Add validated ISO week-date conversion and interchange utilities where
they provide value beyond native field access.

Test week-year boundaries and invalid week 53 values exhaustively.

### F. Subsecond precision tokens

Extend formatting and parsing to support useful microsecond and
nanosecond precision.

Define fixed-width token grammar, longest-match behavior, rounding and
truncation explicitly.

Preserve existing millisecond behavior where possible.

### G. Locale-aware week settings

Provide locale-derived week settings using supported Intl capabilities.

Consider:

- First day of week.
- Weekend days.
- Minimum days in first week.

Define unsupported-runtime behavior explicitly.

Do not impose hidden locale defaults on deterministic APIs.

### H. Calendar-aware relative differences

Provide explicit calendar-aware relative-time behavior where elapsed
seconds are insufficient.

Clearly distinguish calendar differences from elapsed durations.

Test leap years, variable month lengths, DST and non-ISO calendars.

### Feature requirements

Every new API requires:

- Clear demonstrated use case.
- Specification.
- Strong public types.
- Runtime validation.
- Complete TSDoc.
- Runnable examples.
- Unit and independent correctness tests.
- Root and appropriate subpath exports.
- Consumer and tree-shaking verification.
- Documentation and migration notes where relevant.

Avoid unnecessary scope expansion.

Defer demand-driven capabilities such as full iCalendar infrastructure,
bundled holiday databases, bundled timezone databases, persistent
scheduler infrastructure, framework adapters and extensive natural
language parsing.

---

## 14. Phase 9 — Coverage and verification quality

Target:

- 100% function coverage.
- At least 98% line coverage.
- At least 90% branch coverage.
- At least 90% meaningful coverage per module.

Measure actual branch and statement coverage using appropriate compatible
instrumentation if Bun does not provide it directly.

Development-only tooling must be justified and isolated from runtime
dependencies.

Do not manipulate coverage numbers with unnecessary exclusions or tests
that simply reproduce implementation logic.

Include:

- Basics.
- Edge cases.
- Invalid input.
- Adversarial inputs.
- Representable extrema.
- Historical timezone transitions.
- Leap years and leap months.
- Deterministic property-based verification.
- Differential testing.
- Metamorphic invariants.
- Positive and negative type testing.
- Stress and performance scenarios.
- Native/polyfill parity.
- Missing Temporal behavior.
- Bounded cache behavior.
- Iterator early termination.

Report actual measured coverage by module.

Investigate and document any genuinely unreachable defensive branches.

Do not claim unmeasured coverage.

---

## 15. Phase 10 — Distribution and consumer verification

Audit `package.json`, build configuration, exports, dist output and npm
package contents.

Verify:

- Pure ESM.
- Zero dependencies.
- Zero peer dependencies.
- No bundled polyfill.
- No top-level await.
- `sideEffects: false`.
- Correct declaration files.
- Correct import extensions.
- Root and all subpath exports.
- No accidental internal exports.
- Correct source and declaration maps.
- No broken map references.
- No unintended package files.
- Correct metadata, license and repository references.

Build a fresh npm tarball.

Install it into isolated temporary consumers outside the repository.

Do not rely exclusively on repository self-references.

Test:

- Node 22 with supported polyfill.
- Node 24 with supported polyfill.
- Node 26 native Temporal.
- Node 26 forced polyfill where supported.
- Bun.
- Strict TypeScript 6 and 7 consumers.
- NodeNext and Bundler resolution.
- Root imports.
- Every subpath import.
- Representative application usage.
- Missing Temporal and setup guidance.

Improve `scripts/smoke-node.mjs` and `scripts/check-size.mjs`.

Add real production bundle verification:

- Single-function root imports.
- Equivalent subpath imports.
- Representative multi-function usage.
- Entire modules.
- Entire root namespace.
- Minified size.
- Gzip size.
- Tree-shaking effectiveness.
- Absence of unused modules.
- Absence of runtime polyfill code.

Maintain separate emitted-size and consumer-bundle budgets.

Use justified budgets based on measured baselines, accounting for new
features.

Run:

- `env bun audit`
- `npx --yes publint`

Resolve actionable issues before release readiness.

---

## 16. Phase 11 — Technical documentation

Review and synchronize:

- `README.md`
- `CHANGELOG.md`
- `docs/spec.md`
- `docs/roadmap.md`
- `docs/todo.md`
- All public TSDoc
- `examples/`
- `docs-site/`

README requirements:

- Clear value proposition.
- Accurate installation instructions.
- Native and polyfilled setup.
- Runtime compatibility matrix.
- Correct TypeScript guidance.
- Root and subpath import examples.
- Complete public module overview.
- Real use cases.
- Accurate bundle information.
- Working documentation links.
- Concise migration guidance.

Correct known issues:

- README `/api/` link currently returns 404.
- Actual generated API overview is `/api/readme/`.
- Homepage 09:00 example currently produces noon.
- Incomplete polyfill setup instructions.
- Misleading TypeScript 5 compatibility advice.
- Stale 11-module metrics.
- Missing exception names in documentation.
- At least 25 public functions lack individual TSDoc examples.
- API overview is insufficiently discoverable.

Provide complete TSDoc for every public function and appropriate exported
types.

Include:

- Description.
- `@param`.
- `@returns`.
- `@throws` with actual exception types.
- Complexity where relevant.
- Runnable `@example`.
- Important edge cases and limitations.

Create a comprehensive v1 → v2 migration guide.

Clearly explain every breaking behavior, replacement and new capability.

Improve `scripts/verify-docs-examples.mjs` to verify:

- README snippets.
- TSDoc snippets.
- MDX snippets.
- Standalone examples.
- Expected outputs and comments where practical.
- Export tables.
- Internal documentation links.
- Relevant native and polyfilled execution.

Use explicit fixtures for snippets requiring context.

Do not silently skip executable examples.

---

## 17. Phase 12 — Documentation website

Review the entire Astro/Starlight/TypeDoc documentation experience.

Preserve the established Stellar Time visual identity and its
relationship to Stellar DS.

Improve where necessary:

- Homepage.
- Information architecture.
- Navigation.
- API discoverability.
- Search.
- Getting started.
- Compatibility guide.
- Migration guide.
- Scheduling guides.
- Working-time examples.
- Interval examples.
- Benchmark presentation.
- Error documentation.
- Mobile responsiveness.
- Keyboard navigation.
- Focus visibility.
- Contrast.
- Semantic structure.
- Code block readability.
- Dark and light themes.
- Reduced motion behavior.

SEO requirements:

- Unique descriptive page titles.
- Meaningful unique descriptions.
- Correct canonical URLs.
- Sitemap.
- robots.txt.
- Appropriate Open Graph metadata.
- Social preview images.
- Accurate structured metadata where appropriate.
- No broken internal links.
- No orphaned public documentation sections.
- Correct API overview navigation.

Add appropriate documentation typechecking and build verification.

Build the website from a clean state.

Start the local production preview server and provide me with the URL
for review.

Use browser verification at representative viewport widths including:

- 360px.
- 390px.
- 768px.
- 1,000px.
- 1,440px.
- Larger desktop layouts.

Verify representative homepage, guide, example and API pages.

Crawl all locally generated documentation routes.

Run Lighthouse against production builds.

Target:

- Performance: 95+
- Accessibility: 100
- Best Practices: 100
- SEO: 100

Investigate actual failures and regressions rather than optimizing
artificially for the score.

Report measured results and outstanding limitations honestly.

Verify the deployed production website again after an approved release
and deployment.

---

## 18. Phase 13 — CI/CD and release engineering

Audit all GitHub Actions workflows.

Preserve:

- npm trusted publishing.
- OIDC.
- Provenance.
- Minimal permissions.
- Pinned `ubuntu-24.04` runners.
- Appropriate runtime matrices.
- Reproducible dependency installation.
- Protected release ordering.

Ensure appropriate CI gates for:

- Formatting.
- Lint.
- Typecheck.
- Build.
- Unit tests.
- Coverage.
- Deterministic regression tests.
- Native Temporal smoke tests.
- Polyfilled smoke tests.
- Extended correctness verification.
- Package contents.
- Isolated package consumers.
- TypeScript consumers.
- Bundle budgets.
- Documentation examples.
- Documentation typecheck.
- Documentation build.
- Internal link validation.
- Relevant website accessibility checks.

Separate expensive extended verification into appropriate CI jobs or
scheduled workflows rather than making every local iteration expensive.

Add post-release verification for:

- Published version.
- npm tarball integrity.
- Provenance.
- Fresh isolated npm installation.
- Root and subpath imports.
- Native and polyfilled consumers.
- Published documentation routes.
- Deployment health.

Do not trigger a real release or deployment during implementation.

---

## 19. Phase 14 — Final independent audit

After implementation, perform a fresh independent engineering review.

Do not assume that passing existing tests means the implementation is
correct.

Review all changes for:

- Correctness.
- Missing edge cases.
- Architectural regressions.
- Unnecessary abstractions.
- Duplicate logic.
- Dead code.
- Public API consistency.
- Naming.
- Type safety.
- Runtime validation.
- Error messages.
- Performance.
- Memory behavior.
- Cache bounds.
- Algorithmic complexity.
- Documentation accuracy.
- Test quality.
- Consumer compatibility.
- Publishing readiness.

Re-run the independent models and multiple deterministic seeds.

Use independent verification subagents where helpful.

Resolve confirmed findings before declaring release readiness.

Perform a final clean build and run the complete repository verification
suite, including:

- `env bun run check`
- `env bun audit`
- `npx --yes publint`
- Extended correctness verification
- Coverage verification
- Benchmark verification
- Real bundle-size verification
- Isolated package consumer tests
- Documentation typecheck and build
- Documentation example verification
- Website route verification
- Browser and Lighthouse verification

Use the actual repository commands and add appropriate missing checks
as part of the implementation.

Do not report checks as passing unless they were executed successfully.

Clearly distinguish local verification, CI-only verification and
post-release verification.

---

## 20. Release preparation

Prepare the repository for version 2.0.0.

Update:

- `package.json`
- Relevant lockfiles
- `CHANGELOG.md`
- `README.md`
- `docs/spec.md`
- `docs/roadmap.md`
- `docs/todo.md`
- Documentation website
- Migration documentation
- Release notes

Use semantic versioning and conventional commits.

Prepare a release-ready change summary including:

- Breaking changes.
- Correctness fixes.
- New APIs.
- Performance improvements.
- Testing improvements.
- Documentation improvements.
- Tooling and CI improvements.
- Migration instructions.
- Known limitations.

Prepare logical, independently reviewable conventional commit groups.

Do not commit or publish automatically.

---

## 21. Final deliverable

When implementation and local verification are complete, provide a
concise but comprehensive engineering report containing:

1. Executive summary.
2. Completed implementation phases.
3. All identified defects and their resolutions.
4. Architectural changes.
5. New public APIs.
6. Breaking changes and migration requirements.
7. Before-and-after test metrics.
8. Before-and-after coverage by module.
9. Independent correctness verification results.
10. Native and polyfilled compatibility results.
11. Before-and-after performance measurements.
12. Before-and-after consumer bundle sizes.
13. Package distribution verification.
14. Documentation and website improvements.
15. Lighthouse results.
16. CI/CD improvements.
17. Remaining risks or limitations.
18. Deferred features and justification.
19. Proposed conventional commit groups.
20. Release readiness assessment.
21. Local documentation preview URL.
22. Recommended next steps requiring my approval.

Do not declare the release complete until all applicable verification
has passed or any remaining blockers have been explicitly identified.

Stop for my review before any commits, pushes, merges, tags, deployments
or publication.

After explicit approval, follow the repository release workflow and
complete the remaining remote CI and post-release verification.

---

## Definition of done

Stellar Time v2.0.0 should be a cohesive, production-grade Temporal
library with:

- Independently verified correctness.
- Reliable historical and modern timezone behavior.
- Correct scheduling and business-time semantics.
- Safe representable-boundary handling.
- Strong public runtime and TypeScript contracts.
- Meaningful, comprehensive test coverage.
- Measured performance.
- Verified tree-shaking and bundle efficiency.
- Zero runtime dependencies.
- Excellent documentation and examples.
- Reliable package distribution.
- A polished, accessible documentation website.
- Sustainable CI/CD.
- Clear migration guidance.
- No known unresolved release-blocking defects.

The goal is engineering excellence, not feature count.

Begin implementation now.
