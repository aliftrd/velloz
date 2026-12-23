import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { Decoration, EditorView, MatchDecorator, ViewPlugin, type DecorationSet } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

const varMatcher = new MatchDecorator({
  regexp: /\{\{\s*[^{}\s]+\s*\}\}/g,
  decoration: Decoration.mark({ class: "vz-var-token" }),
});

export const cmVarHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = varMatcher.createDeco(view);
    }
    update(update: Parameters<MatchDecorator["updateDeco"]>[0]) {
      this.decorations = varMatcher.updateDeco(update, this.decorations);
    }
  },
  {
    decorations: (v) => v.decorations,
  },
);

export function createVarAutocomplete(getVarNames: () => string[]): Extension {
  return autocompletion({
    override: [
      (context: CompletionContext) => {
        const before = context.matchBefore(/\{\{[\w$-]*/);
        if (!before) return null;
        const options = getVarNames().map((name) => ({
          label: `{{${name}}}`,
          type: name.startsWith("$") ? "constant" : "variable",
        }));
        return {
          from: before.from,
          options,
        };
      },
    ],
  });
}
