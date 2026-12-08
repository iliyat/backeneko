import { describe, expect, test } from "bun:test";
import { buildASTSchema, parse, type GraphQLObjectType } from "graphql";
import {
  renderInputField,
  renderSchemaNamespace,
  renderTypeRef,
  schemaQualifier,
} from "../../src/schema/ts-types.ts";

const SDL = `
scalar DateTime

enum Role {
  ADMIN
  VIEWER
}

interface Node {
  id: ID!
}

type User implements Node {
  id: ID!
  name: String
  role: Role!
  tags: [String]
  scores: [Int!]!
  createdAt: DateTime
  friends: [User!]!
  editor: User
}

type Post implements Node {
  id: ID!
  title: String!
}

union SearchResult = User | Post

input CreateUserInput {
  name: String!
  email: String
  age: Int! = 18
  role: Role
}

type Query {
  user(id: ID!, role: Role = VIEWER, limit: Int): User
  users: [User!]!
  search: [SearchResult!]!
}
`;

const schema = buildASTSchema(parse(SDL));
const rendered = renderSchemaNamespace(schema);

describe("renderSchemaNamespace", () => {
  test("wraps declarations in Backeneko.Schema", () => {
    expect(rendered.startsWith("  namespace Schema {\n")).toBe(true);
    expect(rendered.endsWith("\n  }")).toBe(true);
  });

  test("maps scalars, enums and unions", () => {
    expect(rendered).toContain("    type DateTime = any;");
    expect(rendered).toContain('    type Role = "ADMIN" | "VIEWER";');
    expect(rendered).toContain("    type SearchResult = User | Post;");
  });

  test("renders object and interface fields with nullability", () => {
    expect(rendered).toContain("    interface Node {");
    expect(rendered).toContain("      id: string;");
    expect(rendered).toContain("    interface User {");
    expect(rendered).toContain("      name: string | null;");
    expect(rendered).toContain("      role: Role;");
    expect(rendered).toContain("      tags: (string | null)[] | null;");
    expect(rendered).toContain("      scores: number[];");
    expect(rendered).toContain("      createdAt: DateTime | null;");
    expect(rendered).toContain("      friends: User[];");
    expect(rendered).toContain("      editor: User | null;");
  });

  test("renders input fields as optional when nullable or defaulted", () => {
    expect(rendered).toContain("    interface CreateUserInput {");
    expect(rendered).toContain("      name: string;");
    expect(rendered).toContain("      email?: string | null;");
    expect(rendered).toContain("      age?: number;");
    expect(rendered).toContain("      role?: Role | null;");
  });

  test("includes root types", () => {
    expect(rendered).toContain("    interface Query {");
    expect(rendered).toContain("      users: User[];");
    expect(rendered).toContain("      search: SearchResult[];");
  });
});

describe("renderTypeRef and renderInputField with a qualifier", () => {
  const query = schema.getType("Query") as GraphQLObjectType;
  const fields = (schema.getType("User") as GraphQLObjectType).getFields();
  const args = query.getFields()["user"]!.args;

  test("qualify named types for use outside the namespace", () => {
    expect(renderTypeRef(fields["friends"]!.type, schemaQualifier)).toBe("Backeneko.Schema.User[]");
    expect(renderTypeRef(fields["tags"]!.type, schemaQualifier)).toBe("(string | null)[] | null");
    expect(renderTypeRef(fields["createdAt"]!.type, schemaQualifier)).toBe(
      "Backeneko.Schema.DateTime | null",
    );
    expect(renderTypeRef(fields["name"]!.type)).toBe("string | null");
  });

  test("renders arguments like input fields", () => {
    expect(args.map((argument) => renderInputField(argument, schemaQualifier))).toEqual([
      "id: string;",
      "role?: Backeneko.Schema.Role | null;",
      "limit?: number | null;",
    ]);
  });
});
