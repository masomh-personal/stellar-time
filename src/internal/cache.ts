const DEFAULT_MAX_CACHE_SIZE = 64;

/**
 * Retrieves a cached entry by key or creates and stores it, evicting the oldest
 * entry when the map reaches `maxSize`.
 */
export function getOrCreateCached<V>(
    cache: Map<string, V>,
    key: string,
    create: () => V,
    maxSize: number = DEFAULT_MAX_CACHE_SIZE
): V {
    const existing = cache.get(key);
    if (existing !== undefined) {
        return existing;
    }
    if (cache.size >= maxSize) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) {
            cache.delete(oldestKey);
        }
    }
    const created = create();
    cache.set(key, created);
    return created;
}
