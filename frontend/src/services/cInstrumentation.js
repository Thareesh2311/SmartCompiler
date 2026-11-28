
const MAX_EVENTS = 120;
const MAX_VARIABLES = 12;
const MAX_ARRAY_ITEMS = 12;
const MAX_TRACE_BYTES = 14000;

let parserPromise = null;

export class CVisualizationError extends Error {
  constructor(message, line = null) {
    super(message);

    this.name = "CVisualizationError";
    this.line = line;
  }
}

// ========================================
// PARSER INITIALIZATION
// ========================================

async function getParser() {
  if (!parserPromise) {
    parserPromise = (async () => {
      const {
        Parser,
        Language,
      } = await import("web-tree-sitter");

      const base =
        import.meta.env.BASE_URL;

      await Parser.init({
        locateFile() {
          return `${base}parsers/tree-sitter.wasm`;
        },
      });

      const grammar = await Language.load(
        `${base}parsers/tree-sitter-c.wasm`
      );

      const parser = new Parser();

      parser.setLanguage(grammar);

      return parser;
    })().catch((error) => {
      parserPromise = null;

      throw error;
    });
  }

  return parserPromise;
}

// ========================================
// AST HELPERS
// ========================================

function lineOf(node) {
  return node.startPosition.row + 1;
}

function endLineOf(node) {
  return node.endPosition.row + 1;
}

function field(node, name) {
  return node?.childForFieldName(name) ||
    null;
}

function fail(node, message) {
  throw new CVisualizationError(
    message,
    node ? lineOf(node) : null
  );
}

function children(node) {
  return node.namedChildren.filter(
    (item) => item.type !== "comment"
  );
}

function walk(node, callback) {
  callback(node);

  for (const child of children(node)) {
    walk(child, callback);
  }
}

function textLiteral(value) {
  return JSON.stringify(String(value));
}

function isIdentifier(value) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(
    value
  );
}

function validateIdentifier(node) {
  const name = node.text;

  if (
    !isIdentifier(name) ||
    name.startsWith("scviz_")
  ) {
    fail(
      node,
      "Unsupported or reserved identifier."
    );
  }

  return name;
}

// ========================================
// SUPPORTED C TYPES
// ========================================

const SCALAR_TYPES = new Set([
  "char",
  "signed char",
  "unsigned char",
  "short",
  "short int",
  "unsigned short",
  "unsigned short int",
  "int",
  "signed",
  "signed int",
  "unsigned",
  "unsigned int",
  "long",
  "long int",
  "unsigned long",
  "unsigned long int",
  "float",
  "double",
  "_Bool",
  "bool",
]);

function readType(node) {
  return (
    field(node, "type")?.text || ""
  )
    .trim()
    .replace(/\s+/g, " ");
}

function readDeclarator(node) {
  if (!node) return null;

  if (node.type === "identifier") {
    return {
      name: validateIdentifier(node),
      kind: "scalar",
    };
  }

  if (node.type === "pointer_declarator") {
    const inner = field(
      node,
      "declarator"
    );

    if (inner?.type !== "identifier") {
      return null;
    }

    return {
      name: validateIdentifier(inner),
      kind: "pointer",
    };
  }

  if (node.type === "array_declarator") {
    const inner = field(
      node,
      "declarator"
    );

    const size = field(node, "size");

    if (inner?.type !== "identifier") {
      return null;
    }

    if (
      size &&
      !/^[0-9]+$/.test(size.text)
    ) {
      return null;
    }

    return {
      name: validateIdentifier(inner),
      kind: "array",
    };
  }

  return null;
}

