# M1 — Monorepo foundation, toolchain lock, shared libs

**Status:** gate passed · **Date:** 2026-05-18

## Scope delivered

- Official Nest CLI scaffold through Bun (`@nestjs/cli@10.4.9`), monorepo with
  four applications and two libraries.
- Shared `CommonModule` (validated env contract + `/health`) imported by all four
  services, and `libs/contracts` seeded with the transport-agnostic ledger
  interface and money-as-integer-minor-units rules.
- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`,
  `noImplicitOverride`), ESLint with `no-explicit-any` as an **error**, Prettier
  enforced through ESLint.
- Repo hygiene: `.gitignore`, `.dockerignore`, `.editorconfig`, `.env.example`,
  `.bun-version`, `CONTRIBUTING.md`, milestone protocol.
- Predictable build artifact layout: `dist/apps/<app>/src/main.js`.

## Verification (commands run at gate)

| Check | Command | Result |
|---|---|---|
| Formatting | `bun run format` | clean |
| Type check | `bun x tsc -p tsconfig.json --noEmit` | 0 errors |
| Lint | `bun run lint` | 0 errors, 0 warnings |
| Unit tests | `bun run test` | 3 suites / 10 tests passed |
| Build (4 apps) | `bun run build` | all four emitted |
| E2E (4 apps) | `bun run test:e2e` | 4 suites / 4 tests passed |
| Production boot smoke | `node dist/apps/<app>/src/main.js` on ports 3100/3101/3102/3110 | all returned `status=ok` with correct `service` |

## Toolchain decisions and deviations

1. **Nest CLI pinned to 10.4.9.** `@nestjs/cli@11` cannot run on this machine:
   under Bun it fails with `require() async module ... ora`, under Node 22.14 with
   `ERR_REQUIRE_CYCLE_MODULE`. CLI 10.4.9 works on both and matches the
   "All-Nest-10, lowest risk" decision.
2. **`nest new` does not install with Bun** ("Package manager bun is not
   managed"), so `bun install` is run explicitly. Scaffold still comes from the
   official CLI.
3. **`nest g lib` needs `--prefix`**, which CLI 10 does not expose. Rather than
   hand-writing boilerplate, `scripts/generate-lib.ts` temporarily relaxes that
   one schema requirement, invokes the official `library` schematic, and restores
   the schema. Libraries are therefore CLI/schematic generated.
4. **Build output flattened** by setting `outDir` to the repo `dist` and
   `deleteOutDir: false` (plus a `clean` script). Without this, path-aliased libs
   produced `dist/apps/<app>/apps/<app>/src/main.js`. Nest already rewrites
   `@nexapay/*` imports to relative paths, so production `node` boot resolves
   compiled libs without a runtime path hook.
5. **Blocked postinstall:** only `@nestjs/core`'s `opencollective` notice script
   was blocked by Bun. No functional impact; intentionally left untrusted.
6. **Health identity is env-driven** (`SERVICE_NAME`); e2e configs use
   `setupFiles` because `ConfigModule.forRoot` validates at import time.

## Known gaps (intentional)

- `/health` is liveness only; readiness (MySQL/Mongo/Redis/Kafka) lands in M13.
- Layer folders (`domain/application/infrastructure/presentation`) are empty
  placeholders by design; M2 onward fills them.
- No Docker, CI, Helm or Terraform yet (M14–M16).

## Next milestone preview

M2 — Mongo data layer, merchant/user domain, bcrypt hashing port, JWT access
tokens with rotating HttpOnly refresh cookies, Redis-backed session revocation.
