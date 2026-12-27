// Text pre-pass: finds MyST-style directives and replaces each fence line with a marker paragraph,
// so Quartz's own markdown parser sees the markdown bodies exactly as written.
//   colon directive  -> OPEN marker ... body (normal markdown) ... CLOSE marker
//   backtick directive -> one RAW marker carrying the raw body
const OPEN_COLON = /^(:{3,})\{([\w-]+)\}[ \t]*(.*?)[ \t]*$/;
const CLOSE_COLON = /^(:{3,})[ \t]*$/;
const OPEN_TICK = /^(`{3,})\{([\w-]+)\}[ \t]*(.*?)[ \t]*$/;
const PLAIN_FENCE = /^(`{3,}|~{3,})(?!\{)/;
const OPTION = /^:([\w-]+):[ \t]*(.*?)[ \t]*$/;

const hex = (o) => Buffer.from(JSON.stringify(o)).toString("hex");
export const MARKER = /^@@WR:(OPEN|CLOSE|RAW)(?::([0-9a-f]+))?@@$/;
const marker = (kind, spec) => `\n@@WR:${kind}${spec ? ":" + hex(spec) : ""}@@\n`;

export function decodeMarker(raw) {
  const m = MARKER.exec(raw);
  return m && { kind: m[1], spec: m[2] ? JSON.parse(Buffer.from(m[2], "hex").toString()) : null };
}

function takeOptions(lines, i) {
  const options = {};
  while (i < lines.length && OPTION.test(lines[i])) {
    const [, k, v] = OPTION.exec(lines[i]);
    options[k] = v;
    i++;
  }
  return { options, next: i };
}

export function scanDirectives(src) {
  const lines = src.split("\n");
  const out = [];
  const stack = []; // open colon directives: { len, name }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = OPEN_TICK.exec(line))) {
      const [, fence, name, arg] = m;
      const { options, next } = takeOptions(lines, i + 1);
      let j = next;
      while (j < lines.length && !(new RegExp(`^\`{${fence.length},}[ \\t]*$`).test(lines[j]))) j++;
      if (j >= lines.length) throw new Error(`unterminated \`\`\`{${name}} fence (line ${i + 1})`);
      let body = lines.slice(next, j);
      while (body.length && body[0].trim() === "") body.shift();
      out.push(marker("RAW", { name, arg, options, body: body.join("\n").replace(/\s+$/, "") }));
      i = j;
    } else if ((m = PLAIN_FENCE.exec(line))) {
      out.push(line);
      const close = new RegExp(`^${m[1][0] === "~" ? "~" : "\`"}{${m[1].length},}[ \\t]*$`);
      let j = i + 1;
      while (j < lines.length && !close.test(lines[j])) out.push(lines[j++]);
      if (j < lines.length) out.push(lines[j]);
      i = j;
    } else if ((m = OPEN_COLON.exec(line))) {
      const [, fence, name, arg] = m;
      const { options, next } = takeOptions(lines, i + 1);
      stack.push({ len: fence.length, name, line: i + 1 });
      out.push(marker("OPEN", { name, arg, options }));
      i = next - 1;
    } else if (stack.length && (m = CLOSE_COLON.exec(line)) && m[1].length >= stack.at(-1).len) {
      stack.pop();
      out.push(marker("CLOSE"));
    } else out.push(line);
  }
  if (stack.length) throw new Error(`unterminated :::{${stack.at(-1).name}} fence (line ${stack.at(-1).line})`);
  return out.join("\n");
}
