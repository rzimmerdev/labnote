// labnote: MyST-style directives for Quartz. See SPEC.md.
//   {tab-set}/{tab-item}, {code-cell} (build-time Python), {lean}, {widget}, {include} (.tex)
import fs from "node:fs";
import path from "node:path";
import { block, container, el, readHere, resolvePath, slugify, text, warn } from "./common.js";
import { configureLean, elaborate, leanCode, leanFile } from "./lean.js";
import { codeDiv, pythonCell, runPython } from "./python.js";
import { printPdfs } from "./pdf.js";
import { texBlock } from "./tex.js";
import { MARKER, decodeMarker, scanDirectives } from "./scan.js";

const CSS = readHere("style.css");
const CLIENT = readHere("client.js");

const plain = (n) => (n.children ?? []).map((c) => c.value ?? plain(c)).join("");
const decoded = new WeakMap(); // decode once per node so specs keep their identity
const markerOf = (n) => {
  if (!(n.type === "paragraph" && n.children.length === 1 && n.children[0].type === "text" && MARKER.test(n.children[0].value))) return null;
  if (!decoded.has(n)) decoded.set(n, decodeMarker(n.children[0].value));
  return decoded.get(n);
};
const flag = (v) => v !== undefined;

function checkOptions(page, spec, allowed) {
  for (const k of Object.keys(spec.options ?? {}))
    if (!allowed.includes(k)) warn(page.name, `{${spec.name}}: option :${k}: is not supported and was ignored`);
}

function unsupported(page, spec, children) {
  warn(page.name, `directive {${spec.name}} is not supported`);
  const label = el("div", { className: ["wr-unsupported-label"] }, [text(`Unsupported directive {${spec.name}}${spec.arg ? " " + spec.arg : ""}`)]);
  if (children) return container("div", { className: ["wr-unsupported"] }, [block(label), ...children]);
  return block(el("div", { className: ["wr-unsupported"] }, [label, el("div", { className: ["wr-code"] }, [text(spec.body ?? "")])]));
}

