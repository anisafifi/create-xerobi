#!/usr/bin/env node
// Copyright (c) 2026 Xerobi Labs (https://xerobi.com)
// SPDX-License-Identifier: MIT
// Author: Anis Afifi

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import * as p from '@clack/prompts'

/**
 * Optional libraries. Add new entries here and they show up in the prompt.
 * Everything is installed WITHOUT a version, so bun resolves the latest release.
 *  - deps:    runtime dependencies
 *  - devDeps: dev dependencies
 *  - needsHono: also make sure `hono` is installed
 */
const LIBRARIES = [
  {
    value: 'drizzle',
    label: 'Drizzle ORM',
    hint: 'drizzle-orm + drizzle-kit',
    deps: ['drizzle-orm'],
    devDeps: ['drizzle-kit'],
  },
  {
    value: 'zod-openapi',
    label: '@hono/zod-openapi',
    hint: 'OpenAPI routes + validation (adds zod)',
    deps: ['@hono/zod-openapi', 'zod'],
    needsHono: true,
  },
  {
    value: 'scalar',
    label: '@scalar/hono-api-reference',
    hint: 'API reference UI',
    deps: ['@scalar/hono-api-reference'],
    needsHono: true,
  },
  {
    value: 'idgen',
    label: '@xerobi/idgen',
    hint: 'prefixed IDs, UUID, ULID, OTP',
    deps: ['@xerobi/idgen'],
  },
  {
    value: 'zod',
    label: 'zod',
    hint: 'schema validation',
    deps: ['zod'],
  },
  {
    value: 'zod-validator',
    label: '@hono/zod-validator',
    hint: 'zod validator middleware for Hono',
    deps: ['@hono/zod-validator', 'zod'],
    needsHono: true,
  },
]

// Folders created inside src/ (each gets a .gitkeep so git tracks it).
const SRC_FOLDERS = [
  'libs',
  'modules',
  'middleware',
  'database',
  'utils',
  'types',
  'config',
  'constants',
]

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32', ...opts })
}

function hasBun() {
  const r = spawnSync('bun', ['--version'], {
    stdio: 'ignore',
    shell: process.platform === 'win32',
  })
  return r.status === 0
}

const UI_PACKAGE = '@xerobi/ui'

// Cloudflare CLI, pinned to its major version. It replaces create-cloudflare (C3).
const CF = 'cf@1'
const MIN_NODE = [22, 19]

const HONO_ENTRY = `import { env } from 'cloudflare:workers'
import { Hono } from 'hono'

const app = new Hono()

app.get('/', (c) => c.text(\`Hello \${env.WORLD}!\`))

export default app
`

