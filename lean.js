import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CACHE, HERE, block, el, readHere, resolvePath, text } from "./common.js";

const LEAN_SCRIPT = readHere("lean_info.lean");
const SCRIPT_PATH = path.join(HERE, "lean_info.lean");

let docs = {}; // module root -> docs base URL, for modules outside Lean core and the Mathlib family
export function configureLean(options) {
  docs = options?.leanDocs ?? {};
}

// ---------- Lake project discovery ----------
// Nearest ancestor directory of `file` that has a lakefile.
export function findLeanRoot(file) {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "lakefile.lean")) || fs.existsSync(path.join(dir, "lakefile.toml"))) return dir;
    if (dir === path.dirname(dir)) return null;
  }
}

const leanPaths = new Map();
function leanPath(root) {
  if (!leanPaths.has(root)) {
    const out = execFileSync("lake", ["env", "printenv", "LEAN_PATH"], { cwd: root, encoding: "utf8" });
    leanPaths.set(root, out.trim().split(":").filter(Boolean));
  }
  return leanPaths.get(root);
}

// Fingerprint of the project build state that the file's imports depend on.
function projectKey(root, src) {
  const rd = (f) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), "utf8") : "");
  const parts = [rd("lean-toolchain"), rd("lake-manifest.json")];
  const dirs = leanPath(root);
  for (const m of src.matchAll(/^import\s+(\S+)/gm)) {
    const rel = m[1].replace(/[«»]/g, "").split(".").join("/") + ".olean";
    const hit = dirs.map((d) => path.join(d, rel)).find((p) => fs.existsSync(p));
    if (hit) {
      const st = fs.statSync(hit);
      parts.push(`${m[1]}:${st.size}:${st.mtimeMs}`);
    } else parts.push(`${m[1]}:missing`);
  }
  return parts.join("\n");
}

// Library links: Lean core -> lean-lang.org, the Mathlib family -> mathlib4_docs,
// anything else -> options.leanDocs[moduleRoot] if configured, otherwise no link.
const CORE_ROOTS = new Set(["Init", "Std", "Lean", "Lake"]);
const MATHLIB_ROOTS = new Set(["Mathlib", "Batteries", "Aesop", "Qq", "ProofWidgets", "Plausible", "ImportGraph", "LeanSearchClient", "Cli"]);
const API = "https://lean-lang.org/doc/api/";
function relink(link) {
  if (!link.startsWith(API)) return link;
  const [mod, name] = link.slice(API.length).replace(/[«»]/g, "").split(".html#");
  const root = mod.split("/")[0];
  if (CORE_ROOTS.has(root)) return link.replace(/[«»]/g, "");
  if (MATHLIB_ROOTS.has(root)) return `https://leanprover-community.github.io/mathlib4_docs/${mod}.html#${name}`;
  return docs[root] ? `${docs[root].replace(/\/$/, "")}/${mod}.html#${name}` : "";
}

// `file` is the path to elaborate. For text that is not a file on disk (inline blocks), pass `inlineSrc`.
export function elaborate(name, { file, inlineSrc, root }) {
  fs.mkdirSync(CACHE, { recursive: true });
  const src = inlineSrc ?? fs.readFileSync(file, "utf8");
  const key = crypto
    .createHash("sha1")
    .update(src + LEAN_SCRIPT + (root ? projectKey(root, src) : "core"))
    .digest("hex")
    .slice(0, 16);
  const cached = path.join(CACHE, `${key}.json`);
  let out;
  if (fs.existsSync(cached)) out = JSON.parse(fs.readFileSync(cached, "utf8"));
  else {
    let target = file;
    if (inlineSrc !== undefined) {
      target = path.join(CACHE, `${key}.lean`);
      fs.writeFileSync(target, src);
    }
    const [cmd, args] = root ? ["lake", ["env", "lean", "--run", SCRIPT_PATH, target]] : ["lean", ["--run", SCRIPT_PATH, target]];
    out = JSON.parse(execFileSync(cmd, args, { cwd: root ?? process.cwd(), encoding: "utf8", maxBuffer: 1 << 28 }));
    fs.writeFileSync(cached, JSON.stringify(out));
  }
  const errors = out.messages.filter((m) => /: error/.test(m));
  if (errors.length) throw new Error(`Lean errors in ${name}:\n${errors.join("\n")}`);
  return { ...out, items: out.items.map((it) => ({ ...it, link: relink(it.link) })) };
}

const KEYWORDS = new Set(
  `def theorem lemma example instance structure inductive class namespace section end open variable
   where match with fun by have show from let in if then else do return deriving abbrev axiom private
   protected partial unsafe noncomputable macro syntax notation import`.split(/\s+/),
);
const LEX =
  /\/--[\s\S]*?-\/|\/-[\s\S]*?-\/|--[^\n]*|"(?:[^"\\\n]|\\.)*"|[\p{L}_][\p{L}\p{N}_.'!?]*|\d+(?:\.\d+)?|\s+|[\s\S]/gu;

