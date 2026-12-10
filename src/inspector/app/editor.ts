import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, placeholder } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { graphql, updateSchema } from "cm6-graphql";
import type { GraphQLSchema } from "graphql";

export interface EditorHandle {
  getValue(): string;
  setValue(value: string): void;
  setSchema(schema: GraphQLSchema): void;
  insert(text: string, cursorOffset?: number): void;
  focus(): void;
  destroy(): void;
}

export function createEditor(
  parent: HTMLElement,
  initial: string,
  onChange: () => void,
): EditorHandle {
  const highlight = syntaxHighlighting(
    HighlightStyle.define([
      { tag: tags.keyword, color: "var(--cm-keyword)" },
      { tag: tags.definitionKeyword, color: "var(--cm-keyword)" },
      { tag: tags.string, color: "var(--cm-string)" },
      { tag: tags.number, color: "var(--cm-number)" },
      { tag: tags.bool, color: "var(--cm-number)" },
      { tag: tags.null, color: "var(--cm-number)" },
      { tag: tags.comment, color: "var(--cm-comment)", fontStyle: "italic" },
      { tag: tags.variableName, color: "var(--cm-variable)" },
      { tag: tags.typeName, color: "var(--cm-type)" },
      { tag: tags.propertyName, color: "var(--cm-type)" },
      { tag: tags.operator, color: "var(--cm-operator)" },
      { tag: tags.punctuation, color: "var(--cm-operator)" },
    ]),
  );

  const theme = EditorView.theme({
    "&": { color: "var(--cm-text)", backgroundColor: "var(--cm-bg)" },
    ".cm-scroller": { backgroundColor: "var(--cm-bg)" },
    ".cm-content": { caretColor: "var(--cm-cursor)" },
    ".cm-gutters": {
      backgroundColor: "var(--cm-gutter-bg)",
      color: "var(--cm-gutter-text)",
      borderRight: "1px solid var(--border)",
    },
    ".cm-activeLine": { backgroundColor: "var(--cm-active-line)" },
    ".cm-activeLineGutter": { backgroundColor: "var(--cm-active-line-gutter)" },
    ".cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "var(--cm-selection) !important",
    },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--cm-cursor)" },
    ".cm-tooltip": {
      backgroundColor: "var(--cm-tooltip-bg)",
      border: "1px solid var(--border)",
      color: "var(--cm-tooltip-text)",
    },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
      backgroundColor: "var(--cm-tooltip-selected)",
      color: "var(--cm-tooltip-selected-text)",
    },
    ".cm-panels": { backgroundColor: "var(--panel-2)", color: "var(--text)" },
  });

  let applyingExternal = false;

  const state = EditorState.create({
    doc: initial,
    extensions: [
      basicSetup,
      theme,
      EditorView.lineWrapping,
      EditorView.contentAttributes.of({ spellcheck: "false" }),
      placeholder("Write a GraphQL operation…"),
      graphql(),
      highlight,
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !applyingExternal) onChange();
      }),
    ],
  });
  const view = new EditorView({ state, parent });

  return {
    getValue: () => view.state.doc.toString(),
    setValue(value) {
      applyingExternal = true;
      try {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: value },
          selection: { anchor: 0 },
        });
      } finally {
        applyingExternal = false;
      }
    },
    setSchema(schema) {
      updateSchema(view, schema);
    },
    insert(text, cursorOffset) {
      const range = view.state.selection.main;
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: text },
        selection: { anchor: range.from + (cursorOffset ?? text.length) },
      });
      view.focus();
    },
    focus() {
      view.focus();
    },
    destroy() {
      view.destroy();
    },
  };
}
