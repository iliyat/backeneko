import {
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
  isSpecifiedScalarType,
  isUnionType,
  type GraphQLInputObjectType,
  type GraphQLNamedType,
  type GraphQLScalarType,
  type GraphQLSchema,
  type GraphQLType,
} from "graphql";

// Response fields are always present when requested, so nullability becomes
// `| null` without `?`. Input fields with a default may be omitted.
export function renderSchemaNamespace(schema: GraphQLSchema): string {
  const types = Object.values(schema.getTypeMap())
    .filter((type) => !type.name.startsWith("__"))
    .filter((type) => !(isScalarType(type) && isSpecifiedScalarType(type)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const blocks = types.map((type) =>
    renderType(type)
      .map((line) => `    ${line}`)
      .join("\n"),
  );
  return ["  namespace Schema {", blocks.filter(Boolean).join("\n\n"), "  }"]
    .filter((line) => line !== "")
    .join("\n");
}

function renderType(type: GraphQLNamedType): string[] {
  if (isScalarType(type)) return [`type ${type.name} = any;`];
  if (isEnumType(type)) {
    const values = type.getValues().map((value) => JSON.stringify(value.name));
    return [`type ${type.name} = ${values.join(" | ") || "never"};`];
  }
  if (isUnionType(type)) {
    const members = type.getTypes().map((member) => member.name);
    return [`type ${type.name} = ${members.join(" | ") || "never"};`];
  }
  if (isInterfaceType(type) || isObjectType(type)) {
    return renderInterface(type.name, Object.values(type.getFields()));
  }
  if (isInputObjectType(type)) return renderInput(type);
  return [];
}

function renderInterface(
  name: string,
  fields: Array<{ name: string; type: GraphQLType }>,
): string[] {
  return [
    `interface ${name} {`,
    ...fields.map((field) => `  ${field.name}: ${renderTypeRef(field.type)};`),
    "}",
  ];
}

function renderInput(type: GraphQLInputObjectType): string[] {
  const lines = Object.values(type.getFields()).map((field) => `  ${renderInputField(field)}`);
  return [`interface ${type.name} {`, ...lines, "}"];
}

// Rewrites named types when a reference is rendered outside `Backeneko.Schema`,
// where the declarations live unqualified.
export type TypeQualifier = (name: string) => string;

export function schemaQualifier(name: string): string {
  return `Backeneko.Schema.${name}`;
}

// An input field or an argument may be omitted when it is nullable or defaulted.
export interface InputLikeField {
  name: string;
  type: GraphQLType;
  defaultValue?: unknown;
}

export function renderInputField(
  field: InputLikeField,
  qualify: TypeQualifier = (name) => name,
): string {
  const optional = !isNonNullType(field.type) || field.defaultValue !== undefined;
  return `${field.name}${optional ? "?" : ""}: ${renderTypeRef(field.type, qualify)};`;
}

export function renderTypeRef(
  type: GraphQLType,
  qualify: TypeQualifier = (name) => name,
): string {
  if (isNonNullType(type)) return renderNonNull(type.ofType, qualify);
  return `${renderNonNull(type, qualify)} | null`;
}

function renderNonNull(type: GraphQLType, qualify: TypeQualifier): string {
  if (isListType(type)) {
    const item = renderTypeRef(type.ofType, qualify);
    return item.includes(" | ") ? `(${item})[]` : `${item}[]`;
  }
  if (isScalarType(type)) return scalarType(type) ?? qualify(type.name);
  return qualify(type.name);
}

function scalarType(type: GraphQLScalarType): string | null {
  switch (type.name) {
    case "ID":
    case "String":
      return "string";
    case "Int":
    case "Float":
      return "number";
    case "Boolean":
      return "boolean";
    default:
      return null;
  }
}
