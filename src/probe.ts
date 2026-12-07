/**
 * Probes whether the current JavaScript runtime provides a complete TC39
 * Stage 4 `Temporal` implementation.
 *
 * Checks for `Temporal.ZonedDateTime.prototype.getTimeZoneTransition` rather
 * than a shallow `typeof Temporal !== "undefined"` check so stale pre-Stage-4
 * shims are accurately rejected, and avoids coupling to
 * `Date.prototype.toTemporalInstant`.
 *
 * @returns `true` if Stage 4 `Temporal` is available on `globalThis`, otherwise `false`.
 * @example
 * ```ts
 * import { hasTemporalSupport } from "stellar-time/probe";
 *
 * if (!hasTemporalSupport()) {
 *     // Load "temporal-polyfill/global" at application startup.
 * }
 * ```
 */
export function hasTemporalSupport(): boolean {
    return (
        typeof globalThis.Temporal?.ZonedDateTime?.prototype
            ?.getTimeZoneTransition === "function"
    );
}

/**
 * Asserts that the current JavaScript runtime provides a complete TC39 Stage 4
 * `Temporal` implementation.
 *
 * @throws {Error} When Stage 4 `Temporal` is missing or incomplete, with
 * actionable instructions to upgrade the runtime or preload
 * `temporal-polyfill/global`.
 * @example
 * ```ts
 * import { assertTemporalSupport } from "stellar-time/probe";
 *
 * assertTemporalSupport();
 * ```
 */
export function assertTemporalSupport(): void {
    if (!hasTemporalSupport()) {
        throw new Error(
            'Stage 4 Temporal API is not available in this runtime. Upgrade to a runtime with native Temporal support (Node 26+, Bun 1.4+, Deno 2.7+, Chrome/Edge 144+, Firefox 139+, Safari 27.3+) or preload `import "temporal-polyfill/global"` (or `node --import temporal-polyfill/global`) at application startup.'
        );
    }
}
