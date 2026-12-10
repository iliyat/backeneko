import {
  isEnumType,
  isInterfaceType,
  isListType,
  isNonNullType,
  isObjectType,
  isScalarType,
  isUnionType,
  type GraphQLSchema,
  type GraphQLType,
} from "graphql";

// A runnable starter query: the first root field without required arguments and
// the leaf fields it selects. Keeping it valid matters — the editor lints it.
export function starterQuery(schema: GraphQLSchema | null): string {
  const queryType = schema?.getQueryType();
  if (!queryType) return "{ __typename }";

  const field = Object.values(queryType.getFields()).find((candidate) =>
    candidate.args.every((arg) => !isRequired(arg.type, arg.defaultValue)),
  );
  if (!field) return "{ __typename }";

  const selection = starterSelection(field.type);
  if (!selection) return `query {\n  ${field.name}\n}`;
  return `query {\n  ${field.name} {\n    ${selection}\n  }\n}`;
}

function starterSelection(type: GraphQLType): string | null {
  const named = namedType(type);
  if (isScalarType(named) || isEnumType(named)) return null;
  if (isUnionType(named)) return "__typename";
  if (!isObjectType(named) && !isInterfaceType(named)) return null;

  const leaves = Object.values(named.getFields())
    .filter((field) => !field.deprecationReason)
    .filter((field) => isLeaf(field.type))
    .slice(0, 6)
    .map((field) => field.name);
  return [...leaves, "__typename"].join("\n    ");
}

function namedType(type: GraphQLType): GraphQLType {
  let current = type;
  while (isNonNullType(current) || isListType(current)) {
    current = current.ofType;
  }
  return current;
}

function isLeaf(type: GraphQLType): boolean {
  const named = namedType(type);
  return isScalarType(named) || isEnumType(named);
}

function isRequired(type: GraphQLType, defaultValue: unknown): boolean {
  return isNonNullType(type) && defaultValue === undefined;
}
