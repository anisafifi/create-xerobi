# create-xerobi

Project scaffolder for Xerobi Lab. It wraps `bun create cloudflare@latest` and
lets you pick extra libraries, which are installed at their **latest** versions.

## Usage

```bash
bun create xerobi my-project
# or
npx create-xerobi my-project
```

Requires [Bun](https://bun.sh) on your PATH.

## What it does

1. Asks what you are building:

   | Option | Result |
   | --- | --- |
   | Backend + Frontend | Bun workspaces monorepo: `apps/api` (Hono) + `apps/web` (TanStack Start) |
   | Backend | `bun create cloudflare@latest <name> --framework=hono` (Workers) |
   | Frontend | TanStack Start (React, Vite, Cloudflare deployment) + TanStack Query + `@xerobi/ui` |
   | Static frontend | Astro (minimal) + `@astrojs/react` + `@xerobi/ui`, deployed to Cloudflare Pages |

   The frontend runs `bunx @tanstack/cli@latest create <name> --framework react --build-tool vite
   --deployment cloudflare --add-ons tanstack-query --no-install --no-git -y`, so nothing is prompted.
   The static option runs `bun create astro@latest` non-interactively, then `astro add react`, and
   adds `wrangler` plus a `wrangler.jsonc` (`pages_build_output_dir: ./dist`) and a `deploy` script.
2. Asks for a project name.
3. For Backend and Backend + Frontend, asks which libraries to install (latest versions):
   Drizzle ORM (`drizzle-orm` + `drizzle-kit`), `@hono/zod-openapi` (+ `zod`),
   `@scalar/hono-api-reference`, `nanoid`, `zod`, `@hono/zod-validator`.
   `hono` is added automatically if a Hono library needs it. Edit `LIBRARIES` in `bin/index.js` to change the list.
4. Asks whether to initialize git.
5. Scaffolds the project, then for the backend creates
   `src/{libs,modules,middleware,database,utils,types,config,constants}` (with `.gitkeep`).
   Edit `SRC_FOLDERS` in `bin/index.js` to change them.
6. Installs the selected libraries, then runs `git init` and a first commit (if selected).

## Development

```bash
git clone <repo>
cd create-xerobi
npm install
npm link
create-xerobi my-test-app
```

## Publishing

Automated via GitHub Actions (`.github/workflows/publish.yml`).

1. `npm version patch` (or minor / major), then `git push && git push --tags`.
2. Create a GitHub Release for that tag (e.g. `v0.2.0`).
3. The workflow checks the tag matches `package.json` and publishes to npm.

One-time setup: add an npm Automation token as the repo secret `NPM_TOKEN`.