function editPackageJson(appDir, edit) {
  const path = join(appDir, 'package.json')
  const pkg = JSON.parse(readFileSync(path, 'utf-8'))
  edit(pkg)
  writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`)
}

/** Backend: `cf init` creates a plain Worker, then we put Hono on top. */
function scaffoldBackend(cwd, dir) {
  const r = run('bunx', [CF, 'init', dir, '--package-manager', 'bun', '--no-install'], { cwd })
  const appDir = join(cwd, dir)
  if (r.status !== 0 || !existsSync(join(appDir, 'package.json'))) return false

  writeFileSync(join(appDir, 'src', 'index.ts'), HONO_ENTRY)
  // Biome formats and lints; Vite+ keeps the Workers-aware lint and type check.
  editPackageJson(appDir, (pkg) => {
    pkg.scripts.check = 'cf workers types && biome check . && vp check --no-fmt'
    pkg.scripts.format = 'biome check --write .'
    // cf's default passes --no-lint too, which leaves Vite+ with nothing to run.
    pkg.scripts.typecheck = 'cf workers types && vp check --no-fmt'
  })
  return run('bun', ['add', 'hono'], { cwd: appDir }).status === 0
}

/**
 * Frontend: TanStack Start (React + Vite) for Cloudflare Workers with TanStack Query.
 * Calls the TanStack CLI directly (what create-cloudflare does under the hood) so every option is
 * preset and nothing is prompted. Dependencies are installed afterwards by us.
 */
function scaffoldFrontend(cwd, dir) {
  const r = run(
    'bunx',
    [
      '@tanstack/cli@latest',
      'create',
      dir,
      '--framework',
      'react',
      '--build-tool',
      'vite',
      '--deployment',
      'cloudflare',
      '--add-ons',
      'tanstack-query',
      '--no-install',
      '--no-git',
      '-y',
    ],
    { cwd },
  )
  return r.status === 0 && existsSync(join(cwd, dir, 'package.json'))
}

/**
 * Static: Astro (minimal) + React integration, set up for Cloudflare Workers with `cf init .`.
 */
function scaffoldStatic(cwd, dir) {
  const r = run(
    'bun',
    [
      'create',
      'astro@latest',
      dir,
      '--template',
      'minimal',
      '--typescript',
      'strict',
      '--no-install',
      '--no-git',
      '--skip-houston',
      '--yes',
    ],
    { cwd },
  )
  if (r.status !== 0 || !existsSync(join(cwd, dir, 'package.json'))) return false

  const appDir = join(cwd, dir)
  run('bun', ['install'], { cwd: appDir })
  // Adds @astrojs/react, react, react-dom and updates astro.config
  const add = run('bunx', ['astro', 'add', 'react', '--yes'], { cwd: appDir })
  if (add.status !== 0) p.log.warn('`astro add react` failed. Run `bunx astro add react` manually.')
  // Closed stdin keeps cf non-interactive. It adds the adapter, config and deploy script.
  const init = run('bunx', [CF, 'init', '.'], {
    cwd: appDir,
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  return init.status === 0 && existsSync(join(appDir, 'cloudflare.config.ts'))
}

/** Installs the Xerobi design system (and everything else still missing) in an app directory. */
function installUi(appDir) {
  p.log.step(`Installing ${UI_PACKAGE}`)
  const r = run('bun', ['add', UI_PACKAGE], { cwd: appDir })
  if (r.status !== 0)
    p.log.warn(
      `Could not install ${UI_PACKAGE}. Check registry access, then run \`bun add ${UI_PACKAGE}\`.`,
    )
}

