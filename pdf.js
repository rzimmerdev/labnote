// Build-time PDF export: after Quartz has written a page, headless Chromium prints it to <slug>.pdf
// (using the page's print stylesheet), so the "PDF" button is a plain download link.
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const CANDIDATES = ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "chrome"];
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff2": "font/woff2", ".woff": "font/woff", ".pdf": "application/pdf",
};

export function findChrome(configured) {
  const names = [configured, process.env.CHROME_BIN, ...CANDIDATES].filter(Boolean);
  for (const n of names) {
    if (n.includes("/")) {
      if (fs.existsSync(n)) return n;
      continue;
    }
    for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
      const p = path.join(dir, n);
      try {
        fs.accessSync(p, fs.constants.X_OK);
        return p;
      } catch {}
    }
  }
  throw new Error(`no Chrome or Chromium found (tried ${names.join(", ")}). Install one, or set the plugin option pdfChrome / the CHROME_BIN variable.`);
}

// Links in the printed page must point at the published site, not at this temporary server, so page links are
// rewritten to absolute URLs under `siteBase`. In-page `#anchor` links and absolute URLs are left alone.
function rewriteLinks(html, pageUrl) {
  const here = new URL(pageUrl);
  const norm = (u) => `${u.origin}${u.pathname.replace(/\/index(\.html)?$/, "/").replace(/\.html$/, "")}`;
  return html
    .replace(/(<a\b[^>]*?\shref=)(["'])(.*?)\2/g, (whole, pre, q, href) => {
      if (!href || (href.startsWith("#") && href !== "#") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return whole;
      try {
        const u = new URL(href, pageUrl);
        // A link back into this same page stays inside the PDF (a jump to the heading), not a link to the website.
        if (u.hash.length > 1 && norm(u) === norm(here)) return `${pre}${q}${u.hash}${q}`;
        return `${pre}${q}${u.href}${q}`;
      } catch {
        return whole;
      }
    })
    .replace(/(<a\b[^>]*?\shref)(?=[\s>])/g, `$1="${pageUrl}"`); // a bare `href` means "this page"
}

// Serves the built site on a free local port, so the page loads like it does for a reader (module scripts do not load from file://).
function serve(root, siteBase) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
      let p = reqPath;
      if (p.endsWith("/")) p += "index.html";
      let f = path.join(root, p);
      if (!f.startsWith(root)) { res.writeHead(403).end(); return; }
      if (!fs.existsSync(f) && fs.existsSync(`${f}.html`)) f += ".html";
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
      const type = MIME[path.extname(f)] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      if (siteBase && path.extname(f) === ".html") {
        const slug = reqPath.replace(/^\//, "").replace(/(^|\/)index\.html$/, "$1").replace(/\.html$/, "");
        res.end(rewriteLinks(fs.readFileSync(f, "utf8"), new URL(slug, siteBase).href));
      } else fs.createReadStream(f).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

// Prints each slug's page to <output>/<slug>.pdf. Returns the written files.
export async function printPdfs(output, slugs, options = {}, siteBase) {
  const chrome = findChrome(options.pdfChrome);
  const root = path.resolve(output);
  if (!siteBase) console.warn("[labnote] no site URL (configuration.baseUrl or the pdfBaseUrl option): links in the PDF will point to the local print server");
  const server = await serve(root, siteBase);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "labnote-chrome-"));
  const written = [];
  try {
    const port = server.address().port;
    for (const slug of slugs) {
      const out = path.join(root, `${slug}.pdf`);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const args = [
        "--headless", "--disable-gpu", "--no-pdf-header-footer", "--virtual-time-budget=5000",
        `--user-data-dir=${profile}`, `--print-to-pdf=${out}`,
        ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []),
        `http://127.0.0.1:${port}/${slug === "index" ? "" : slug}`,
      ];
      try {
        await run(chrome, args, { timeout: 90000 });
      } catch (e) {
        throw new Error(`PDF for "${slug}" failed: ${String(e.stderr || e.message).split("\n").filter((l) => !/dbus|object_proxy/i.test(l)).slice(0, 3).join(" ")}`);
      }
      if (!fs.existsSync(out)) throw new Error(`PDF for "${slug}" was not written`);
      written.push(out);
    }
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return written;
}
