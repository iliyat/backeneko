const JSON_TOKEN =
  /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;

type JsonTokenKind = "key" | "string" | "number" | "literal" | "plain";

interface JsonToken {
  text: string;
  kind: JsonTokenKind;
}

// Small tokenizer for pretty-printed JSON. Keeping tokens separate from React
// nodes avoids `dangerouslySetInnerHTML` and escapes nothing by construction.
export function tokenizeJson(text: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let last = 0;

  for (const match of text.matchAll(JSON_TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) tokens.push({ text: text.slice(last, index), kind: "plain" });

    const raw = match[0];
    const value = match[1];
    const colon = match[2];
    const number = match[3];
    const literal = match[4];

    if (value !== undefined) {
      if (colon !== undefined) {
        tokens.push({ text: value, kind: "key" });
        tokens.push({ text: colon, kind: "plain" });
      } else {
        tokens.push({ text: value, kind: "string" });
      }
    } else if (number !== undefined) {
      tokens.push({ text: number, kind: "number" });
    } else if (literal !== undefined) {
      tokens.push({ text: literal, kind: "literal" });
    } else {
      tokens.push({ text: raw, kind: "plain" });
    }

    last = index + raw.length;
  }

  if (last < text.length) tokens.push({ text: text.slice(last), kind: "plain" });
  return tokens;
}