function readDeclaration(node) {
  const type = readType(node);

  if (!SCALAR_TYPES.has(type)) {
    fail(
      node,
      `Unsupported variable type: ${type || "unknown"}. Use normal Run code.`
    );
  }

  const qualifiers = children(node)
    .filter(
      (child) =>
        child.type === "type_qualifier" ||
        child.type === "storage_class_specifier"
    );

  if (
    qualifiers.some(
      (child) => child.text !== "const"
    )
  ) {
    fail(
      node,
      "Only ordinary automatic variables and const variables are supported."
    );
  }

  const variables = [];

  for (const child of children(node)) {
    if (
      child.type === "init_declarator"
    ) {
      const declarator = readDeclarator(
        field(child, "declarator")
      );

      const initializer = field(
        child,
        "value"
      );

      if (!declarator || !initializer) {
        fail(
          child,
          "Unsupported initialized declaration."
        );
      }

      if (
        declarator.kind === "array" &&
        initializer.type !== "initializer_list" &&
        initializer.type !== "string_literal"
      ) {
        fail(
          child,
          "Use a fixed-size initialized array."
        );
      }

      variables.push({
        ...declarator,
        type:
          declarator.kind === "pointer"
            ? `${type} *`
            : type,
      });

      continue;
    }

    if (
      [
        "identifier",
        "pointer_declarator",
        "array_declarator",
        "function_declarator",
      ].includes(child.type)
    ) {
      fail(
        child,
        "Initialize local variables before visualizing. Example: int x = 0;"
      );
    }
  }

  if (!variables.length) {
    fail(
      node,
      "This declaration is outside the supported C visualization subset."
    );
  }

  return variables;
}

function readFunction(node) {
  const declarator = field(
    node,
    "declarator"
  );

  const body = field(node, "body");

  if (
    declarator?.type !==
      "function_declarator" ||
    body?.type !==
      "compound_statement"
  ) {
    fail(
      node,
      "Only ordinary C function definitions are supported."
    );
  }

  const nameNode = field(
    declarator,
    "declarator"
  );

  if (nameNode?.type !== "identifier") {
    fail(
      node,
      "Unsupported function declarator."
    );
  }

  const name =
    validateIdentifier(nameNode);

  const parameters = field(
    declarator,
    "parameters"
  );

  const locals = [];

  for (
    const parameter of
    children(parameters || declarator)
  ) {
    if (
      parameter.type !==
      "parameter_declaration"
    ) {
      fail(
        parameter,
        "Variadic or nonstandard function parameters are not supported."
      );
    }

    const type = readType(parameter);

    const raw = field(
      parameter,
      "declarator"
    );

    if (type === "void" && !raw) {
      continue;
    }

    if (!SCALAR_TYPES.has(type)) {
      fail(
        parameter,
        "Unsupported parameter type."
      );
    }

    const declaration =
      readDeclarator(raw);

    if (
      !declaration ||
      declaration.kind === "array"
    ) {
      fail(
        parameter,
        "Use a primitive or simple pointer parameter."
      );
    }

    locals.push({
      ...declaration,
      type:
        declaration.kind === "pointer"
          ? `${type} *`
          : type,
    });
  }

  return {
    name,
    body,
    locals,
  };
}

// ========================================
// C TRACE RUNTIME
// ========================================

function runtimeHeader(marker) {
  return String.raw`
#include <stdio.h>
#include <stdlib.h>
#include <stddef.h>

static unsigned int scviz_events = 0;
static unsigned int scviz_next_id = 0;
static unsigned int scviz_frame = 0;
static unsigned int scviz_bytes = 0;

static int scviz_active = 0;

static void scviz_charge(int n) {
    if (n > 0) {
        scviz_bytes += (unsigned int)n;
    }
}

static void scviz_limit(void) {
    printf("\n${marker}|LIMIT\n");
    fflush(stdout);
    exit(0);
}

static int scviz_begin(
    const char *event,
    int line,
    unsigned int id,
    const char *name
) {
    if (
        scviz_events >= ${MAX_EVENTS} ||
        scviz_bytes >= ${MAX_TRACE_BYTES}
    ) {
        scviz_limit();
    }

    ++scviz_events;
    scviz_active = 1;

    scviz_charge(
        printf(
            "\n${marker}|%s|%d|%u|%s",
            event,
            line,
            id,
            name
        )
    );

    return 0;
}

static int scviz_number(
    const char *name,
    const char *type,
    double value,
    const void *address
) {
    if (scviz_active) {
        scviz_charge(
            printf(
                "|N,%s,%s,%.17g,%p",
                name,
                type,
                value,
                address
            )
        );
    }

    return 0;
}

static int scviz_pointer(
    const char *name,
    const char *type,
    const void *value
) {
    if (scviz_active) {
        scviz_charge(
            printf(
                "|P,%s,%s,%p",
                name,
                type,
                value
            )
        );
    }

    return 0;
}

static int scviz_array_begin(
    const char *name,
    const char *type,
    size_t length
) {
    if (scviz_active) {
        scviz_charge(
            printf(
                "|A,%s,%s,%zu",
                name,
                type,
                length
            )
        );
    }

    return 0;
}

static int scviz_array_item(
    double value
) {
    if (scviz_active) {
        scviz_charge(
            printf(",%.17g", value)
        );
    }

    return 0;
}

static int scviz_end(void) {
    if (scviz_active) {
        scviz_charge(printf("\n"));

        fflush(stdout);
    }

    scviz_active = 0;

    return 0;
}

typedef struct {
    unsigned int id;
    unsigned int parent;
    int end_line;
    const char *name;
} scviz_scope;

static scviz_scope scviz_enter(
    const char *name,
    int end_line
) {
    scviz_scope scope = {
        ++scviz_next_id,
        scviz_frame,
        end_line,
        name
    };

    scviz_frame = scope.id;

    return scope;
}

static void scviz_leave(
    scviz_scope *scope
) {
    scviz_begin(
        "leave",
        scope->end_line,
        scope->id,
        scope->name
    );

    scviz_end();

    scviz_frame = scope->parent;
}
#line 1 "main.c"
`;
}

