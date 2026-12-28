import { useState } from "react";
import { EditorView } from "@codemirror/view";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CodeEditor } from "../components/shared/CodeEditor";

function renderEditor(initialValue: string, options?: { readOnly?: boolean }) {
  const onChange = vi.fn();

  function Wrapper() {
    const [val, setVal] = useState(initialValue);
    return (
      <CodeEditor
        ariaLabel="Raw request body"
        value={val}
        language="json"
        readOnly={options?.readOnly}
        onChange={(next) => {
          onChange(next);
          setVal(next);
        }}
      />
    );
  }

  render(<Wrapper />);
  const textbox = screen.getByRole("textbox", { name: "Raw request body" });
  const view = EditorView.findFromDOM(textbox);
  if (!view) throw new Error("Expected CodeMirror EditorView to be attached");
  return { textbox, view, onChange };
}

function dispatchEnter(
  textbox: HTMLElement,
  mods: { shiftKey?: boolean; metaKey?: boolean; ctrlKey?: boolean } = {},
) {
  const event = new KeyboardEvent("keydown", {
    key: "Enter",
    keyCode: 13,
    shiftKey: mods.shiftKey ?? false,
    metaKey: mods.metaKey ?? false,
    ctrlKey: mods.ctrlKey ?? false,
    bubbles: true,
    cancelable: true,
  });
  textbox.dispatchEvent(event);
  return event;
}

describe("CodeEditor Enter and Shift+Enter handling", () => {
  it("inserts a single newline on Shift+Enter at the end of a line", () => {
    const { textbox, view, onChange } = renderEditor('{"a": 1}');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const event = dispatchEnter(textbox, { shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe('{"a": 1}\n');
    expect(view.state.doc.lines).toBe(2);
    expect(onChange).toHaveBeenLastCalledWith('{"a": 1}\n');
  });

  it("inserts exactly one newline per press when pressing Shift+Enter twice at line end", () => {
    const { textbox, view, onChange } = renderEditor("hello");
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const first = dispatchEnter(textbox, { shiftKey: true });
    expect(first.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("hello\n");

    const second = dispatchEnter(textbox, { shiftKey: true });
    expect(second.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("hello\n\n");
    expect(view.state.doc.lines).toBe(3);
    expect(onChange).toHaveBeenLastCalledWith("hello\n\n");
  });

  it("inserts a single newline on Shift+Enter in the middle of a line", () => {
    const { textbox, view, onChange } = renderEditor("hello world");
    view.dispatch({ selection: { anchor: 5 } });

    const event = dispatchEnter(textbox, { shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("hello\n world");
    expect(onChange).toHaveBeenLastCalledWith("hello\n world");
  });

  it("replaces a selected range with a single newline on Shift+Enter", () => {
    const { textbox, view, onChange } = renderEditor("hello world");
    view.dispatch({ selection: { anchor: 5, head: 11 } });

    const event = dispatchEnter(textbox, { shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe("hello\n");
    expect(onChange).toHaveBeenLastCalledWith("hello\n");
  });

  it("inserts a single newline on plain Enter when no autocomplete popup is open", () => {
    const { textbox, view, onChange } = renderEditor('{"a": 1}');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const event = dispatchEnter(textbox);

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe('{"a": 1}\n');
    expect(onChange).toHaveBeenLastCalledWith('{"a": 1}\n');
  });

  it("does not intercept Cmd+Enter or Ctrl+Enter", () => {
    const { textbox, view, onChange } = renderEditor('{"a": 1}');
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const metaEvent = dispatchEnter(textbox, { metaKey: true });
    expect(metaEvent.defaultPrevented).toBe(false);
    expect(view.state.doc.toString()).toBe('{"a": 1}');

    const ctrlEvent = dispatchEnter(textbox, { ctrlKey: true });
    expect(ctrlEvent.defaultPrevented).toBe(false);
    expect(view.state.doc.toString()).toBe('{"a": 1}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it("prevents default without mutating document when readOnly is true", () => {
    const { textbox, view, onChange } = renderEditor('{"a": 1}', { readOnly: true });
    view.dispatch({ selection: { anchor: view.state.doc.length } });

    const event = dispatchEnter(textbox, { shiftKey: true });

    expect(event.defaultPrevented).toBe(true);
    expect(view.state.doc.toString()).toBe('{"a": 1}');
    expect(onChange).not.toHaveBeenCalled();
  });
});
