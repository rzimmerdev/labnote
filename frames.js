// "labnote" page frame: one centered reading column, no sidebars. Components placed in `beforeBody`
// (the PDF button, Quartz's dark-mode toggle, ...) form a small toolbar row above the page content.
import { Fragment, h } from "preact";

const css = `
.page[data-frame="labnote"] > #quartz-body {
  grid-template-columns: auto;
  grid-template-rows: auto auto;
  grid-template-areas: "grid-center" "grid-footer";
}
html .page[data-frame="labnote"] > #quartz-body .center.labnote {
  box-sizing: border-box; width: 100%; min-width: 0; max-width: 46rem; margin: 0 auto; padding: 1.5rem 1.25rem 4rem;
}
.labnote-tools { display: flex; justify-content: flex-end; align-items: center; gap: .6rem; min-height: 2rem; }
@media print { .labnote-tools { display: none !important; } }
`;

export const LabnoteFrame = {
  name: "labnote",
  css,
  render({ componentData, beforeBody, pageBody: Content, afterBody, footer }) {
    const all = (list) => list.map((C) => h(C, componentData));
    return h(
      Fragment,
      null,
      h(
        "div",
        { class: "center labnote" },
        beforeBody.length ? h("div", { class: "labnote-tools" }, all(beforeBody)) : null,
        h(Content, componentData),
        afterBody.length ? h("div", { class: "labnote-after" }, all(afterBody)) : null,
      ),
      all(footer),
    );
  },
};
