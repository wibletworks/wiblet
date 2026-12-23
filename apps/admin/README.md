# Admin

React and TypeScript components for Wiblet’s admin, in development for [G1](../../docs/roadmap.md). Private to this workspace. Nothing here is a published package or a deployed screen. The behaviour comes from [Admin and preview editing](../../docs/architecture/24-admin.md).

## Run the checks

From the repository root with Node 24 and pnpm 12.30.1. The install is offline; prepare the pnpm store first if it is empty (see [the storage note](../../internal/persistence/README.md)).

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts
pnpm --filter @wiblet-internal/admin test
```

`tsx` and `esbuild` remove types without checking them. TypeScript and the React type packages are not in the prepared offline store, so **there is no typecheck yet**. `tsconfig.json` records the intended strict settings.

## Dates

[`src/dates.ts`](src/dates.ts) handles calendar dates as `YYYY-MM-DD`, with no time or time zone. `parseDate` accepts what people type (`12 feb`, `12/2/27`, `Fri 12 Feb 2027`) and never guesses past a contradiction: `31 feb` and a weekday that doesn’t match both return a reason to show beside the field. Without a year it picks the one nearest the date being corrected, so `28 dec` typed over 3 January goes back a year. Numeric order is a site choice (`dmy` by default). Month and weekday names are English only for now.
