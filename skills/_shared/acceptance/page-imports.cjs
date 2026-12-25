#!/usr/bin/env node
// 印出某幾頁會載入的檔（repo 相對路徑，一行一個），給 shot-check.sh --page 用。
// 用法：node page-imports.cjs <repo 根目錄> <頁面路徑>...
// exit：0＝完整；3＝有 import 解析不到或缺 typescript，結果不能拿來篩（原因印在 stderr）
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const root = fs.realpathSync(process.argv[2]);
const pages = process.argv.slice(3);
const giveUp = (reason) => {
  console.error(reason);
  process.exit(3);
};
const EXTS = ["tsx", "ts", "jsx", "js"];
// App Router 不經 import 就會套在頁面外層或攔在前面的檔
const WRAPPERS = ["layout", "template", "loading", "error", "not-found", "default", "global-error"];
const APP_WIDE = ["middleware", "proxy", "instrumentation", "instrumentation-client"];
const SCRIPT = /\.[cm]?[jt]sx?$/;
const ASSET = /\.(css|scss|sass|less|json|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|md|mdx)$/i;

const seen = new Set();
const cache = new Map();

for (const page of pages) {
  const app = page.split("/").slice(0, 2).join("/");
  const appDir = path.join(root, app);
  let ts;
  try {
    ts = createRequire(path.join(appDir, "package.json"))("typescript");
  } catch {
    giveUp(`${app} 找不到 typescript，先裝依賴`);
  }
  const configPath = path.join(appDir, "tsconfig.json");
  const read = ts.readConfigFile(configPath, ts.sys.readFile);
  if (read.error) giveUp(`讀不到 ${app}/tsconfig.json`);
  const { options } = ts.parseJsonConfigFileContent({ ...read.config, files: [], include: [] }, ts.sys, appDir);

  const queue = [path.join(root, page)];
  const addStem = (dir, stem) => {
    for (const ext of EXTS) {
      const file = path.join(dir, `${stem}.${ext}`);
      if (fs.existsSync(file)) queue.push(file);
    }
  };
  const srcDir = path.join(appDir, "src");
  for (let dir = path.dirname(path.join(root, page)); dir.startsWith(srcDir); dir = path.dirname(dir)) {
    for (const stem of WRAPPERS) addStem(dir, stem);
  }
  for (const dir of [appDir, srcDir]) for (const stem of APP_WIDE) addStem(dir, stem);

  while (queue.length > 0) {
    const file = fs.realpathSync(queue.pop());
    if (seen.has(file)) continue;
    seen.add(file);
    const text = fs.readFileSync(file, "utf8");
    if (/\b(?:import|require)\(\s*(?:[A-Za-z_$]|`[^`]*\$\{)/.test(text)) {
      giveUp(`${path.relative(root, file)} 有路徑要執行時才知道的 import`);
    }
    for (const { fileName: spec } of ts.preProcessFile(text, true, true).importedFiles) {
      const key = `${path.dirname(file)}\0${spec}`;
      if (!cache.has(key)) {
        cache.set(key, ts.resolveModuleName(spec, file, options, ts.sys).resolvedModule?.resolvedFileName);
      }
      const target = cache.get(key);
      if (target === undefined) {
        const local = spec.startsWith(".") || spec.startsWith("@/") || spec.startsWith("@rsc/");
        if (local && !ASSET.test(spec)) giveUp(`${path.relative(root, file)} 的 import 解析不到：${spec}`);
        continue;
      }
      const real = fs.realpathSync(target);
      if (real.startsWith(root + path.sep) && !real.includes("/node_modules/") && SCRIPT.test(real)) queue.push(real);
    }
  }
}

for (const file of [...seen].map((f) => path.relative(root, f)).sort()) console.log(file);
