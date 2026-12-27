import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CACHE, HERE, block, el, readHere, text } from "./common.js";

const PY_RUNNER = readHere("run_python.py");
const PY_KEYWORDS = new Set(
  `and as assert break class continue def del elif else except finally for from global if import in is
   lambda nonlocal not or pass raise return try while with yield None True False`.split(/\s+/),
);
const PY_LEX = /#[^\n]*|"""[\s\S]*?"""|'''[\s\S]*?'''|[rf]?"(?:[^"\\\n]|\\.)*"|[rf]?'(?:[^'\\\n]|\\.)*'|[A-Za-z_]\w*|\d+(?:\.\d+)?|\s+|[\s\S]/g;

// Runs the page's code-cells in order in one session.
export function runPython(name, blocks) {
  fs.mkdirSync(CACHE, { recursive: true });
  const key = crypto.createHash("sha1").update(JSON.stringify(blocks) + PY_RUNNER).digest("hex").slice(0, 16);
  const cached = path.join(CACHE, `py-${key}.json`);
  let out;
  if (fs.existsSync(cached)) out = JSON.parse(fs.readFileSync(cached, "utf8"));
  else {
    out = JSON.parse(
      execFileSync(process.env.PYTHON || "python3", [path.join(HERE, "run_python.py")], {
        input: JSON.stringify(blocks), encoding: "utf8", timeout: 120000, maxBuffer: 1 << 26,
      }),
    );
    fs.writeFileSync(cached, JSON.stringify(out));
  }
  const bad = out.find((o) => o.error);
  if (bad) throw new Error(`Python error in ${name}:\n${bad.error}`);
  return out;
}

export function codeDiv(code, language) {
  const kids = [];
  if (language !== "python") kids.push(text(code));
  else
    for (const m of code.matchAll(PY_LEX)) {
      const t = m[0];
      const cls = t.startsWith("#") ? "wr-cm" : /^[rf]?["']/.test(t) ? "wr-st" : /^\d/.test(t) ? "wr-nu" : PY_KEYWORDS.has(t) ? "wr-kw" : "";
      kids.push(cls ? el("span", { className: [cls] }, [text(t)]) : text(t));
    }
  return el("div", { className: ["wr-code", "py"] }, kids);
}

export function pythonCell(code, output, { hideInput = false, hideOutput = false } = {}) {
  const out = output.stdout.replace(/\s+$/, "") || "(no output)";
  const kids = [];
  if (!hideInput) kids.push(codeDiv(code, "python"));
  if (!hideOutput)
    kids.push(
      el("div", { className: ["wr-out", ...(hideInput ? ["wr-out-solo"] : [])] }, [
        el("div", { className: ["wr-out-label"] }, [text("Output (ran at build time)")]),
        el("div", { className: ["wr-out-text"] }, [text(out)]),
      ]),
    );
  return block(el("div", { className: ["wr-cell"] }, kids));
}
