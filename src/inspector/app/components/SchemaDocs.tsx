import { useEffect, useMemo, useState, type ReactElement } from "react";
import {
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
  isUnionType,
  type GraphQLField,
  type GraphQLInputField,
  type GraphQLNamedType,
  type GraphQLSchema,
  type GraphQLType,
} from "graphql";
import { Badge, type BadgeTone } from "./Badge.tsx";

const BUILTIN_SCALARS = new Set(["String", "Int", "Float", "Boolean", "ID"]);
const GROUP_ORDER = ["Root", "Objects", "Interfaces", "Unions", "Enums", "Inputs", "Scalars"];

interface Props {
  schema: GraphQLSchema | null;
  onInsert(snippet: string, cursorOffset?: number): void;
}

export function SchemaDocs({ schema, onInsert }: Props) {
  const [filter, setFilter] = useState("");
  const [openTypes, setOpenTypes] = useState<Set<string>>(new Set());

  useEffect(() => {
    setOpenTypes(new Set(schema?.getQueryType()?.name ? [schema.getQueryType()!.name] : []));
  }, [schema]);

  const groups = useMemo(() => buildGroups(schema), [schema]);
  const normalizedFilter = filter.trim().toLowerCase();

  if (!schema) return <p className="muted">Schema is not loaded yet.</p>;

  let rendered = 0;

  return (
    <>
      <input
        className="doc-search"
        type="search"
        placeholder="Search schema…"
        autoComplete="off"
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />
      <div className="doc-list">
        {GROUP_ORDER.map((group) => {
          const types = groups.get(group);
          if (!types || types.length === 0) return null;

          const entries = types
            .map((type) => renderType(type))
            .filter((entry): entry is ReactElement => entry !== null);
          if (entries.length === 0) return null;
          rendered += entries.length;

          return (
            <section className="doc-group" key={group}>
              <h3 className="doc-group-title">{group}</h3>
              {entries}
            </section>
          );
        })}
        {rendered === 0 && <p className="muted">Nothing matches the search.</p>}
      </div>
    </>
  );

  function renderType(type: GraphQLNamedType): ReactElement | null {
    const typeMatches = normalizedFilter.length === 0 || type.name.toLowerCase().includes(normalizedFilter);
    const allFields = namedFields(type);
    const allValues = isEnumType(type) ? type.getValues().map((value) => value.name) : [];
    const matchingFields = normalizedFilter
      ? allFields.filter((field) => field.name.toLowerCase().includes(normalizedFilter))
      : allFields;
    const matchingValues = normalizedFilter
      ? allValues.filter((value) => value.toLowerCase().includes(normalizedFilter))
      : allValues;

    if (!typeMatches && matchingFields.length === 0 && matchingValues.length === 0) return null;

    const fields = typeMatches ? allFields : matchingFields;
    const values = typeMatches ? allValues : matchingValues;
    const forcedOpen = normalizedFilter.length > 0 && typeMatches;
    const open = forcedOpen || openTypes.has(type.name);

    return (
      <details
        className="doc-type"
        key={type.name}
        open={open}
        onToggle={(event) => {
          const nextOpen = event.currentTarget.open;
          setOpenTypes((previous) => {
            if (previous.has(type.name) === nextOpen) return previous;
            const next = new Set(previous);
            if (nextOpen) next.add(type.name);
            else next.delete(type.name);
            return next;
          });
        }}
      >
        <summary className="doc-summary">
          <Badge tone={kindTone(type)}>{kindLabel(type)}</Badge>
          <span className="doc-type-name">{type.name}</span>
        </summary>
        {type.description && <p className="doc-desc">{type.description}</p>}
        {fields.length > 0 && (
          <div className="doc-fields">
            {fields.map((field) => (
              <FieldRow key={field.name} field={field} onInsert={onInsert} />
            ))}
          </div>
        )}
        {values.length > 0 && (
          <div className="doc-values">
            {values.map((value) => (
              <button
                className="doc-value"
                key={value}
                type="button"
                onClick={() => onInsert(value)}
              >
                {value}
              </button>
            ))}
          </div>
        )}
      </details>
    );
  }
}

