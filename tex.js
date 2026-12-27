// {include} of a .tex file: converted to HTML at build time by make4ht (default) or pandoc.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fromHtml } from "hast-util-from-html";
import { CACHE, block, el, readHere, text } from "./common.js";

const SELF = readHere("tex.js");
const COMMON_ENVS = { theorem: "Theorem", lemma: "Lemma", proposition: "Proposition", corollary: "Corollary", definition: "Definition", remark: "Remark", example: "Example" };

function run(cmd, args, opts, hint) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", timeout: 180000, maxBuffer: 1 << 28, ...opts });
  } catch (e) {
    if (e.code === "ENOENT") throw new Error(`${cmd} not found. ${hint}`);
    throw e;
  }
}

// ---------- selecting part of the file (MyST {include} options) ----------
function select(lines, o) {
  let a = 0, b = lines.length;
  if (o.lines) {
    const m = /^(\d+)-(\d+)$/.exec(o.lines);
    if (!m) throw new Error(`bad :lines: "${o.lines}" (expected a-b)`);
    a = Number(m[1]) - 1; b = Number(m[2]);
  }
  if (o["start-after"] !== undefined) {
    const i = lines.findIndex((l, k) => k >= a && l.includes(o["start-after"]));
    if (i < 0) throw new Error(`:start-after: "${o["start-after"]}" not found`);
    a = i + 1;
  }
  if (o["end-before"] !== undefined) {
    const i = lines.findIndex((l, k) => k >= a && l.includes(o["end-before"]));
    if (i < 0) throw new Error(`:end-before: "${o["end-before"]}" not found`);
    b = i;
  }
  return lines.slice(a, b).join("\n");
}

// A fragment without a preamble gets a default one.
function fragmentDocument(body) {
  const defs = Object.entries(COMMON_ENVS)
    .filter(([n]) => body.includes(`\\begin{${n}}`) && !body.includes(`\\newtheorem{${n}}`))
    .map(([n, t]) => `\\newtheorem{${n}}{${t}}`);
  const tikz = /\\begin\{tikz(cd|picture)\}/.test(body) ? "\\usepackage{tikz-cd}\n" : "";
  return `\\documentclass{article}\n\\usepackage{amsmath,amssymb,amsthm}\n${tikz}${defs.join("\n")}\n\\begin{document}\n${body}\n\\end{document}\n`;
}

function buildDocument(src, o) {
  const selecting = o.lines || o["start-after"] !== undefined || o["end-before"] !== undefined;
  const begin = /\\begin\{document\}/.exec(src);
  if (!selecting) return begin ? src : fragmentDocument(src);
  const slice = select(src.split("\n"), o);
  return begin ? `${src.slice(0, begin.index + begin[0].length)}\n${slice}\n\\end{document}\n` : fragmentDocument(slice);
}

// ---------- conversion ----------
function scopeCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
  const out = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(",").map((s) => s.trim()).filter((s) => s && !/^(html|body)\b/.test(s));
    if (sels.length) out.push(`${sels.map((s) => `.wr-tex ${s}`).join(",")}{${m[2]}}`);
  }
  return out.join("\n");
}

function viaMake4ht(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wr-tex-"));
  try {
    fs.writeFileSync(path.join(dir, "doc.tex"), doc);
    try {
      run("make4ht", ["-u", "-f", "html5", "doc.tex", "mathml,svg"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] }, "Install TeX Live (it provides make4ht).");
    } catch (e) {
      if (e.message.includes("not found")) throw e;
      // make4ht exits non-zero on LaTeX errors; the log below explains
    }
    const log = fs.existsSync(path.join(dir, "doc.log")) ? fs.readFileSync(path.join(dir, "doc.log"), "utf8") : "";
    const errors = log.split("\n").filter((l) => l.startsWith("! "));
    if (errors.length || !fs.existsSync(path.join(dir, "doc.html")))
      throw new Error(`LaTeX failed:\n${errors.slice(0, 8).join("\n") || log.slice(-600)}`);
    let html = fs.readFileSync(path.join(dir, "doc.html"), "utf8");
    html = html.slice(html.indexOf("<body")).replace(/^<body[^>]*>/, "").replace(/<\/body>[\s\S]*$/, "");
    html = html.replace(/(<img\b[^>]*\bsrc=)(['"])([^'"]+)\2/g, (whole, pre, q, src) => {
      const f = path.join(dir, src);
      if (!fs.existsSync(f)) return whole;
      const mime = src.endsWith(".svg") ? "image/svg+xml" : src.endsWith(".png") ? "image/png" : "image/jpeg";
      return `${pre}${q}data:${mime};base64,${fs.readFileSync(f).toString("base64")}${q}`;
    });
    const css = fs.existsSync(path.join(dir, "doc.css")) ? fs.readFileSync(path.join(dir, "doc.css"), "utf8") : "";
    return { html, css: scopeCss(css) };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function viaPandoc(doc) {
  const html = run("pandoc", ["-f", "latex", "-t", "html5", "--mathml"], { input: doc }, "Install pandoc.");
  return { html, css: "" };
}

function convert(doc, engine) {
  fs.mkdirSync(CACHE, { recursive: true });
  const key = crypto.createHash("sha1").update(engine + SELF + doc).digest("hex").slice(0, 16);
  const cached = path.join(CACHE, `tex-${key}.json`);
  if (fs.existsSync(cached)) return JSON.parse(fs.readFileSync(cached, "utf8"));
  const out = engine === "pandoc" ? viaPandoc(doc) : viaMake4ht(doc);
  fs.writeFileSync(cached, JSON.stringify(out));
  return out;
}

// ---------- to hast ----------
function clean(node, prefix) {
  if (!node.children) return;
  node.children = node.children.filter((c) => c.type !== "comment");
  for (const c of node.children) {
    if (c.type !== "element") continue;
    // MathML cannot contain an <img>: tex4ht puts rendered diagrams inside <math>; unwrap them.
    if (c.tagName === "math") {
      const img = findImg(c);
      if (img) { node.children[node.children.indexOf(c)] = img; continue; }
    }
    const p = c.properties ?? {};
    if (typeof p.id === "string") p.id = prefix + p.id;
    if (c.tagName === "a" && typeof p.href === "string" && p.href.startsWith("#")) p.href = "#" + prefix + p.href.slice(1);
    clean(c, prefix);
  }
}
function findImg(n) {
  for (const c of n.children ?? []) {
    if (c.type === "element" && c.tagName === "img") return c;
    const f = findImg(c);
    if (f) return f;
  }
  return null;
}

export function texBlock(file, o, n) {
  const engine = o.engine ?? "make4ht";
  if (!["make4ht", "pandoc"].includes(engine)) throw new Error(`:engine: "${engine}" is not supported (make4ht, pandoc)`);
  const doc = buildDocument(fs.readFileSync(file, "utf8"), o);
  const { html, css } = convert(doc, engine);
  const root = fromHtml(html, { fragment: true });
  const wrapper = el("div", { className: ["wr-tex"] }, root.children);
  clean(wrapper, `tex${n}-`);
  if (css) wrapper.children.unshift(el("style", {}, [text(css)]));
  return block(wrapper);
}
