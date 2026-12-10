// Stages exactly what Databricks Apps needs to RUN the API in .build/app:
//   dist/, db/, app.yaml, package-lock.json, and a package.json without devDependencies or a
//   build script. Databricks Apps runs `npm install` (and `npm run build` if a build script
//   exists) on every deployment; shipping the dev toolchain (Nest CLI, SWC, Vite, Vitest,
//   TypeScript) made that install take 8+ minutes and fail. CI does the same before deploying.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const out = '.build/app';
if (!existsSync('dist/src/main.js')) throw new Error('Run `npm run build` first (dist/src/main.js is missing)');

rmSync(out, { recursive: true, force: true });
for (const path of ['dist', 'db', 'app.yaml', 'package-lock.json']) cpSync(path, `${out}/${path}`, { recursive: true });

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
delete pkg.devDependencies;
pkg.scripts = { start: pkg.scripts.start, migrate: pkg.scripts.migrate };
writeFileSync(`${out}/package.json`, `${JSON.stringify(pkg, null, 2)}\n`);

// Optional: NPM_REGISTRY=https://registry.npmjs.org/ npm run package
// Databricks Apps install npm packages through a Databricks npm proxy by default. Where that proxy
// isn't reachable (npm ETIMEDOUT on npm-proxy.cloud.databricks.com), a project .npmrc pointing at a
// registry the workspace can reach takes precedence. Leave it unset where the default proxy works.
if (process.env.NPM_REGISTRY) {
  writeFileSync(`${out}/.npmrc`, `registry=${process.env.NPM_REGISTRY}\n`);
  console.log(`Wrote ${out}/.npmrc (registry=${process.env.NPM_REGISTRY})`);
}
console.log(`Packaged the app in ${out}`);
