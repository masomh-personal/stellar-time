const DEFAULT_MAX_CACHE_SIZE = 64;

/**
 * Retrieves a cached entry by key or creates and stores it, evicting the
 * least-recently-used entry when the map reaches `maxSize`.
 *
 * If `create()` throws, no existing entry is evicted.
 */
export function getOrCreateCached<V>(
    cache: Map<string, V>,
    key: string,
    create: () => V,
    maxSize: number = DEFAULT_MAX_CACHE_SIZE
): V {
    const existing = cache.get(key);
    if (existing !== undefined) {
        cache.delete(key);
        cache.set(key, existing);
        return existing;
    }
    const created = create();
    if (cache.size >= maxSize) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
            cache.delete(oldestKey);
        }
    }
    cache.set(key, created);
    return created;
}
