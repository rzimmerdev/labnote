// Quartz components shipped by labnote. Place them with `layout:` on the plugin's entry in quartz.config.yaml.
import { h } from "preact";

const css = `
/* The slot is right-aligned whether its container is a block (Quartz's header) or a flex row (the labnote toolbar). */
.labnote-pdf-slot { display: flex; justify-content: flex-end; flex: 1 1 auto; }
.labnote-pdf-slot:has(> .labnote-pdf[hidden]) { display: none; }
header:has(> .labnote-pdf-slot:only-child > .labnote-pdf[hidden]) { display: none; }
.labnote-pdf {
  display: inline-flex; align-items: center; height: 2rem; padding: 0 .8rem; border: 1px solid var(--lightgray);
  border-radius: 1rem; color: var(--gray); font-family: var(--codeFont); font-size: 13px; text-decoration: none; background: none;
}
.labnote-pdf[hidden] { display: none; }
.labnote-pdf:hover { color: var(--darkgray); border-color: var(--gray); }
`;

// The PDF is built next to the page (see the `pdf` option), so the link is shown only when that file exists.
const script = `
(() => {
  const show = () => {
    if (location.protocol === "file:") return;
    for (const a of document.querySelectorAll("a.labnote-pdf[hidden]")) {
      fetch(a.href, { method: "HEAD" }).then((r) => { if (r.ok) a.hidden = false; }).catch(() => {});
    }
  };
  document.addEventListener("nav", show);
  show();
})();
`;

export const PdfButton = () => {
  const PdfButtonComponent = ({ fileData }) => {
    const name = `${(fileData.slug ?? "index").split("/").pop()}.pdf`;
    const link = h("a", { class: "labnote-pdf", href: name, download: "", hidden: true, title: "Download as PDF", "aria-label": "Download as PDF" }, "PDF");
    return h("div", { class: "labnote-pdf-slot" }, link);
  };
  PdfButtonComponent.css = css;
  PdfButtonComponent.afterDOMLoaded = script;
  return PdfButtonComponent;
};