// ---------- raw directives ({lean}, {code-cell}, {widget}) ----------
function buildRaw(page, spec) {
  const o = spec.options ?? {};
  switch (spec.name) {
    case "lean": {
      checkOptions(page, spec, ["file", "anchor", "lines"]);
      if (o.file) {
        if (spec.body) throw new Error(`${page.name}: {lean} with :file: must have an empty body`);
        if (o.anchor && o.lines) throw new Error(`${page.name}: {lean} :anchor: and :lines: are mutually exclusive`);
        return leanFile(o, page.dir, page.files);
      }
      if (o.anchor || o.lines) throw new Error(`${page.name}: {lean} :anchor:/:lines: need :file:`);
      const i = page.leanBlocks.indexOf(spec);
      return leanCode(spec.body, page.leanOffsets[i], page.lean.items);
    }
    case "code-cell": {
      checkOptions(page, spec, ["tags"]);
      const lang = (spec.arg || "python").trim();
      if (lang !== "python") {
        warn(page.name, `{code-cell} language "${lang}" is not executed (only python)`);
        return block(el("div", { className: ["wr-cell"] }, [codeDiv(spec.body, lang)]));
      }
      const tags = (o.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
      for (const t of tags) if (!["remove-input", "remove-output"].includes(t)) warn(page.name, `{code-cell} tag "${t}" is not supported and was ignored`);
      const i = page.cells.indexOf(spec);
      return pythonCell(spec.body, page.py[i], { hideInput: tags.includes("remove-input"), hideOutput: tags.includes("remove-output") });
    }
    case "widget": {
      checkOptions(page, spec, ["model"]);
      const name = (spec.arg ?? "").trim();
      if (name !== "generator") throw new Error(`${page.name}: {widget} "${name}" is not supported (known: generator)`);
      if (!o.model) throw new Error(`${page.name}: {widget} generator needs :model:`);
      const model = JSON.stringify(JSON.parse(fs.readFileSync(resolvePath(o.model, page.dir), "utf8")));
      return block(el("div", { className: ["wr-widget"], dataWidget: name, dataModel: model }, [text("This widget needs JavaScript.")]));
    }
    case "include": {
      checkOptions(page, spec, ["lines", "start-after", "end-before", "engine"]);
      const rel = (spec.arg ?? "").trim();
      if (!rel) throw new Error(`${page.name}: {include} needs a file path`);
      if (!rel.endsWith(".tex")) throw new Error(`${page.name}: {include} supports only .tex files (got ${rel})`);
      const abs = resolvePath(rel, page.dir);
      if (!fs.existsSync(abs)) throw new Error(`${page.name}: {include} file not found: ${abs}`);
      try {
        return texBlock(abs, o, ++page.texCount);
      } catch (e) {
        throw new Error(`${page.name}: {include} ${rel}: ${e.message}`);
      }
    }
    default:
      return unsupported(page, spec);
  }
}

// ---------- container directives ({tab-set}, {tab-item}) ----------
function buildContainer(page, spec, kids) {
  const o = spec.options ?? {};
  if (spec.name === "tab-item") {
    checkOptions(page, spec, ["selected"]);
    if (!spec.arg) throw new Error(`${page.name}: {tab-item} needs a title`);
    return { type: "wrTabItem", title: spec.arg, selected: flag(o.selected), children: kids };
  }
  if (spec.name === "tab-set") {
    checkOptions(page, spec, []);
    const items = kids.filter((k) => k.type === "wrTabItem");
    if (items.length !== kids.length) warn(page.name, "{tab-set} content outside {tab-item} was ignored");
    if (!items.length) throw new Error(`${page.name}: {tab-set} has no {tab-item}`);
    const n = ++page.tabSets;
    const sel = Math.max(0, items.findIndex((t) => t.selected));
    const slug = (t) => slugify(t.title);
    const buttons = items.map((t, i) => ({
      type: "wrTab",
      data: { hName: "button", hProperties: { type: "button", role: "tab", dataTab: slug(t), ariaSelected: String(i === sel) } },
      children: [{ type: "text", value: t.title }],
    }));
    return container("div", { className: ["wr-tabs"] }, [
      container("div", { className: ["wr-tab-bar"], role: "tablist" }, buttons),
      ...items.map((t, i) =>
        container("section", { className: ["wr-tab-panel"], dataTab: slug(t), dataTitle: t.title, id: `tab-${n}-${slug(t)}`, hidden: i !== sel }, t.children),
      ),
    ]);
  }
  return unsupported(page, spec, kids);
}

// ---------- tree transform ----------
function resolve(page, children) {
  const out = [];
  const stack = [{ kids: out }];
  for (const n of children) {
    const m = markerOf(n);
    const top = stack.at(-1);
    if (!m) top.kids.push(n);
    else if (m.kind === "OPEN") stack.push({ spec: m.spec, kids: [] });
    else if (m.kind === "CLOSE") {
      const done = stack.pop();
      stack.at(-1).kids.push(buildContainer(page, done.spec, done.kids));
    } else top.kids.push(buildRaw(page, m.spec));
  }
  return out;
}

function transform(tree, file, ctx) {
  const name = file.data?.slug ?? file.path;
  const raws = tree.children.map(markerOf).filter((m) => m?.kind === "RAW").map((m) => m.spec);
  const leanBlocks = raws.filter((s) => s.name === "lean" && !s.options?.file);
  const cells = raws.filter((s) => s.name === "code-cell" && (s.arg || "python").trim() === "python");
  const leanOffsets = [];
  let off = 0;
  for (const s of leanBlocks) { leanOffsets.push(off); off += Buffer.byteLength(s.body) + 1; }
  const page = {
    name,
    dir: path.dirname(path.resolve(file.path)),
    files: new Map(),
    tabSets: 0,
    texCount: 0,
    leanBlocks,
    leanOffsets,
    lean: leanBlocks.length ? elaborate(name, { inlineSrc: leanBlocks.map((s) => s.body).join("\n") }) : null,
    cells,
    py: cells.length ? runPython(name, cells.map((s) => s.body)) : null,
  };
  tree.children = resolve(page, tree.children);
  for (const n of tree.children) if (n.type === "wrTabItem") warn(name, "{tab-item} outside {tab-set} was ignored");
}

// ---------- PDF export (option `pdf: true`) ----------
// Quartz writes every page before the other emitters run, so the HTML is on disk when this runs.
// While serving, printing is queued in the background so saving a note does not wait for it.
let queue = Promise.resolve();
function pdfEmitter(options) {
  const pagesOf = (content) =>
    content.map(([, file]) => file.data).filter((d) => d.slug && typeof d.filePath === "string" && d.filePath.endsWith(".md")).map((d) => d.slug);
  // Where the published site lives: the pdfBaseUrl option, else Quartz's configuration.baseUrl (a host and path, no scheme).
  const siteBase = (ctx) => {
    const u = options?.pdfBaseUrl ?? ctx.cfg?.configuration?.baseUrl;
    if (!u) return undefined;
    const url = /^https?:\/\//.test(u) ? u : `${/^(localhost|127\.)/.test(u) ? "http" : "https"}://${u}`;
    return url.endsWith("/") ? url : `${url}/`;
  };
  const print = async (ctx, content) => {
    if (!options?.pdf) return [];
    return (await printPdfs(ctx.argv.output, pagesOf(content), options, siteBase(ctx))).map((f) => path.relative(ctx.argv.output, f));
  };
  return {
    async emit(ctx, content) {
      if (!options?.pdf) return [];
      if (!ctx.argv.serve) return print(ctx, content);
      queue = queue.then(() => print(ctx, content)).then((f) => console.log(`[labnote] PDF: ${f.join(", ")}`), (e) => console.error(`[labnote] ${e.message}`));
      return [];
    },
  };
}

export default function LabNote(options) {
  configureLean(options);
  return {
    name: "LabNote",
    textTransform(_ctx, src) {
      return scanDirectives(src);
    },
    markdownPlugins(ctx) {
      return [() => (tree, file) => transform(tree, file, ctx)];
    },
    externalResources() {
      return {
        css: [{ content: CSS, inline: true }],
        js: [{ loadTime: "afterDOMReady", contentType: "inline", script: CLIENT }],
      };
    },
    ...pdfEmitter(options),
  };
}