// `body` starts at byte offset `base` of the elaborated text. ANCHOR marker lines are dropped.
export function leanCode(body, base, items, caption, shownDeclsOnly = false) {
  const end = base + Buffer.byteLength(body);
  const byStart = new Map();
  for (const it of items) if (it.s >= base && it.e <= end) byStart.set(it.s - base, it);
  // For a slice of a file: a `#decl-` link is only valid if the declaration is inside the slice.
  const shown = new Set([...byStart.values()].filter((it) => it.decl).map((it) => it.name));
  const kids = [];
  const push = (n) => {
    const last = kids[kids.length - 1];
    if (n.type === "text" && last?.type === "text") last.value += n.value;
    else kids.push(n);
  };
  let pos = 0;
  let dropNl = false;
  for (const m of body.matchAll(LEX)) {
    const tok = m[0];
    const it = byStart.get(pos);
    pos += Buffer.byteLength(tok);
    if (/^-- ANCHOR(_END)?:/.test(tok)) {
      const last = kids[kids.length - 1];
      if (last?.type === "text") last.value = last.value.replace(/[ \t]+$/, "");
      dropNl = true;
      continue;
    }
    if (dropNl && /^\s/.test(tok)) {
      dropNl = false;
      const rest = tok.replace(/^[ \t]*\r?\n/, "");
      if (rest) push(text(rest));
      continue;
    }
    dropNl = false;
    let cls = "";
    if (tok.startsWith("--") || tok.startsWith("/-")) cls = "wr-cm";
    else if (tok.startsWith('"')) cls = "wr-st";
    else if (/^\d/.test(tok)) cls = "wr-nu";
    else if (KEYWORDS.has(tok)) cls = "wr-kw";
    if (it && it.e - it.s === Buffer.byteLength(tok) && cls !== "wr-cm") {
      const link = shownDeclsOnly && it.link.startsWith("#decl-") && !shown.has(it.name) ? "" : it.link;
      const props = {
        className: ["wr-h", `wr-${it.kind}`, ...(it.decl ? ["wr-decl"] : []), ...(cls ? [cls] : [])],
        dataK: it.kind, dataN: it.name, dataT: it.type, dataD: it.doc, dataL: link,
      };
      if (it.decl) props.id = `decl-${it.name}`;
      // A name with a target is a real link (so it survives in the PDF and works without the page script); a
      // declaration is not linked to itself.
      if (link && !it.decl) {
        props.href = link;
        if (!link.startsWith("#")) { props.target = "_blank"; props.rel = "noopener noreferrer"; }
        push(el("a", props, [text(tok)]));
      } else push(el("span", props, [text(tok)]));
    } else push(cls ? el("span", { className: [cls] }, [text(tok)]) : text(tok));
  }
  if (kids.at(-1)?.type === "text") kids.at(-1).value = kids.at(-1).value.replace(/\s+$/, "");
  const code = el("div", { className: ["wr-code", "lean"] }, kids);
  return block(
    caption ? el("div", { className: ["wr-src"] }, [el("div", { className: ["wr-src-cap"] }, [text(caption)]), code]) : code,
  );
}

// {lean} with :file: [:anchor: | :lines:]. The whole file is elaborated; only the selection is shown.
// `:file:` is a path relative to the page's directory, or absolute.
export function leanFile(opt, pageDir, cache) {
  const abs = resolvePath(opt.file, pageDir);
  if (!cache.has(abs)) {
    if (!fs.existsSync(abs)) throw new Error(`{lean} :file: not found: ${abs}`);
    cache.set(abs, { src: fs.readFileSync(abs, "utf8"), out: elaborate(opt.file, { file: abs, root: findLeanRoot(abs) }) });
  }
  const { src, out } = cache.get(abs);
  const lines = src.split("\n");
  let a = 0, b = lines.length, caption = opt.file;
  if (opt.anchor) {
    const s = lines.findIndex((l) => l.trim() === `-- ANCHOR: ${opt.anchor}`);
    const e = lines.findIndex((l) => l.trim() === `-- ANCHOR_END: ${opt.anchor}`);
    if (s < 0 || e < s) throw new Error(`anchor "${opt.anchor}" not found in ${opt.file}`);
    a = s + 1; b = e; caption += ` (anchor: ${opt.anchor})`;
  } else if (opt.lines) {
    const m = /^(\d+)-(\d+)$/.exec(opt.lines);
    if (!m) throw new Error(`bad :lines: "${opt.lines}" (expected a-b)`);
    a = Number(m[1]) - 1; b = Number(m[2]); caption += ` (lines ${opt.lines})`;
  }
  const base = Buffer.byteLength(lines.slice(0, a).map((l) => l + "\n").join(""));
  return leanCode(lines.slice(a, b).join("\n"), base, out.items, caption, true);
}
