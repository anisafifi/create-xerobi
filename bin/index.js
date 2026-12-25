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
    value: 'nanoid',
    label: 'nanoid',
    hint: 'tiny unique ID generator',
    deps: ['nanoid'],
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

/** Backend: Cloudflare Workers + Hono via create-cloudflare. */
function scaffoldBackend(cwd, dir) {
  const r = run(
    'bun',
    ['create', 'cloudflare@latest', dir, '--framework=hono', '--no-git', '--no-deploy'],
    { cwd },
  )
  return r.status === 0 && existsSync(join(cwd, dir, 'package.json'))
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
 * Static: Astro (minimal) + React integration for Cloudflare Pages.
 * Astro builds to ./dist, which is deployed with `wrangler pages deploy`.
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
  run('bun', ['add', '-d', 'wrangler'], { cwd: appDir })

  writeFileSync(
    join(appDir, 'wrangler.jsonc'),
    JSON.stringify(
      {
        $schema: 'node_modules/wrangler/config-schema.json',
        name: dir,
        compatibility_date: new Date().toISOString().slice(0, 10),
        pages_build_output_dir: './dist',
      },
      null,
      2,
    ) + '\n',
  )
  const pkgPath = join(appDir, 'package.json')
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'))
  pkg.scripts = { ...pkg.scripts, deploy: 'astro build && wrangler pages deploy' }
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n')
  return true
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

/** Give the Worker a unique name (create-cloudflare derives it from the directory name). */
function renameWorker(appDir, from, to) {
  for (const file of ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml']) {
    const path = join(appDir, file)
    if (!existsSync(path)) continue
    const text = readFileSync(path, 'utf-8')
      .replace(`"name": "${from}"`, `"name": "${to}"`)
      .replace(`name = "${from}"`, `name = "${to}"`)
    writeFileSync(path, text)
  }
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

function initGitRepo(dir) {
  const git = (...args) => spawnSync('git', args, { cwd: dir, stdio: 'ignore' }).status === 0
  if (git('init')) {
    git('add', '-A')
    git('commit', '-m', 'Initial commit')
    p.log.success('Git repository initialized')
  } else {
    p.log.warn('git init failed (is git installed?)')
  }
}

async function main() {
  console.log()
  p.intro('create-xerobi — Xerobi Lab project scaffolder')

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
      { value: 'static', label: 'Static frontend', hint: 'Astro on Cloudflare Pages' },
    ],
  })
  if (p.isCancel(type)) return p.cancel('Cancelled.')

  const projectName = await p.text({
    message: 'Project name?',
    placeholder: 'my-project',
    initialValue: process.argv[2] ?? '',
    validate: (value) => {
      if (!value) return 'Project name is required'
      if (!/^[a-z0-9][a-z0-9-_]*$/.test(value)) {
        return 'Use lowercase letters, numbers, - and _ only'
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
          },
        },
        null,
        2,
      ) + '\n',
    )
    writeFileSync(
      join(rootDir, '.gitignore'),
      'node_modules\ndist\n.wrangler\n.output\n.env\n.dev.vars\n',
    )

    p.log.step('Backend: bun create cloudflare@latest (Hono) ...')
    if (!scaffoldBackend(appsDir, 'api')) return p.cancel('Backend scaffolding failed.')
    p.log.step('Frontend: bun create cloudflare@latest (TanStack Start, React Query) ...')
    if (!scaffoldFrontend(appsDir, 'web')) return p.cancel('Frontend scaffolding failed.')

    renameWorker(join(appsDir, 'api'), 'api', `${projectName}-api`)
    renameWorker(join(appsDir, 'web'), 'web', `${projectName}-web`)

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
    if (type === 'backend') {
      createSrcFolders(rootDir)
      installLibraries(rootDir, selected)
    } else {
      installUi(rootDir)
    }
  }

  if (initGit) initGitRepo(rootDir)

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
