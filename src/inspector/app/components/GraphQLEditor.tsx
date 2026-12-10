import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { GraphQLSchema } from "graphql";
import { createEditor, type EditorHandle } from "../editor.ts";

interface Props {
  initialValue: string;
  onChange(): void;
}

export const GraphQLEditor = forwardRef<EditorHandle, Props>(function GraphQLEditor(
  { initialValue, onChange },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  const changeHandler = useRef(onChange);
  changeHandler.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const handle = createEditor(host.current, initialValue, () => changeHandler.current());
    editor.current = handle;
    return () => {
      handle.destroy();
      editor.current = null;
    };
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      getValue: () => editor.current?.getValue() ?? "",
      setValue: (value) => editor.current?.setValue(value),
      setSchema: (schema: GraphQLSchema) => editor.current?.setSchema(schema),
      insert: (text, cursorOffset) => editor.current?.insert(text, cursorOffset),
      focus: () => editor.current?.focus(),
      destroy: () => editor.current?.destroy(),
    }),
    [],
  );

  return <div className="editor" ref={host} />;
});
