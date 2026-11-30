# Dependency-compatible rebuild of 0.8.0

This archive preserves the latest mailbox workflows, fixed live viewer, queue isolation, operator reset/recovery and optional two-client native mTLS server. External dependency versions match the screenshots supplied on 19 November 2026. Internal workspace versions remain `0.8.0`; the complete declaration inventory is in `config/dependency-versions.json`.

## Changes required by these versions

- All declared Temporal SDK packages use exactly `1.24.0`, including client, worker, workflow, activity, testing, common and proto. The root explicitly declares its worker dependency because the bundler and integration tests import it directly; they no longer rely on hoisting a workspace's dependency.
- TypeScript is `6.0.3`. The viewer's unnecessary `baseUrl` is removed; its explicit `@/*` path mapping remains. No deprecation suppression or unsafe connection casts were added.
- Vite is `8.3.8` with React plugin `6.2.1`.
- Tailwind is `4.3.5`. The additional `@tailwindcss/vite@4.3.5` package is required by the migration and must be available in the internal registry. The stylesheet imports Tailwind, explicitly loads the existing JavaScript theme/animation config, and scopes automatic source discovery to viewer source. Shadows and outline utilities are migrated to preserve their prior meaning. The custom colors, radius values and class-based dark mode remain in the loaded config.
- Autoprefixer stays pinned to the requested `7.2.6` but is not registered in PostCSS. Tailwind 4 supplies prefixing; running the legacy plugin is unnecessary. PostCSS remains `8.5.33` with an empty application plugin configuration.
- Vitest is `5.0.2`; the existing DOM suite continues to use the root config and jsdom `31.0.1`.
- Chokidar is `6.0.0`; the launcher continues importing it as an ES module.
- React/React DOM are `19.3.0`, with matching `@types/react` and `@types/react-dom`. Other screenshot versions are pinned exactly in the manifests and lockfile.

## Node and Windows requirements

Use Node **24.15 or newer on the Node 24 line** (recommended). The declared supported range also permits Node 22.22.2+ on the Node 22 line and Node 26+. The tighter minimum comes from the requested jsdom/Chokidar versions, not Temporal. `@types/node@26.6.6` describes Node 26 APIs; its presence does not install Node itself.

Install from the monorepo root against an approved registry containing the dependencies:

```powershell
npm ci
```

The lockfile was generated against the public npm registry. For an internal registry, configure the root/user `.npmrc` and review locked download URLs according to the registry's documented mapping. Do not commit authentication tokens.

For an offline laptop, prepare dependencies on an approved **Windows machine of matching CPU architecture**, with a compatible Node runtime. Copy all required workspace-local dependency folders as well as the root dependency tree. Linux/WSL `node_modules` is not a Windows runtime bundle: Temporal, SWC, Rolldown and Tailwind may include native platform-specific packages. This source archive does not include `node_modules` or credentials. No network-free Windows installation has been validated here.

## Connecting to the existing server

Copy `.env.example` to `.env` without overwriting an existing configuration, then set the real endpoints:

```dotenv
TEMPORAL_ADDRESS=your-temporal-host:7233
TEMPORAL_NAMESPACE=default
TEMPORAL_UI_URL=http://your-temporal-ui-host:8233
```

```powershell
npm run dev:external
```

`npm run dev:external -- --no-watch` runs without watching. External mode starts the local apps and workers but does not require or launch a local Temporal CLI. The viewer's HTTP access uses the Web UI endpoint independently from SDK TLS credentials. External viewer management is opt-in through `VIEWER_ENABLE_WRITE_ACTIONS`. For native Temporal TLS, use the existing `TEMPORAL_TLS_*` settings. For native certificate-based workflow authorization, see `MTLS_DEMO.md`.

## Verification

See `VALIDATION.md` for checks actually executed on this dependency set and outstanding platform/browser verification. The compiler, lockfile and all workspace manifests must move together; editing version strings alone does not update an existing dependency tree.