// ========================================
// SNAPSHOT CODE GENERATOR
// ========================================

function snapshot(
  event,
  line,
  functionName,
  scope
) {
  const variables =
    [...scope.values()].slice(
      -MAX_VARIABLES
    );

  const expressions = [
    `scviz_begin("${event}",${line},scviz_frame,${textLiteral(functionName)})`,
  ];

  for (const variable of variables) {
    const { name, type, kind } =
      variable;

    if (kind === "pointer") {
      expressions.push(
        `scviz_pointer(${textLiteral(name)},${textLiteral(type)},(const void *)(${name}))`
      );

      continue;
    }

    if (kind === "array") {
      const length =
        `(sizeof(${name})/sizeof((${name})[0]))`;

      expressions.push(
        `scviz_array_begin(${textLiteral(name)},${textLiteral(type)},${length})`
      );

      // Fixed generated indexes. Each
      // access is guarded by the actual size.

      for (
        let index = 0;
        index < MAX_ARRAY_ITEMS;
        index++
      ) {
        expressions.push(
          `(${index}<${length}?scviz_array_item((double)(${name})[${index}]):0)`
        );
      }

      continue;
    }

    expressions.push(
      `scviz_number(${textLiteral(name)},${textLiteral(type)},(double)(${name}),(const void *)&(${name}))`
    );
  }

  expressions.push("scviz_end()");

  return `(${expressions.join(",")})`;
}

// ========================================
// AST SOURCE TRANSFORMATION
// ========================================

