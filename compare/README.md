# Comparisons

An isolated package: its dependencies never reach the root `package.json` or the published tarball.

```bash
bun run build                      # in the repository root
cd compare && bun install --frozen-lockfile
bun run correctness
bun run speed                      # or: bun speed.mjs
bun run size
bun run charts                     # redraws the docs chart data and README images
```

Results are published on the [benchmarks page](https://stellar-time.hamadeh.dev/guides/benchmarks/).
