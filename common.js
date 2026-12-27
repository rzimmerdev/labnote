import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CACHE = path.join(process.cwd(), ".cache", "write-research");
export const readHere = (f) => fs.readFileSync(path.join(HERE, f), "utf8");
// A path in a note: relative to the note's directory, or absolute. URLs are not supported yet.
export const resolvePath = (p, baseDir) => {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) throw new Error(`URL sources are not supported yet: ${p}`);
  return path.resolve(baseDir, p);
};
export const warn = (page, msg) => console.warn(`[write-research] ${page}: ${msg}`);

// hast helpers
export const text = (value) => ({ type: "text", value });
export const el = (tagName, properties = {}, children = []) => ({ type: "element", tagName, properties, children });
export const slugify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-");

// An mdast node that mdast-util-to-hast renders as `element` (children are hast).
export const block = (element) => ({
  type: "wrBlock",
  data: { hName: element.tagName, hProperties: element.properties, hChildren: element.children },
});
// An mdast node rendered as <tag ...> whose children are still mdast.
export const container = (tag, properties, children) => ({
  type: "wrContainer",
  data: { hName: tag, hProperties: properties },
  children,
});
