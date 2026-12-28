import { useEffect, useRef } from "react";
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import {
  Compartment,
  EditorState,
  RangeSetBuilder,
  Text,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { VarSuggestion } from "../../types/velloz";

export type CodeEditorLanguage = "json" | "javascript" | "text";

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: CodeEditorLanguage;
  placeholder?: string;
  ariaLabel?: string;
  readOnly?: boolean;
  minHeight?: string;
  className?: string;
}

const VAR_REGEX = /\{\{\s*([^{}\s]+)\s*\}\}/g;

const vellozHighlightStyle = HighlightStyle.define([
  { tag: [tags.propertyName, tags.attributeName], color: "var(--vz-syn-key)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--vz-syn-string)" },
  { tag: [tags.number, tags.integer, tags.float], color: "var(--vz-syn-number)" },
  { tag: [tags.bool, tags.keyword, tags.operatorKeyword, tags.controlKeyword], color: "var(--vz-syn-bool)", fontWeight: "600" },
  { tag: [tags.null, tags.atom, tags.regexp], color: "var(--vz-syn-null)" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: "var(--vz-syn-func)" },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: "var(--vz-syn-comment)", fontStyle: "italic" },
  { tag: [tags.punctuation, tags.brace, tags.squareBracket, tags.paren, tags.separator], color: "var(--vz-syn-punct)" },
]);

function buildVarDecorations(
  view: EditorView,
  getVars: () => VarSuggestion[],
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const resolvedSet = new Set(getVars().map((v) => v.key));

  for (const { from, to } of view.visibleRanges) {
    const slice = view.state.doc.sliceString(from, to);
    VAR_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = VAR_REGEX.exec(slice)) !== null) {
      const start = from + match.index;
      const end = start + match[0].length;
      const key = match[1];
      const cls = resolvedSet.has(key) ? "vz-cm-var" : "vz-cm-var-missing";
      builder.add(start, end, Decoration.mark({ class: cls }));
    }
  }
  return builder.finish();
}

function createVarHighlightPlugin(getVars: () => VarSuggestion[]) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildVarDecorations(view, getVars);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildVarDecorations(update.view, getVars);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}

function createVarHoverTooltip(getVars: () => VarSuggestion[]) {
  return hoverTooltip((view, pos) => {
    const line = view.state.doc.lineAt(pos);
    const offset = pos - line.from;
    VAR_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = VAR_REGEX.exec(line.text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (offset >= start && offset <= end) {
        const key = match[1];
        const found = getVars().find((v) => v.key === key);
        return {
          pos: line.from + start,
          end: line.from + end,
          above: true,
          create() {
            const dom = document.createElement("div");
            dom.className = "vz-cm-tooltip";
            const scope = document.createElement("span");
            scope.className = "vz-cm-tooltip-scope";
            scope.textContent = found ? found.scope : "UNRESOLVED";
            const name = document.createElement("strong");
            name.textContent = ` {{${key}}} `;
            const val = document.createElement("span");
            val.className = "vz-cm-tooltip-val";
            val.textContent = found
              ? found.secret
                ? "••••••••"
                : found.value || "(empty)"
              : "Not defined in active scope";
            dom.append(scope, name, val);
            return { dom };
          },
        };
      }
    }
    return null;
  });
}