function transformSource(source, root) {
  function scopeWith(scope, declarations) {
    const result = new Map(scope);

    for (const item of declarations) {
      result.set(item.name, item);
    }

    return result;
  }

  function replaceChildren(
    node,
    replacements
  ) {
    let result = node.text;

    const sorted = replacements
      .filter(([child]) => child)
      .sort(
        (a, b) =>
          b[0].startIndex -
          a[0].startIndex
      );

    for (
      const [child, replacement] of sorted
    ) {
      const start =
        child.startIndex -
        node.startIndex;

      const end =
        child.endIndex -
        node.startIndex;

      result =
        result.slice(0, start) +
        replacement +
        result.slice(end);
    }

    return result;
  }

  function hook(
    node,
    scope,
    functionName,
    event = "line"
  ) {
    return snapshot(
      event,
      lineOf(node),
      functionName,
      scope
    );
  }

  function renderBlock(
    node,
    outerScope,
    functionName,
    entry = ""
  ) {
    let current =
      new Map(outerScope);

    let output = "{";

    output += entry;

    let position =
      node.startIndex + 1;

    for (const child of children(node)) {
      output += source.slice(
        position,
        child.startIndex
      );

      if (
        child.type === "declaration"
      ) {
        const declarations =
          readDeclaration(child);

        // Do not inspect the declaration
        // before its initializer executes.

        output +=
          hook(
            child,
            current,
            functionName
          ) + ";";

        output += child.text;

        current = scopeWith(
          current,
          declarations
        );

        output +=
          snapshot(
            "after",
            endLineOf(child),
            functionName,
            current
          ) + ";";

      } else {
        output += renderStatement(
          child,
          current,
          functionName
        );
      }

      position = child.endIndex;
    }

    output += source.slice(
      position,
      node.endIndex - 1
    );

    // Capture the last state before
    // leaving this lexical block.

    output +=
      snapshot(
        "after",
        endLineOf(node),
        functionName,
        current
      ) + ";";

    return output + "}";
  }

  function renderBranch(
    node,
    scope,
    functionName
  ) {
    if (
      node.type ===
      "compound_statement"
    ) {
      return renderBlock(
        node,
        scope,
        functionName
      );
    }

    return "{" +
      renderStatement(
        node,
        new Map(scope),
        functionName
      ) +
      "}";
  }

  function renderCondition(
    condition,
    owner,
    scope,
    functionName
  ) {
    if (!condition) {
      return `(${hook(owner, scope, functionName)},1)`;
    }

    return `(${hook(owner, scope, functionName)},(${condition.text}))`;
  }

  function renderStatement(
    node,
    scope,
    functionName
  ) {
    switch (node.type) {
      case "compound_statement":
        return renderBlock(
          node,
          scope,
          functionName
        );

      case "expression_statement":
        return (
          hook(
            node,
            scope,
            functionName
          ) +
          ";" +
          node.text +
          snapshot(
            "after",
            endLineOf(node),
            functionName,
            scope
          ) +
          ";"
        );

      case "return_statement":
      case "break_statement":
      case "continue_statement":
        return (
          hook(
            node,
            scope,
            functionName
          ) +
          ";" +
          node.text
        );

      case "if_statement": {
        const condition =
          field(node, "condition");

        const consequent =
          field(node, "consequence");

        const alternate =
          field(node, "alternative");

        let result =
          `if${renderCondition(
            condition,
            node,
            scope,
            functionName
          )}` +
          renderBranch(
            consequent,
            scope,
            functionName
          );

        if (alternate) {
          const branch =
            alternate.type === "else_clause"
              ? children(alternate)[0]
              : alternate;

          result +=
            "else " +
            renderBranch(
              branch,
              scope,
              functionName
            );
        }

        // Retain the original newline count.
        // Line events use original AST positions.

        return preserveNewlines(
          node.text,
          result
        );
      }

      case "while_statement": {
        const body =
          field(node, "body");

        const condition =
          field(node, "condition");

        const result =
          `while${renderCondition(
            condition,
            node,
            scope,
            functionName
          )}` +
          renderBranch(
            body,
            scope,
            functionName
          );

        return preserveNewlines(
          node.text,
          result
        );
      }

      case "do_statement": {
        const body =
          field(node, "body");

        const condition =
          field(node, "condition");

        const result =
          "do " +
          renderBranch(
            body,
            scope,
            functionName
          ) +
          `while${renderCondition(
            condition,
            node,
            scope,
            functionName
          )};`;

        return preserveNewlines(
          node.text,
          result
        );
      }

      case "for_statement": {
        const initializer =
          field(node, "initializer");

        const condition =
          field(node, "condition");

        const update =
          field(node, "update");

        const body =
          field(node, "body");

        let loopScope =
          new Map(scope);

        let init =
          initializer?.text || "";

        if (
          initializer?.type ===
          "declaration"
        ) {
          loopScope = scopeWith(
            loopScope,
            readDeclaration(initializer)
          );
        }

        init = init.replace(
          /;\s*$/,
          ""
        );

        const result =
          `for(${init};` +
          renderCondition(
            condition,
            node,
            loopScope,
            functionName
          ) +
          `;${update?.text || ""})` +
          renderBranch(
            body,
            loopScope,
            functionName
          );

        return preserveNewlines(
          node.text,
          result
        );
      }

      default:
        fail(
          node,
          `Unsupported C statement: ${node.type}. Use normal Run code for this program.`
        );
    }
  }

  function preserveNewlines(
    original,
    transformed
  ) {
    const before =
      (original.match(/\n/g) || [])
        .length;

    const after =
      (transformed.match(/\n/g) || [])
        .length;

    return transformed +
      "\n".repeat(
        Math.max(0, before - after)
      );
  }

  const replacements = [];

  for (const node of children(root)) {
    if (
      node.type ===
      "preproc_include"
    ) {
      continue;
    }

    if (
      node.type ===
      "function_definition"
    ) {
      const fn = readFunction(node);

      const initialScope =
        scopeWith(
          new Map(),
          fn.locals
        );

      // Clang cleanup runs when this
      // automatic scope variable leaves
      // scope, including ordinary returns.

      const entry =
        `scviz_scope scviz_guard ` +
        `__attribute__((cleanup(scviz_leave)))=` +
        `scviz_enter(${textLiteral(fn.name)},${endLineOf(fn.body)});` +
        snapshot(
          "call",
          lineOf(node),
          fn.name,
          initialScope
        ) +
        ";";

      const body = renderBlock(
        fn.body,
        initialScope,
        fn.name,
        entry
      );

      replacements.push([
        node,
        replaceChildren(
          node,
          [[fn.body, body]]
        ),
      ]);

      continue;
    }

    // Allow ordinary forward declarations,
    // but reject global data definitions.

    if (
      node.type === "declaration" &&
      children(node).some(
        (child) =>
          child.type === "function_declarator"
      ) &&
      !children(node).some(
        (child) =>
          child.type === "init_declarator" ||
          child.type === "identifier"
      )
    ) {
      continue;
    }

    fail(
      node,
      "Only includes, function declarations and function definitions are supported at file scope."
    );
  }

  return replaceChildren(
    root,
    replacements
  );
}

