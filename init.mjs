#!/usr/bin/env node
// Create a minimal single-document Quartz project: one page, no sidebars, no site title.
//   node init.mjs <dir> [title] --quartz <path to an existing Quartz v5 project>
// The new project is a copy of that Quartz project (its Quartz sources and node_modules, not its content),
// with this plugin folder linked in so plugin updates apply to every project made this way.
// `--quartz` can also be given as the QUARTZ_TEMPLATE environment variable.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

const args = process.argv.slice(2);
const q = args.indexOf("--quartz");
const quartzArg = q >= 0 ? args.splice(q, 2)[1] : process.env.QUARTZ_TEMPLATE;
const [dirArg, ...titleParts] = args;
if (!dirArg || !quartzArg) {
  console.error("usage: node init.mjs <dir> [title] --quartz <path to a Quartz v5 project>");
  process.exit(2);
}
const title = titleParts.join(" ") || path.basename(path.resolve(dirArg));
const template = path.resolve(quartzArg);
const pluginDir = path.dirname(fileURLToPath(import.meta.url));
for (const f of ["quartz.config.yaml", "quartz", "node_modules"])
  if (!fs.existsSync(path.join(template, f))) {
    console.error(`${template} is not a Quartz v5 project (missing ${f})`);
    process.exit(2);
  }
const dest = path.resolve(dirArg);
if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
  console.error(`${dest} exists and is not empty`);
  process.exit(1);
}
fs.mkdirSync(dest, { recursive: true });

// 1. Quartz sources and dependencies. node_modules is a copy-on-write copy where the filesystem allows it.
const skip = new Set([
  ".git", ".github", ".gitmodules", ".cache", ".quartz", "content", "plugins", "public", "node_modules", "docs",
  "tools", "local.sh", "build.sh", "submodule.sh", // specific to the wiki this template came from
]);
for (const name of fs.readdirSync(template)) {
  if (!skip.has(name)) fs.cpSync(path.join(template, name), path.join(dest, name), { recursive: true, verbatimSymlinks: true });
}
execFileSync("cp", ["-a", "--reflink=auto", path.join(template, "node_modules"), path.join(dest, "node_modules")]);

// 2. The plugin, linked (not copied).
fs.mkdirSync(path.join(dest, "plugins"));
fs.symlinkSync(pluginDir, path.join(dest, "plugins", "labnote"), "dir");

// 3. Configuration: the "labnote" page frame (one centered column, no sidebars) with a toolbar row above the page
//    (`beforeBody`) holding the PDF button and Quartz's own dark-mode toggle. Components the frame never shows are off.
const config = YAML.parse(fs.readFileSync(path.join(template, "quartz.config.yaml"), "utf8"));
config.configuration.pageTitle = title;
const unused = [
  "explorer", "search", "graph", "backlinks", "breadcrumbs", "reader-mode", "page-title",
  "content-meta", "spacer", "tag-list", "table-of-contents", "article-title", "folder-page", "tag-page", "content-index",
].map((n) => `@quartz-community/${n}`);
for (const p of config.plugins) if (unused.includes(p.source)) p.enabled = false;
// note-properties also strips the frontmatter from the page, so it stays on; only its toolbar box is dropped.
delete config.plugins.find((p) => p.source === "@quartz-community/note-properties").layout;

const darkmode = config.plugins.find((p) => p.source === "@quartz-community/darkmode");
darkmode.enabled = true;
darkmode.layout = { position: "beforeBody", priority: 20 };

// Fonts: a Charter-based serif and the system monospace, nothing loaded from Google.
const serif = '"Charter", "Iowan Old Style", "Palatino Linotype", Georgia, serif';
const mono = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';
config.configuration.theme.fontOrigin = "local";
const fonts = config.plugins.find((p) => p.source === "@quartz-community/quartz-fonts");
fonts.enabled = true;
fonts.options = { fontOrigin: "local", body: serif, header: serif, code: mono };

// This plugin: PDF export at build time (headless Chromium prints each page) and its download button in the toolbar.
const plugin = config.plugins.find((p) => /\/plugins\/(write-research|labnote)$/.test(String(p.source)));
plugin.source = "./plugins/labnote";
plugin.options = { ...plugin.options, pdf: true };
plugin.layout = { position: "beforeBody", priority: 10 };
config.layout.byPageType.content = { template: "labnote" };
fs.writeFileSync(path.join(dest, "quartz.config.yaml"), YAML.stringify(config));

// 4. Content and housekeeping.
fs.mkdirSync(path.join(dest, "content"));
fs.writeFileSync(
  path.join(dest, "content", "index.md"),
  `---\ntitle: "${title}"\n---\n\n# ${title}\n\nWrite here. Math works: $e^{i\\pi} + 1 = 0$.\n`,
);
fs.writeFileSync(path.join(dest, ".gitignore"), "public\n.cache\n.quartz\nnode_modules\n");
execFileSync("npm", ["run", "install-plugins"], { cwd: dest, stdio: "ignore" });

console.log(`Created ${dest}\n\n  cd ${dest}\n  npx quartz build --serve      # live preview at http://localhost:8080\n  npx quartz build -o public    # static site`);
