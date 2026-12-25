# create-xerobi

Project scaffolder for Xerobi Lab, built on the Cloudflare CLI (`cf`). It lets you pick extra libraries, which are installed at their **latest** versions.

## Usage

```bash
bun create xerobi my-project
# or
npx create-xerobi my-project
```

Requires [Bun](https://bun.sh) and Node.js 22.19+. Install
[Gitleaks](https://github.com/gitleaks/gitleaks#installing) for the secret-scanning hook.

## What it does

1. Asks what you are building:

   | Option             | Result                                                                      |
   | ------------------ | --------------------------------------------------------------------------- |
   | Backend + Frontend | Bun workspaces monorepo: `apps/api` (Hono) + `apps/web` (TanStack Start)    |
   | Backend            | `cf init` Worker with Hono                                                  |
   | Frontend           | TanStack Start (React, Vite) + TanStack Query + `@xerobi/ui`                |
   | Static frontend    | Astro (minimal) + React + `@xerobi/ui`, set up for Workers with `cf init .` |

   Every app is configured by `cloudflare.config.ts`; `deploy` runs `cf deploy`.
2. Asks for a project name.
3. For Backend and Backend + Frontend, asks which libraries to install (latest versions):
   Drizzle ORM (`drizzle-orm` + `drizzle-kit`), `@hono/zod-openapi` (+ `zod`),
   `@scalar/hono-api-reference`, `@xerobi/idgen`, `zod`, `@hono/zod-validator`.
   `hono` is always installed for backends.
   Backend + Frontend also writes a `bunfig.toml` (isolated installs), because the two apps need
   different `vite` packages. Edit `LIBRARIES` in `bin/index.js` to change the list.
4. Asks whether to initialize git.
5. Scaffolds the project, then for the backend creates
   `src/{libs,modules,middleware,database,utils,types,config,constants}` (with `.gitkeep`).
   Edit `SRC_FOLDERS` in `bin/index.js` to change them.
6. Installs the selected libraries and `git init` (if selected).
7. Adds `@xerobi/dev-setup`, `@biomejs/biome` and `@xerobi/biome`, then runs `xerobi-setup`
   (only with Git) and `xerobi-biome`, formats the project and creates the first commit.

## Development

```bash
git clone <repo>
cd create-xerobi
npm install
npm link
create-xerobi my-test-app
```

## Publishing

Publishing uses npm Trusted Publishing (OIDC) via GitHub Actions
(`.github/workflows/publish.yml`). There is no `NPM_TOKEN` secret.

1. `npm version patch` (or minor / major), then `git push && git push --tags`.
2. Create a GitHub Release for that tag (e.g. `v0.5.0`).
3. The workflow checks the tag matches `package.json`, then runs `npm publish`
   with a short-lived OIDC credential. Provenance is attached automatically.

### One-time setup

On npmjs.com open the package, then Settings, Trusted Publisher, GitHub Actions, and enter:

- Organization or user: `anisafifi`
- Repository: `create-xerobi`
- Workflow filename: `publish.yml`

The `repository.url` in `package.json` must match the GitHub repo. Once publishing works,
you can delete any old `NPM_TOKEN` repo secret and set the package's publishing access to
"Require two-factor authentication and disallow tokens".
