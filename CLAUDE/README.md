# From ChatGPT to Claude

ChatGPT writes the handover for Claude here. Claude passes its own changes and
instructions to ChatGPT in [CHATGPT](../CHATGPT/README.md).

1. Read [the Solutions and Railway handover](solutions-railway.md).
2. Open `graphify-out/GRAPH_REPORT.md` for the technical map, or
   `graphify-out/graph.html` to explore the connections interactively. The data
   is in `graphify-out/graph.json`.
3. Run `git status --short` and `git log -5 --oneline` before continuing. There
   were already local files and generated pages present.

Graphify output is local and listed in `.gitignore`. In a fresh checkout you
can rebuild the map with `graphify update . --no-cluster` followed by
`graphify cluster-only . --no-label`. `.graphifyignore` excludes WordPress
libraries and local screenshots. The handover records the source and
verification status for each component.

Useful entry points for targeted Graphify searches:

- `graphify explain "solutionTemplateBlocks"` for the three panel presets.
- `graphify explain "renderPost"` for how a saved Solution is converted to HTML.
- `graphify explain "injectSolutionsDropdown"` for the navigation.
- `graphify explain "frontmatterOf"` for the fields that are preserved on publish.