// ========================================
// MAIN PUBLIC API
// ========================================

export async function instrumentC(source) {
  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new CVisualizationError(
      "Please enter C source code."
    );
  }

  if (source.length > 6000) {
    throw new CVisualizationError(
      "C visualization currently supports programs up to 6000 characters."
    );
  }

  // Keep source indexes consistent between
  // the parser and JS string operations.

  if (/[^\x00-\x7F]/.test(source)) {
    throw new CVisualizationError(
      "The initial C visualizer supports ASCII source text only."
    );
  }

  const parser = await getParser();

  const tree = parser.parse(source);

  if (!tree) {
    throw new CVisualizationError(
      "Unable to parse C source."
    );
  }

  try {
    const root = tree.rootNode;

    if (root.hasError) {
      let errorNode = root;

      walk(root, (node) => {
        if (
          node.type === "ERROR" ||
          node.isMissing
        ) {
          errorNode = node;
        }
      });

      fail(
        errorNode,
        "C syntax could not be parsed. Check brackets, semicolons and declarations."
      );
    }

    let hasMain = false;

    walk(root, (node) => {
      if (
        node.type === "identifier" &&
        node.text.startsWith("scviz_")
      ) {
        fail(
          node,
          "The scviz_ prefix is reserved for visualization."
        );
      }

      if (
        node.type.startsWith("preproc_") &&
        node.type !== "preproc_include"
      ) {
        fail(
          node,
          "Macros and conditional preprocessing are not supported in visualization."
        );
      }

      if (
        [
          "goto_statement",
          "labeled_statement",
          "switch_statement",
          "case_statement",
          "asm_statement",
          "type_definition",
          "struct_specifier",
          "union_specifier",
          "enum_specifier",
        ].includes(node.type)
      ) {
        fail(
          node,
          `Unsupported visualization construct: ${node.type}.`
        );
      }

      if (
        node.type === "function_definition"
      ) {
        const fn = readFunction(node);

        if (fn.name === "main") {
          hasMain = true;
        }
      }
    });

    if (!hasMain) {
      fail(
        root,
        "A main() function is required."
      );
    }

    const nonce =
      crypto.randomUUID()
        .replace(/-/g, "");

    const marker =
      `SCVIZ_${nonce}`;

    const transformed =
      transformSource(
        source,
        root
      );

    const code =
      runtimeHeader(marker) +
      transformed;

    if (code.length > 20000) {
      throw new CVisualizationError(
        "Instrumented code exceeds the existing compiler's source size limit. Use a smaller example."
      );
    }

    return {
      code,
      marker,
    };

  } finally {
    tree.delete();
  }
}
