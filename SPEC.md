# write-research directive spec

Notes are plain `.md` files. Blocks that go beyond markdown use **MyST directive syntax**, so the same
file means the same thing in Quartz (this plugin) and in mystmd (a matching plugin, later).

## Syntax (a subset of MyST)

```
:::{name} argument          colon fence: body is markdown, parsed as normal
:key: value                 options: consecutive `:key: value` lines directly after the opener
                            a flag option is `:key:` with no value
body…
:::

```{name} argument          backtick fence: body is raw text, never parsed as markdown
:key: value

body…
```
```

- A fence is 3 or more `:` or `` ` ``. A closing fence is the same character, at least as long as the opener.
  A directive inside a colon directive needs a shorter fence than its parent (`::::` contains `:::`).
- Directives inside a plain code fence (`` ``` `` or `~~~`, with a language or none) are not directives.
- Not supported: YAML options (`---` block). A directive must start at column 0 at the top level of the page;
  inside a list or blockquote it is not recognized and stays as plain text.
- **Unknown directive, unknown option, unsupported tag or language: never silent.** The build prints
  `[write-research] <page>: …` and the page shows the directive as a visible "unsupported" block.
- A directive that cannot work (missing required argument or option, bad anchor, Lean error,
  Python exception, unterminated fence) fails the build with the page name.

## `{tab-set}` / `{tab-item}`

Tabs. MyST built-in (`tab-set`, `tab-item`).

````
::::{tab-set}
:::{tab-item} Proof
markdown…
:::
:::{tab-item} Experiments
:selected:
markdown…
:::
::::
````

| | `tab-set` | `tab-item` |
|---|---|---|
| argument | none | tab title (required) |
| options | none | `selected` (flag, default: first item); `sync` is MyST-only and warns here |
| body | only `tab-item` children (anything else is ignored with a warning) | markdown |

- The URL fragment `#<slugified title>` opens that tab. A link to an anchor inside a hidden tab opens the tab.
- Plain viewer: the fence lines are visible text, the content is still readable in order.

## `{code-cell}`

Python run **at build time**. MyST built-in (`code-cell`).

````
```{code-cell} python
:tags: remove-input

print("hello")
```
````

| | |
|---|---|
| argument | language, default `python`. Other languages are shown as plain code with a warning |
| options | `tags`: comma-separated. Supported: `remove-input`, `remove-output`. Others warn |
| body | raw code |

- All `code-cell`s on a page run in document order in **one shared session**, like a notebook.
- The shown output is **stdout only** (MyST/Jupyter also shows the last expression and figures; this does not).
- Results are cached by page code; an exception fails the build with the traceback.
- The working directory is the Quartz project root.
- Plain viewer: a code block with the `{code-cell}` info line.

## `{lean}`

Lean code, elaborated at build time. Hovers give the type, docstring and a link for names, and the goal
before and after for tactics. **Not in MyST**; the MyST version must define this directive.

````
```{lean}
theorem two_add_two : 2 + 2 = 4 := by
  decide
```

```{lean}
:file: lean/Pairs.lean
:anchor: succ
```
````

| | |
|---|---|
| argument | none |
| options | `file`: path to a `.lean` file, relative to the directory of the note or absolute (URLs are not supported yet). `anchor`: name of a `-- ANCHOR: name` … `-- ANCHOR_END: name` region. `lines`: `a-b`, 1-based inclusive. `anchor` and `lines` need `file` and are mutually exclusive |
| body | Lean source when `file` is absent; must be empty when `file` is given |

- Inline `{lean}` blocks on a page are joined in order and elaborated as one file, so later blocks see earlier
  definitions. Only core Lean (`Init`) is available to them.
- A `file` is elaborated as a whole, in its own context, and only the selected region is shown.
  `-- ANCHOR` marker lines are never displayed. `lines` needs no change to the Lean file.
- **Lake projects.** The nearest ancestor directory of the file that has a `lakefile.lean` or `lakefile.toml` is
  the project root. The file is then elaborated with `lake env lean` from that root, with the project's
  toolchain. `import Mathlib` and imports of the project's own modules load from its existing build
  (`.lake/build`); nothing is built. The project must already be built. A file with no Lake project above it
  is elaborated with core Lean.
- The cache key contains the file text, the extractor, and for a Lake project its `lean-toolchain`,
  `lake-manifest.json` and the size and modification time of the `.olean` of each directly imported module.
- Library links: Lean core names link to lean-lang.org, Mathlib family names (Mathlib, Batteries, Aesop, Qq,
  ProofWidgets, Plausible, ImportGraph, LeanSearchClient, Cli) to `leanprover-community.github.io/mathlib4_docs`.
  Names from other modules have no link unless the plugin option `leanDocs` maps their module root to a docs
  base URL: `leanDocs: { generative-flow: https://example.org/docs }`.
- A name declared in the shown block of the same page links to that block (`#decl-<name>`).
- Plain viewer: a code block with the `{lean}` info line (for `file`, an empty block with the options visible).

## `{widget}`

An interactive component. **Not in MyST**; the MyST version maps it to an `{anywidget}`.

````
```{widget} generator
:model: models/moons.json
```
````

| | |
|---|---|
| argument | widget name (required). Supported: `generator` |
| options | `model`: path to the model JSON, relative to the directory of the note or absolute (required for `generator`) |
| body | none |

- `generator`: Sample draws one independent point; Run appends a step every 120 ms, feeding the previous
  point back into the environment. History is kept in `localStorage` under the model's `version`, so it
  survives reloads until the browser clears site data. Clear and Export are included.
- The model file is `{version, layers: [{W, b}…], activation: "tanh", data: [[x, y]…]}`.
- Plain viewer: a code block with the `{widget}` info line.

## `{include}`

A LaTeX file converted to HTML at build time. MyST built-in (`include`); this plugin supports `.tex` only.

````
```{include} tex/fibre.tex
:start-after: % BEGIN swap
:end-before: % END swap
:engine: pandoc
```
````

| | |
|---|---|
| argument | path to a `.tex` file, relative to the directory of the note or absolute (required; URLs are not supported yet) |
| options | `lines`: `a-b`, 1-based inclusive. `start-after` / `end-before`: the first line containing the text; the selection starts after / ends before that line. `engine`: `make4ht` (default) or `pandoc`. `engine` is not a MyST option |
| body | none |

- A whole file with a `\begin{document}` is compiled as is. A selection from such a file is compiled with that file's
  preamble. A file without a preamble (a fragment) gets a default one (`amsmath`, `amssymb`, `amsthm`, `tikz-cd` when used,
  and `\newtheorem` for `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `remark`, `example` when used and not defined).
- `make4ht` (needs TeX Live): numbered theorems, `\label`/`\ref`/`\eqref`, macros, and `tikz`/`tikz-cd` (rendered to SVG and
  embedded). Math is MathML. SVG is inverted in dark mode.
- `pandoc` (needs pandoc): prose and math, macros expanded. `tikz`, cross-reference numbering are not supported.
- A reference to a label outside the selected region shows as `??`, as in LaTeX.
- A LaTeX error fails the build with the `!` lines from the log. Output is cached by the generated document and engine.
- Several includes on a page get distinct ids. The output has its own typography and is not processed by Quartz's
  wikilinks or callouts.
- Plain viewer: a code block with the `{include}` info line.

## Not covered

Admonitions use Obsidian callouts (`> [!note]`) in Quartz. MyST `{note}`, `{figure}`, `{math}`, `{include}` of non-`.tex` files, roles, labels
and cross-references are not implemented in this plugin.