function createVarCompletion(getVars: () => VarSuggestion[]) {
  return (context: CompletionContext): CompletionResult | null => {
    const before = context.matchBefore(/\{\{\s*[a-zA-Z0-9_$-]*/);
    if (!before) return null;
    const vars = getVars();
    if (!vars.length) return null;
    return {
      from: before.from,
      options: vars.map((v) => ({
        label: `{{${v.key}}}`,
        apply: `{{${v.key}}}`,
        detail: v.scope,
        info: v.secret ? "Secret variable (masked)" : v.value || "(empty)",
        type: "variable",
      })),
      validFor: /^\{\{\s*[a-zA-Z0-9_$-]*\}?\}?$/,
    };
  };
}

const VZ_TOP_COMPLETIONS: Completion[] = [
  {
    label: "vz.response.json()",
    apply: "vz.response.json()",
    detail: "response",
    info: "Parse the response body as JSON",
    type: "method",
  },
  {
    label: "vz.response.text()",
    apply: "vz.response.text()",
    detail: "response",
    info: "Get the raw response body string",
    type: "method",
  },
  {
    label: "vz.response.code",
    apply: "vz.response.code",
    detail: "number",
    info: "HTTP status code (e.g. 200)",
    type: "property",
  },
  {
    label: "vz.response.responseTime",
    apply: "vz.response.responseTime",
    detail: "number",
    info: "Total response time in milliseconds",
    type: "property",
  },
  {
    label: "vz.environment.set()",
    apply: "vz.environment.set('key', 'value');",
    detail: "env",
    info: "Set a variable in the active environment",
    type: "method",
  },
  {
    label: "vz.environment.get()",
    apply: "vz.environment.get('key')",
    detail: "env",
    info: "Get a variable from the active environment",
    type: "method",
  },
  {
    label: "vz.environment.unset()",
    apply: "vz.environment.unset('key');",
    detail: "env",
    info: "Remove a variable from the active environment",
    type: "method",
  },
  {
    label: "vz.globals.set()",
    apply: "vz.globals.set('key', 'value');",
    detail: "globals",
    info: "Set a global variable",
    type: "method",
  },
  {
    label: "vz.globals.get()",
    apply: "vz.globals.get('key')",
    detail: "globals",
    info: "Get a global variable",
    type: "method",
  },
  {
    label: "vz.variables.get()",
    apply: "vz.variables.get('key')",
    detail: "scoped",
    info: "Resolve a variable across all active scopes",
    type: "method",
  },
  {
    label: "vz.collectionVariables.set()",
    apply: "vz.collectionVariables.set('key', 'value');",
    detail: "collection",
    info: "Set a collection variable",
    type: "method",
  },
  {
    label: "vz.test(...) — Status is 200",
    apply: "vz.test('Status code is 200', () => {\n  vz.expect(vz.response.code).to.eql(200);\n});",
    detail: "snippet",
    info: "Assert HTTP status code equals 200",
    type: "function",
  },
  {
    label: "vz.test(...) — Response < 2s",
    apply:
      "vz.test('Response time is under 2000ms', () => {\n  vz.expect(vz.response.responseTime).to.be.below(2000);\n});",
    detail: "snippet",
    info: "Assert response latency is below 2000ms",
    type: "function",
  },
  {
    label: "vz.expect()",
    apply: "vz.expect(actual).to.eql(expected);",
    detail: "assertion",
    info: "Chai-style expectation assertion",
    type: "function",
  },
  {
    label: "vz.visualizer.set()",
    apply: "vz.visualizer.set('<div>{{data}}</div>', { data: vz.response.json() });",
    detail: "visualizer",
    info: "Render custom HTML in the Visualizer tab",
    type: "method",
  },
  {
    label: "vz.request",
    apply: "vz.request",
    detail: "object",
    info: "Inspect current request url, method, headers, and body",
    type: "property",
  },
  {
    label: "vz.info",
    apply: "vz.info",
    detail: "object",
    info: "Current request metadata (requestName, eventName, iteration)",
    type: "property",
  },
  {
    label: "vz — Extract Token snippet",
    apply:
      "const body = vz.response.json();\nvz.environment.set('token', body.data?.token ?? body.token ?? '');",
    detail: "snippet",
    info: "Extract token from JSON response into active environment",
    type: "function",
  },
];

const VZ_SCOPE_METHODS: Completion[] = [
  { label: "get", apply: "get('key')", detail: "method", info: "Read variable value", type: "method" },
  { label: "set", apply: "set('key', value);", detail: "method", info: "Write variable value", type: "method" },
  { label: "unset", apply: "unset('key');", detail: "method", info: "Delete variable", type: "method" },
  { label: "has", apply: "has('key')", detail: "method", info: "Check if variable exists", type: "method" },
  { label: "toObject", apply: "toObject()", detail: "method", info: "Return all scope vars as object", type: "method" },
];

const VZ_RESPONSE_PROPS: Completion[] = [
  { label: "json", apply: "json()", detail: "method", info: "Parse response body as JSON", type: "method" },
  { label: "text", apply: "text()", detail: "method", info: "Raw response body text", type: "method" },
  { label: "code", apply: "code", detail: "number", info: "HTTP status code", type: "property" },
  { label: "status", apply: "status", detail: "string", info: "HTTP status text", type: "property" },
  { label: "responseTime", apply: "responseTime", detail: "number", info: "Latency in ms", type: "property" },
  { label: "headers", apply: "headers", detail: "object", info: "Response headers map", type: "property" },
  { label: "to.have.status", apply: "to.have.status(200);", detail: "assertion", info: "Assert status code", type: "method" },
];

const CONSOLE_METHODS: Completion[] = [
  { label: "log", apply: "log(vz.response.json());", detail: "method", info: "Log to Velloz Console", type: "method" },
  { label: "info", apply: "info('');", detail: "method", info: "Log info message", type: "method" },
  { label: "warn", apply: "warn('');", detail: "method", info: "Log warning message", type: "method" },
  { label: "error", apply: "error('');", detail: "method", info: "Log error message", type: "method" },
];

function createVzScriptCompletion(getLanguage: () => CodeEditorLanguage) {
  return (context: CompletionContext): CompletionResult | null => {
    if (getLanguage() !== "javascript") return null;

    // 1. Sub-namespace: vz.response.<...>
    const respMatch = context.matchBefore(/\b(?:vz|pm)\.response\.[\w.]*/);
    if (respMatch) {
      const dotIdx = respMatch.text.lastIndexOf(".");
      return {
        from: respMatch.from + dotIdx + 1,
        options: VZ_RESPONSE_PROPS,
        validFor: /^[\w.]*$/,
      };
    }

    // 2. Sub-namespace: vz.environment.<...> / vz.globals.<...> / vz.variables.<...> / vz.collectionVariables.<...>
    const scopeMatch = context.matchBefore(
      /\b(?:vz|pm)\.(?:environment|globals|variables|collectionVariables)\.\w*/,
    );
    if (scopeMatch) {
      const dotIdx = scopeMatch.text.lastIndexOf(".");
      return {
        from: scopeMatch.from + dotIdx + 1,
        options: VZ_SCOPE_METHODS,
        validFor: /^\w*$/,
      };
    }

    // 3. console.<...>
    const consoleMatch = context.matchBefore(/\bconsole\.\w*/);
    if (consoleMatch) {
      const dotIdx = consoleMatch.text.lastIndexOf(".");
      return {
        from: consoleMatch.from + dotIdx + 1,
        options: CONSOLE_METHODS,
        validFor: /^\w*$/,
      };
    }

    // 4. Top-level: vz.<...> or typing vz
    const vzMatch = context.matchBefore(/\b(?:vz|pm)(?:\.[\w.]*)?/);
    if (vzMatch && (vzMatch.text.includes(".") || vzMatch.text.length >= 2)) {
      return {
        from: vzMatch.from,
        options: VZ_TOP_COMPLETIONS,
        validFor: /^(?:vz|pm)(?:\.[\w.]*)?$/,
      };
    }

    return null;
  };
}

function languageExtension(language: CodeEditorLanguage): Extension {
  if (language === "json") return json();
  if (language === "javascript") return javascript();
  return [];
}

function insertSingleNewline(view: EditorView): boolean {
  if (view.state.readOnly) return true;
  view.dispatch(
    view.state.update(view.state.replaceSelection(Text.of(["", ""])), {
      scrollIntoView: true,
      userEvent: "input",
    }),
  );
  return true;
}

export function CodeEditor({
  value,
  onChange,
  language = "text",
  placeholder = "",
  ariaLabel = "Code editor",
  readOnly = false,
  minHeight = "140px",
  className = "",
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const langCompartment = useRef(new Compartment());
  const readOnlyCompartment = useRef(new Compartment());
  const collectActiveVariables = useWorkbenchStore((s) => s.collectActiveVariables);
  const getVarsRef = useRef(collectActiveVariables);
  const langRef = useRef<CodeEditorLanguage>(language);

  onChangeRef.current = onChange;
  getVarsRef.current = collectActiveVariables;
  langRef.current = language;

  useEffect(() => {
    const parent = hostRef.current;
    if (!parent) return;

    const baseTheme = EditorView.theme({
      "&": {
        fontSize: "13px",
        fontFamily: "var(--vz-font-mono)",
        backgroundColor: "transparent",
        color: "var(--vz-text-primary)",
        minHeight,
        height: "100%",
      },
      ".cm-scroller": {
        fontFamily: "var(--vz-font-mono)",
        lineHeight: "1.6",
        overflow: "auto",
      },
      ".cm-gutters": {
        backgroundColor: "transparent",
        borderRight: "1px solid var(--vz-border-card)",
        color: "var(--vz-text-muted)",
        fontSize: "11px",
        paddingRight: "4px",
        userSelect: "none",
      },
      ".cm-lineNumbers .cm-gutterElement": {
        minWidth: "28px",
        padding: "0 8px 0 10px",
      },
      ".cm-content": {
        padding: "10px 12px",
        caretColor: "var(--vz-primary)",
      },
      ".cm-cursor, .cm-dropCursor": {
        borderLeft: "2px solid var(--vz-primary)",
      },
      ".cm-activeLine": {
        backgroundColor: "color-mix(in srgb, var(--vz-primary-soft) 45%, transparent)",
      },
      ".cm-line": {
        padding: "0",
      },
      "&.cm-focused": {
        outline: "none",
      },
      ".cm-placeholder": {
        color: "var(--vz-text-muted)",
      },
      ".cm-selectionBackground, ::selection": {
        backgroundColor: "var(--vz-primary-soft) !important",
      },
      ".cm-tooltip": {
        borderRadius: "12px",
        border: "1px solid var(--vz-border-card)",
        backgroundColor: "var(--vz-surface)",
        color: "var(--vz-text-primary)",
        boxShadow: "0 10px 28px rgba(15, 23, 42, 0.14)",
        overflow: "hidden",
      },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
        backgroundColor: "var(--vz-primary-soft)",
        color: "var(--vz-primary)",
      },
    });

    const state = EditorState.create({
      doc: value,
      extensions: [
        baseTheme,
        lineNumbers(),
        drawSelection(),
        highlightActiveLine(),
        syntaxHighlighting(vellozHighlightStyle),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": ariaLabel,
          role: "textbox",
          "aria-multiline": "true",
        }),
        langCompartment.current.of(languageExtension(language)),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        cmPlaceholder(placeholder),
        createVarHighlightPlugin(() => getVarsRef.current()),
        createVarHoverTooltip(() => getVarsRef.current()),
        autocompletion({
          override: [
            createVarCompletion(() => getVarsRef.current()),
            createVzScriptCompletion(() => langRef.current),
          ],
          activateOnTyping: true,
          closeOnBlur: true,
          icons: false,
        }),
        keymap.of([{ key: "Enter", run: insertSingleNewline, shift: insertSingleNewline }]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount once per editor identity; dynamic props updated via compartments/effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ariaLabel, minHeight]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: langCompartment.current.reconfigure(languageExtension(language)),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={hostRef}
      className={`vz-cm-editor min-h-0 flex-1 overflow-hidden rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--vz-primary-brand)] focus-within:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)] ${className}`}
    />
  );
}
