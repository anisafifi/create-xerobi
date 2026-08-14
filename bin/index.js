#!/usr/bin/env node
import * as p from "@clack/prompts";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdirSync, cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = join(__dirname, "..", "templates");

async function main() {
  console.log();
  p.intro("create-xerobi — Xerobi Lab project scaffolder");

  const projectName = await p.text({
    message: "Project name?",
    placeholder: "my-project",
    validate: (value) => {
      if (!value) return "Project name is required";
      if (existsSync(join(process.cwd(), value))) return "Directory already exists";
    },
  });
  if (p.isCancel(projectName)) return p.cancel("Cancelled.");

  const template = await p.select({
    message: "What would you like to build?",
    options: [
      { value: "hono-worker", label: "Cloudflare Worker + Hono API" },
      { value: "react", label: "React App (coming soon)", hint: "not yet implemented" },
      { value: "nextjs", label: "Next.js App (coming soon)", hint: "not yet implemented" },
      { value: "fullstack", label: "Fullstack Worker + React (coming soon)", hint: "not yet implemented" },
    ],
  });
  if (p.isCancel(template)) return p.cancel("Cancelled.");

  if (template !== "hono-worker") {
    p.outro(
      `"${template}" isn't implemented yet in this early release. Track progress at the repo, or try the "Cloudflare Worker + Hono API" template for now.`
    );
    return;
  }

  const useDrizzle = await p.confirm({ message: "Use Drizzle?", initialValue: true });
  if (p.isCancel(useDrizzle)) return p.cancel("Cancelled.");

  const useD1 = await p.confirm({ message: "Use D1?", initialValue: true });
  if (p.isCancel(useD1)) return p.cancel("Cancelled.");

  const useR2 = await p.confirm({ message: "Use R2?", initialValue: false });
  if (p.isCancel(useR2)) return p.cancel("Cancelled.");

  const targetDir = join(process.cwd(), projectName);
  const s = p.spinner();
  s.start("Scaffolding project");

  mkdirSync(targetDir, { recursive: true });
  cpSync(join(TEMPLATES_DIR, "hono-worker"), targetDir, { recursive: true });

  // Patch package.json name
  const pkgPath = join(targetDir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
  pkg.name = projectName;
  if (!useDrizzle) delete pkg.dependencies["drizzle-orm"];
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));

  // Patch wrangler.toml name + bindings
  const wranglerPath = join(targetDir, "wrangler.toml");
  let wrangler = readFileSync(wranglerPath, "utf-8").replace("__PROJECT_NAME__", projectName);
  if (!useD1) {
    wrangler = wrangler.replace(/\n# D1_START[\s\S]*?# D1_END\n/, "\n");
  } else {
    wrangler = wrangler.replace(/# D1_START\n|# D1_END\n/g, "");
  }
  if (!useR2) {
    wrangler = wrangler.replace(/\n# R2_START[\s\S]*?# R2_END\n/, "\n");
  } else {
    wrangler = wrangler.replace(/# R2_START\n|# R2_END\n/g, "");
  }
  writeFileSync(wranglerPath, wrangler);

  s.stop("Project scaffolded");

  let installed = false;
  try {
    execSync("npm install", { cwd: targetDir, stdio: "ignore" });
    installed = true;
  } catch {
    installed = false;
  }

  p.outro(
    [
      `Done! cd ${projectName}`,
      installed ? "Dependencies installed." : "Run npm install to install dependencies.",
      "Run npx wrangler dev to start developing.",
    ].join("\n")
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