/** Set the Worker name in cloudflare.config.ts (templates ship their own default). */
function renameWorker(appDir, name) {
  const path = join(appDir, 'cloudflare.config.ts')
  if (!existsSync(path)) {
    p.log.warn(`No cloudflare.config.ts in ${appDir}; set the Worker name yourself.`)
    return
  }
  const text = readFileSync(path, 'utf-8').replace(/(\bname:\s*)(['"])[^'"]*\2/, `$1$2${name}$2`)
  writeFileSync(path, text)
}

function createSrcFolders(appDir) {
  const srcDir = join(appDir, 'src')
  mkdirSync(srcDir, { recursive: true })
  for (const dir of SRC_FOLDERS) {
    mkdirSync(join(srcDir, dir), { recursive: true })
    writeFileSync(join(srcDir, dir, '.gitkeep'), '')
  }
  p.log.success(`Created src/{${SRC_FOLDERS.join(',')}}`)
}

function installLibraries(appDir, selected) {
  const chosen = LIBRARIES.filter((l) => selected.includes(l.value))
  const deps = new Set(chosen.flatMap((l) => l.deps ?? []))
  const devDeps = new Set(chosen.flatMap((l) => l.devDeps ?? []))

  if (chosen.some((l) => l.needsHono)) {
    const pkg = JSON.parse(readFileSync(join(appDir, 'package.json'), 'utf-8'))
    if (!pkg.dependencies?.hono && !pkg.devDependencies?.hono) deps.add('hono')
  }

  let failed = false
  if (deps.size) {
    p.log.step(`Installing: ${[...deps].join(', ')}`)
    failed ||= run('bun', ['add', ...deps], { cwd: appDir }).status !== 0
  }
  if (devDeps.size) {
    p.log.step(`Installing (dev): ${[...devDeps].join(', ')}`)
    failed ||= run('bun', ['add', '-d', ...devDeps], { cwd: appDir }).status !== 0
  }
  if (failed) p.log.warn('Some packages failed to install. Re-run `bun add <pkg>` manually.')
}

/** Lets Biome parse Tailwind v4, and skips CSS lint rules the templates do not pass. */
function configureCss(rootDir) {
  const path = ['biome.jsonc', 'biome.json']
    .map((name) => join(rootDir, name))
    .find((file) => existsSync(file))
  if (!path) return
  try {
    const config = JSON.parse(readFileSync(path, 'utf-8'))
    // public/ holds static assets copied as they are.
    config.files = { includes: ['**', '!**/public'] }
    config.css = { parser: { tailwindDirectives: true }, linter: { enabled: false } }
    writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`)
  } catch {
    p.log.warn(`Enable css.parser.tailwindDirectives in ${path} yourself.`)
  }
}

/**
 * Installs the Xerobi tooling at the project root, then runs both init commands:
 * xerobi-setup (hooks, commitlint, Gitleaks, GitHub files) and xerobi-biome (config, scripts).
 */
function setupTooling(rootDir, initGit) {
  p.log.step('Installing Xerobi dev tooling ...')
  const add = run('bun', ['add', '-d', '@xerobi/dev-setup', '@biomejs/biome', '@xerobi/biome'], {
    cwd: rootDir,
  })
  if (add.status !== 0) {
    p.log.warn('Could not install the Xerobi dev tooling. Add it manually.')
    return
  }

  const bin = (name, ...args) => run('bun', ['x', '--no-install', name, ...args], { cwd: rootDir })

  // xerobi-setup needs a Git repository. It goes first so only one Biome config is created.
  if (initGit) {
    const setup = bin(
      'xerobi-setup',
      '--yes',
      '--template',
      'javascript',
      '--package-manager',
      'bun',
      '--no-publish',
    )
    if (setup.status !== 0) p.log.warn('xerobi-setup failed. Run `bunx xerobi-setup` manually.')
  } else {
    p.log.warn('Skipped xerobi-setup (no Git). Run `git init && bunx xerobi-setup` later.')
  }

  if (bin('xerobi-biome').status !== 0) p.log.warn('Run `bunx xerobi-biome` manually.')
  configureCss(rootDir)
  bin('biome', 'check', '--write', '.')
}

function commitAll(dir) {
  const git = (...args) => spawnSync('git', args, { cwd: dir, stdio: 'ignore' }).status === 0
  // --no-verify: hooks are for your changes, not the generated baseline.
  if (git('add', '-A') && git('commit', '--no-verify', '-m', 'chore: initial commit')) {
    p.log.success('Created the initial commit')
  } else {
    p.log.warn('Initial commit failed (check your git user.name and user.email).')
  }
}

async function main() {
  console.log()
  p.intro('create-xerobi — Xerobi Lab project scaffolder')

  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < MIN_NODE[0] || (major === MIN_NODE[0] && minor < MIN_NODE[1])) {
    p.cancel(`Node.js ${MIN_NODE.join('.')}+ is required by the Cloudflare CLI.`)
    process.exit(1)
  }

  if (!hasBun()) {
    p.cancel('Bun is required. Install it from https://bun.sh and try again.')
    process.exit(1)
  }

  const type = await p.select({
    message: 'What are you building?',
    options: [
      {
        value: 'fullstack',
        label: 'Backend + Frontend',
        hint: 'monorepo: apps/api (Hono) + apps/web (TanStack Start)',
      },
      { value: 'backend', label: 'Backend', hint: 'Cloudflare Workers + Hono' },
      { value: 'frontend', label: 'Frontend', hint: 'TanStack Start on Cloudflare Workers' },
      { value: 'static', label: 'Static frontend', hint: 'Astro on Cloudflare Workers' },
    ],
  })
  if (p.isCancel(type)) return p.cancel('Cancelled.')

  const projectName = await p.text({
    message: 'Project name?',
    placeholder: 'my-project',
    initialValue: process.argv[2] ?? '',
    validate: (value) => {
      if (!value) return 'Project name is required'
      if (!/^[a-z0-9][a-z0-9-]*$/.test(value)) {
        return 'Use lowercase letters, numbers and - only'
      }
      if (existsSync(join(process.cwd(), value))) return 'Directory already exists'
    },
  })
  if (p.isCancel(projectName)) return p.cancel('Cancelled.')

  let selected = []
  if (type === 'backend' || type === 'fullstack') {
    selected = await p.multiselect({
      message: 'Select backend libraries to install (latest versions)',
      options: LIBRARIES.map(({ value, label, hint }) => ({ value, label, hint })),
      required: false,
    })
    if (p.isCancel(selected)) return p.cancel('Cancelled.')
  }

  const initGit = await p.confirm({ message: 'Initialize a git repository?', initialValue: true })
  if (p.isCancel(initGit)) return p.cancel('Cancelled.')

  const rootDir = resolve(process.cwd(), projectName)

  if (type === 'fullstack') {
    // Bun workspaces monorepo: apps/api (Hono) + apps/web (TanStack Start)
    const appsDir = join(rootDir, 'apps')
    mkdirSync(appsDir, { recursive: true })
    writeFileSync(
      join(rootDir, 'package.json'),
      JSON.stringify(
        {
          name: projectName,
          private: true,
          workspaces: ['apps/*'],
          scripts: {
            'dev:api': 'bun run --cwd apps/api dev',
            'dev:web': 'bun run --cwd apps/web dev',
            'deploy:api': 'bun run --cwd apps/api deploy',
            'deploy:web': 'bun run --cwd apps/web deploy',
            typecheck: "bun run --filter '*' typecheck",
            test: "bun run --filter '*' test",
          },
        },
        null,
        2,
      ) + '\n',
    )
    // api (Vite+) and web (Vite) need different `vite` packages, so do not hoist them.
    writeFileSync(join(rootDir, 'bunfig.toml'), '[install]\nlinker = "isolated"\n')
    writeFileSync(
      join(rootDir, '.gitignore'),
      'node_modules\ndist\n.cloudflare\n.wrangler\n.output\n.env\n.dev.vars\n',
    )

    p.log.step('Backend: cf init + Hono ...')
    if (!scaffoldBackend(appsDir, 'api')) return p.cancel('Backend scaffolding failed.')
    p.log.step('Frontend: TanStack Start, React Query ...')
    if (!scaffoldFrontend(appsDir, 'web')) return p.cancel('Frontend scaffolding failed.')

    renameWorker(join(appsDir, 'api'), `${projectName}-api`)
    renameWorker(join(appsDir, 'web'), `${projectName}-web`)

    // Bun would otherwise satisfy web's `vite` range with the api's Vite+ alias (no `vite` bin).
    editPackageJson(join(appsDir, 'web'), (pkg) => {
      pkg.devDependencies.vite = `npm:vite@${pkg.devDependencies.vite}`
    })

    // One lockfile at the root instead of one per app
    for (const app of readdirSync(appsDir)) {
      for (const lock of ['bun.lock', 'bun.lockb', 'package-lock.json']) {
        rmSync(join(appsDir, app, lock), { force: true })
      }
    }
    p.log.step('Installing workspace dependencies ...')
    run('bun', ['install'], { cwd: rootDir })
    installUi(join(appsDir, 'web'))

    createSrcFolders(join(appsDir, 'api'))
    installLibraries(join(appsDir, 'api'), selected)
  } else {
    const label = {
      backend: 'Hono',
      frontend: 'TanStack Start, React Query',
      static: 'Astro, React',
    }[type]
    p.log.step(`Scaffolding ${type} (${label}) ...`)
    const ok =
      type === 'backend'
        ? scaffoldBackend(process.cwd(), projectName)
        : type === 'frontend'
          ? scaffoldFrontend(process.cwd(), projectName)
          : scaffoldStatic(process.cwd(), projectName)
    if (!ok) {
      p.cancel('Scaffolding did not finish.')
      process.exit(1)
    }
    renameWorker(rootDir, projectName)
    if (type === 'backend') {
      createSrcFolders(rootDir)
      installLibraries(rootDir, selected)
    } else {
      installUi(rootDir)
    }
  }

  // Init before tooling so hooks can be installed; commit once everything is in place.
  const hasGit =
    initGit && spawnSync('git', ['init'], { cwd: rootDir, stdio: 'ignore' }).status === 0
  if (initGit && !hasGit) p.log.warn('git init failed (is git installed?)')
  setupTooling(rootDir, hasGit)
  if (hasGit) commitAll(rootDir)

  const next =
    type === 'fullstack'
      ? 'bun run dev:api   (in one terminal)\nbun run dev:web   (in another)'
      : 'bun run dev'
  p.outro([`Done! cd ${projectName}`, next].join('\n'))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