function FieldRow({
  field,
  onInsert,
}: {
  field: GraphQLField<unknown, unknown> | GraphQLInputField;
  onInsert(snippet: string, cursorOffset?: number): void;
}) {
  const deprecation = field.deprecationReason;
  return (
    <button
      className="doc-field"
      type="button"
      title={deprecation ?? field.description ?? undefined}
      onClick={() => {
        if ("args" in field) {
          const snippet = fieldSnippet(field);
          onInsert(snippet.text, snippet.cursor);
        } else {
          onInsert(`${field.name}: `);
        }
      }}
    >
      <span className="doc-field-name">{field.name}</span>
      <span className="doc-field-type">{String(field.type)}</span>
      {"args" in field && field.args.length > 0 && (
        <span className="doc-field-args">{argsLabel(field.args)}</span>
      )}
      {deprecation && <Badge tone="warn">deprecated</Badge>}
    </button>
  );
}

function buildGroups(schema: GraphQLSchema | null): Map<string, GraphQLNamedType[]> {
  const groups = new Map<string, GraphQLNamedType[]>();
  if (!schema) return groups;

  const roots = new Set(
    [
      schema.getQueryType()?.name,
      schema.getMutationType()?.name,
      schema.getSubscriptionType()?.name,
    ].filter((name): name is string => Boolean(name)),
  );

  for (const type of Object.values(schema.getTypeMap())) {
    if (type.name.startsWith("__") || BUILTIN_SCALARS.has(type.name)) continue;
    const group = roots.has(type.name) ? "Root" : kindGroup(type);
    const bucket = groups.get(group) ?? [];
    bucket.push(type);
    groups.set(group, bucket);
  }

  for (const types of groups.values()) types.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

function fieldSnippet(field: GraphQLField<unknown, unknown>): { text: string; cursor?: number } {
  const required = field.args.filter(
    (arg) => isNonNullType(arg.type) && arg.defaultValue === undefined,
  );
  const args = required.length > 0 ? `(${required.map((arg) => `${arg.name}: `).join(", ")})` : "";
  const first = required[0];
  const cursor = first ? field.name.length + 1 + first.name.length + 2 : undefined;

  const named = namedType(field.type);
  if (isObjectType(named) || isInterfaceType(named)) {
    const leaves = Object.values(named.getFields())
      .filter((candidate) => isLeaf(candidate.type) && !candidate.deprecationReason)
      .slice(0, 4)
      .map((candidate) => candidate.name);
    return { text: `${field.name}${args} { ${[...leaves, "__typename"].join(" ")} }`, cursor };
  }
  if (isUnionType(named)) return { text: `${field.name}${args} { __typename }`, cursor };
  return { text: `${field.name}${args}`, cursor };
}

function namedFields(
  type: GraphQLNamedType,
): Array<GraphQLField<unknown, unknown> | GraphQLInputField> {
  if (isObjectType(type) || isInterfaceType(type)) return Object.values(type.getFields());
  if (isInputObjectType(type)) return Object.values(type.getFields());
  return [];
}

function namedType(type: GraphQLType): GraphQLNamedType {
  let current = type;
  while (isNonNullType(current) || isListType(current)) current = current.ofType;
  return current;
}

function isLeaf(type: GraphQLType): boolean {
  const named = namedType(type);
  return isScalarType(named) || isEnumType(named);
}

function kindGroup(type: GraphQLNamedType): string {
  if (isObjectType(type)) return "Objects";
  if (isInterfaceType(type)) return "Interfaces";
  if (isUnionType(type)) return "Unions";
  if (isEnumType(type)) return "Enums";
  if (isInputObjectType(type)) return "Inputs";
  return "Scalars";
}

function kindLabel(type: GraphQLNamedType): string {
  if (isObjectType(type)) return "type";
  if (isInterfaceType(type)) return "interface";
  if (isUnionType(type)) return "union";
  if (isEnumType(type)) return "enum";
  if (isInputObjectType(type)) return "input";
  return "scalar";
}

function kindTone(type: GraphQLNamedType): BadgeTone {
  if (isObjectType(type)) return "info";
  if (isInterfaceType(type) || isUnionType(type)) return "ok";
  if (isEnumType(type)) return "warn";
  return "muted";
}

function argsLabel(args: readonly { name: string; type: GraphQLType }[]): string {
  return `(${args.map((arg) => `${arg.name}: ${String(arg.type)}`).join(", ")})`;
}
