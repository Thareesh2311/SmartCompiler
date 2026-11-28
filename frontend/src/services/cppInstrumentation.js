
const MAX_SOURCE = 6000;
const MAX_GENERATED = 20000;
const MAX_VARIABLES = 12;

let parserPromise = null;

export class CppVisualizationError extends Error {
  constructor(message, line = null) {
    super(message);

    this.name = "CppVisualizationError";
    this.line = line;
  }
}

// ========================================
// TREE-SITTER INITIALIZATION
// ========================================

async function getParser() {
  if (!parserPromise) {
    parserPromise = (async () => {
      const {
        Parser,
        Language,
      } = await import("web-tree-sitter");

      const base = import.meta.env.BASE_URL;

      await Parser.init({
        locateFile() {
          return `${base}parsers/tree-sitter.wasm`;
        },
      });

      const grammar = await Language.load(
        `${base}parsers/tree-sitter-cpp.wasm`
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
// C++ SNAPSHOT RUNTIME
// ========================================

function runtimeHeader(marker) {
  return String.raw`
#include <cstdio>
#include <cstdlib>
#include <cmath>
#include <string>
#include <vector>
#include <stack>
#include <queue>
#include <type_traits>
#include <initializer_list>
#include <iostream>

namespace scpp {

using S = std::string;

static unsigned int events = 0;
static unsigned int bytes = 0;
static unsigned int next_id = 0;
static unsigned int current_id = 0;

static constexpr unsigned int MAX_EVENTS = 160;
static constexpr unsigned int MAX_BYTES = 14000;
static constexpr unsigned int MAX_ITEMS = 16;

static S quote(const S& value) {
    S out = "\"";
    const char* digits = "0123456789abcdef";

    for (unsigned char c : value) {
        if (c == '"' || c == '\\') {
            out += '\\';
            out += char(c);
        } else if (c < 32) {
            out += "\\u00";
            out += digits[c >> 4];
            out += digits[c & 15];
        } else {
            out += char(c);
        }
    }

    return out + "\"";
}

static S address(const void* p) {
    char buffer[64];

    std::snprintf(
        buffer,
        sizeof(buffer),
        "%p",
        p
    );

    return S(buffer);
}

static S number(double x) {
    if (std::isnan(x)) return quote("NaN");

    if (!std::isfinite(x)) {
        return quote(x < 0 ? "-Infinity" : "Infinity");
    }

    char buffer[64];

    std::snprintf(
        buffer,
        sizeof(buffer),
        "%.17g",
        x
    );

    return S(buffer);
}

template<class T>
struct is_vector : std::false_type {};

template<class T, class A>
struct is_vector<std::vector<T,A>>
    : std::true_type {};

template<class T>
struct is_stack : std::false_type {};

template<class T, class C>
struct is_stack<std::stack<T,C>>
    : std::true_type {};

template<class T>
struct is_queue : std::false_type {};

template<class T, class C>
struct is_queue<std::queue<T,C>>
    : std::true_type {};

template<class T>
static S data(const T& value);

static S collection(
    const S& container,
    size_t length,
    const S& items,
    bool truncated
) {
    return "{\"type\":\"array\",\"container\":" +
        quote(container) +
        ",\"length\":" + std::to_string(length) +
        ",\"items\":[" + items +
        "],\"truncated\":" +
        (truncated ? "true" : "false") + "}";
}

template<class T>
static S data(const T& value) {
    using U = std::remove_cv_t<T>;

    if constexpr (std::is_same_v<U,bool>) {
        return S("{\"type\":\"boolean\",\"value\":") +
            (value ? "true" : "false") + "}";

    } else if constexpr (std::is_integral_v<U>) {
        S n = std::to_string(value);

        if (
            static_cast<long double>(value) >
                9007199254740991.0L ||
            static_cast<long double>(value) <
                -9007199254740991.0L
        ) {
            n = quote(n);
        }

        return "{\"type\":\"integer\",\"value\":" +
            n + "}";

    } else if constexpr (
        std::is_floating_point_v<U>
    ) {
        return "{\"type\":\"number\",\"value\":" +
            number(static_cast<double>(value)) + "}";

    } else if constexpr (
        std::is_same_v<U,std::string>
    ) {
        // Encode non-ASCII bytes visibly so a
        // truncated UTF-8 sequence cannot corrupt JSON.
        S text;

        const char* digits = "0123456789abcdef";

        for (
            size_t i = 0;
            i < value.size() && i < 160;
            ++i
        ) {
            unsigned char c = value[i];

            if (c < 128) {
                text += char(c);
            } else {
                text += "\\x";
                text += digits[c >> 4];
                text += digits[c & 15];
            }
        }

        return "{\"type\":\"string\",\"value\":" +
            quote(text) +
            ",\"truncated\":" +
            (value.size() > 160 ? "true" : "false") +
            "}";

    } else if constexpr (
        std::is_pointer_v<U>
    ) {
        S p = address(
            static_cast<const void*>(value)
        );

        return "{\"type\":\"pointer\",\"value\":" +
            quote(p) +
            ",\"address\":" + quote(p) + "}";

    } else if constexpr (
        std::is_array_v<U>
    ) {
        constexpr size_t length =
            std::extent_v<U>;

        S items;

        for (
            size_t i = 0;
            i < length && i < MAX_ITEMS;
            ++i
        ) {
            if (i) items += ",";

            items += data(value[i]);
        }

        return collection(
            "C++ array",
            length,
            items,
            length > MAX_ITEMS
        );

    } else if constexpr (
        is_vector<U>::value
    ) {
        S items;

        for (
            size_t i = 0;
            i < value.size() && i < MAX_ITEMS;
            ++i
        ) {
            if (i) items += ",";

            items += data(
                static_cast<typename U::value_type>(
                    value[i]
                )
            );
        }

        return collection(
            "std::vector",
            value.size(),
            items,
            value.size() > MAX_ITEMS
        );

    } else if constexpr (
        is_stack<U>::value ||
        is_queue<U>::value
    ) {
        const S label =
            is_stack<U>::value
                ? "std::stack (top first)"
                : "std::queue (front first)";

        // Avoid copying large containers.
        if (value.size() > MAX_ITEMS) {
            return "{\"type\":\"object\",\"value\":" +
                quote(
                    label + " - " +
                    std::to_string(value.size()) +
                    " items; snapshot omitted"
                ) +
                ",\"truncated\":true}";
        }

        U copy = value;

        S items;

        while (!copy.empty()) {
            if (!items.empty()) items += ",";

            if constexpr (is_stack<U>::value) {
                items += data(copy.top());
            } else {
                items += data(copy.front());
            }

            copy.pop();
        }

        return collection(
            label,
            value.size(),
            items,
            false
        );

    } else {
        return "{\"type\":\"object\",\"value\":\"<opaque object>\"}";
    }
}

template<class T>
static S var(
    const char* name,
    const char* declared_type,
    const T& value
) {
    S d = data(value);

    if (!d.empty() && d.back() == '}') {
        d.pop_back();

        d += ",\"declaredType\":";
        d += quote(declared_type);

        if constexpr (
            std::is_arithmetic_v<
                std::remove_cv_t<T>
            >
        ) {
            d += ",\"address\":";

            d += quote(address(
                static_cast<const void*>(&value)
            ));
        }

        d += "}";
    }

    return "{\"name\":" +
        quote(name) +
        ",\"data\":" + d + "}";
}

template<class T>
static S field(
    const char* name,
    const T& value
) {
    return "{\"key\":{\"type\":\"string\",\"value\":" +
        quote(name) +
        "},\"value\":" + data(value) + "}";
}

static S object(
    const char* name,
    const char* type,
    std::initializer_list<S> fields
) {
    S items;

    for (const auto& f : fields) {
        if (!items.empty()) items += ",";

        items += f;
    }

    return "{\"name\":" + quote(name) +
        ",\"data\":{\"type\":\"object\",\"declaredType\":" +
        quote(type) +
        ",\"items\":[" + items + "]}}";
}

static void limit() {
    std::cout.flush();

    std::printf("\n${marker}|LIMIT\n");

    std::fflush(stdout);

    std::exit(0);
}

static int emit(
    const char* event,
    int line,
    unsigned int id,
    const char* function,
    std::initializer_list<S> variables
) {
    S payload = "[";

    bool first = true;

    for (const auto& variable : variables) {
        if (!first) payload += ",";

        first = false;

        payload += variable;
    }

    payload += "]";

    S record =
        S("${marker}|") +
        event + "|" +
        std::to_string(line) + "|" +
        std::to_string(id) + "|" +
        function + "|" + payload;

    if (
        events >= MAX_EVENTS ||
        bytes + record.size() + 2 > MAX_BYTES
    ) {
        limit();
    }

    ++events;

    bytes += record.size() + 2;

    std::cout.flush();

    std::printf(
        "\n%s\n",
        record.c_str()
    );

    std::fflush(stdout);

    return 0;
}

struct Frame {
    unsigned int id;
    unsigned int parent;
    const char* name;
    int end_line;

    Frame(
        const char* function,
        int line
    ) :
        id(++next_id),
        parent(current_id),
        name(function),
        end_line(line)
    {
        current_id = id;
    }

    Frame(const Frame&) = delete;

    Frame& operator=(const Frame&) = delete;

    ~Frame() {
        emit(
            "leave",
            end_line,
            id,
            name,
            {}
        );

        current_id = parent;
    }
};

static int snap(
    const char* event,
    int line,
    const Frame& frame,
    std::initializer_list<S> variables
) {
    return emit(
        event,
        line,
        frame.id,
        frame.name,
        variables
    );
}

} // namespace scpp

#line 1 "main.cpp"
`;
}

// ========================================
// AST HELPERS
// ========================================

function field(node, name) {
  return node?.childForFieldName(name) || null;
}

function children(node) {
  return (node?.namedChildren || [])
    .filter((child) => child.type !== "comment");
}

function lineOf(node) {
  return node.startPosition.row + 1;
}

function endLine(node) {
  return node.endPosition.row + 1;
}

function fail(node, message) {
  throw new CppVisualizationError(
    message,
    node ? lineOf(node) : null
  );
}

function walk(node, callback) {
  callback(node);

  for (const child of children(node)) {
    walk(child, callback);
  }
}

function literal(value) {
  return JSON.stringify(String(value));
}

function identifier(node) {
  if (
    !node ||
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(node.text) ||
    node.text === "scpp" ||
    node.text.startsWith("scpp_")
  ) {
    fail(node, "Unsupported or reserved identifier.");
  }

  return node.text;
}

function normalizedType(value) {
  return String(value)
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s*::\s*/g, "::")
    .replace(/\s*<\s*/g, "<")
    .replace(/\s*>\s*/g, ">")
    .replace(/^std::/, "");
}

const SCALARS = new Set([
  "bool", "char", "signed char",
  "unsigned char", "short",
  "short int", "unsigned short",
  "unsigned short int", "int",
  "signed", "signed int",
  "unsigned", "unsigned int",
  "long", "long int",
  "unsigned long", "unsigned long int",
  "long long", "long long int",
  "unsigned long long",
  "unsigned long long int",
  "float", "double", "long double",
]);

function typeCategory(type) {
  const normalized = normalizedType(type);

  if (SCALARS.has(normalized)) {
    return "scalar";
  }

  if (normalized === "string") {
    return "string";
  }

  const container = normalized.match(
    /^(vector|stack|queue)<(.+)>$/
  );

  if (container) {
    const elementType = normalizedType(
      container[2]
    );

    if (
      SCALARS.has(elementType) ||
      elementType === "string"
    ) {
      return container[1];
    }
  }

  return null;
}

// ========================================
// DECLARATORS
// ========================================

function readDeclarator(node) {
  if (!node) return null;

  if (
    node.type === "identifier" ||
    node.type === "field_identifier"
  ) {
    return {
      name: identifier(node),
      kind: "value",
    };
  }

  if (
    node.type === "pointer_declarator" ||
    node.type === "reference_declarator"
  ) {
    const inner =
      field(node, "declarator") ||
      children(node).find(
        (child) => child.type === "identifier"
      );

    if (inner?.type !== "identifier") {
      return null;
    }

    if (
      node.type === "reference_declarator" &&
      node.text.includes("&&")
    ) {
      return null;
    }

    return {
      name: identifier(inner),

      kind:
        node.type === "pointer_declarator"
          ? "pointer"
          : "reference",
    };
  }

  if (node.type === "array_declarator") {
    const inner = field(node, "declarator");
    const size = field(node, "size");

    if (inner?.type !== "identifier") {
      return null;
    }

    if (size && !/^\d+$/.test(size.text)) {
      return null;
    }

    return {
      name: identifier(inner),
      kind: "array",
    };
  }

  return null;
}

// ========================================
// BASIC CLASS / STRUCT SUPPORT
// ========================================

function readClass(node) {
  const name = identifier(
    field(node, "name")
  );

  const body = field(node, "body");

  if (!body) {
    fail(node, "Incomplete class definition.");
  }

  let publicAccess =
    node.type === "struct_specifier";

  const fields = [];

  let allDefaultInitialized = true;

  for (const child of children(body)) {
    if (child.type === "access_specifier") {
      publicAccess =
        child.text.replace(":", "").trim() === "public";

      continue;
    }

    if (child.type !== "field_declaration") {
      fail(
        child,
        "The first object visualizer supports data-only classes and structs. Use Run code for methods or constructors."
      );
    }

    if (!publicAccess) {
      fail(
        child,
        "Only public data members are supported in this object visualization subset."
      );
    }

    const type = field(child, "type")?.text || "";

    const category = typeCategory(type);

    if (
      category !== "scalar" &&
      category !== "string"
    ) {
      fail(
        child,
        "Basic object fields must be primitive values or strings."
      );
    }

    const candidates = children(child).filter(
      (item) =>
        item.type === "field_identifier"
    );

    if (
      candidates.length !== 1 ||
      /[\*&]/.test(child.text.split("=")[0])
    ) {
      fail(
        child,
        "Use one simple public member per declaration."
      );
    }

    const member = candidates[0];

    const defaultValue =
      field(child, "default_value") ||
      field(child, "value");

    const initialized =
      Boolean(defaultValue) ||
      category === "string";

    if (!initialized) {
      allDefaultInitialized = false;
    }

    fields.push({
      name: identifier(member),
      type,
    });
  }

  if (fields.length > 8) {
    fail(
      node,
      "Object visualization supports up to eight public fields."
    );
  }

  return {
    name,
    fields,
    allDefaultInitialized,
  };
}

// ========================================
// LOCAL VARIABLES
// ========================================

function readDeclaration(node, classes) {
  const type = field(node, "type")?.text || "";

  const normalized = normalizedType(type);

  const category = typeCategory(type);

  const classInfo = classes.get(normalized);

  if (!category && !classInfo) {
    fail(
      node,
      `Unsupported C++ visualization type: ${type || "unknown"}. Use Run code.`
    );
  }

  for (const child of children(node)) {
    if (
      child.type === "storage_class_specifier" ||
      (
        child.type === "type_qualifier" &&
        child.text !== "const"
      )
    ) {
      fail(
        child,
        "Only ordinary automatic and const variables are supported."
      );
    }
  }

  const declarations = [];

  for (const child of children(node)) {
    let raw = child;
    let initialized = false;
    let initializer = null;

    if (child.type === "init_declarator") {
      raw = field(child, "declarator");

      initializer = field(child, "value");

      initialized = Boolean(initializer);

    } else if (
      ![
        "identifier",
        "pointer_declarator",
        "reference_declarator",
        "array_declarator",
      ].includes(child.type)
    ) {
      continue;
    }

    // Avoid treating the type name itself
    // as a variable declarator.
    const typeNode = field(node, "type");

    if (
      raw &&
      typeNode &&
      raw.startIndex === typeNode.startIndex &&
      raw.endIndex === typeNode.endIndex
    ) {
      continue;
    }

    const declaration = readDeclarator(raw);

    if (!declaration) {
      fail(child, "Unsupported C++ declaration.");
    }

    const { kind } = declaration;

    if (
      kind === "array" &&
      (
        category !== "scalar" ||
        initializer?.type !== "initializer_list"
      )
    ) {
      fail(
        child,
        "Use an initialized fixed-size primitive array."
      );
    }

    if (
      ["pointer", "reference"].includes(kind) &&
      (!initialized || !category)
    ) {
      fail(
        child,
        "Pointers and references must be initialized and refer to supported types."
      );
    }

    if (
      kind === "value" &&
      category === "scalar" &&
      !initialized
    ) {
      fail(
        child,
        "Initialize primitive variables before visualizing."
      );
    }

    if (classInfo) {
      if (kind !== "value") {
        fail(
          child,
          "Only direct basic objects are supported."
        );
      }

      if (
        !classInfo.allDefaultInitialized &&
        initializer?.type !== "initializer_list"
      ) {
        fail(
          child,
          "Use brace initialization for objects with fields lacking default values."
        );
      }
    }

    declarations.push({
      ...declaration,

      type:
        kind === "pointer"
          ? `${type} *`
          : kind === "reference"
            ? `${type} &`
            : type,

      classInfo,
    });
  }

  if (!declarations.length) {
    fail(
      node,
      "Unsupported declaration syntax. Try explicit types and brace initialization."
    );
  }

  return declarations;
}

// ========================================
// FUNCTION DEFINITIONS
// ========================================

function readFunction(node) {
  const raw = field(node, "declarator");

  const body = field(node, "body");

  if (
    raw?.type !== "function_declarator" ||
    body?.type !== "compound_statement"
  ) {
    fail(
      node,
      "Only ordinary standalone function definitions are supported."
    );
  }

  const name = identifier(
    field(raw, "declarator")
  );

  const parameters = field(raw, "parameters");

  const variables = [];

  for (const parameter of children(parameters)) {
    if (parameter.type !== "parameter_declaration") {
      fail(
        parameter,
        "Unsupported function parameter."
      );
    }

    const type =
      field(parameter, "type")?.text || "";

    const declarator =
      field(parameter, "declarator");

    if (type === "void" && !declarator) {
      continue;
    }

    if (!typeCategory(type)) {
      fail(
        parameter,
        "Unsupported function parameter type."
      );
    }

    const variable = readDeclarator(declarator);

    if (!variable || variable.kind === "array") {
      fail(
        parameter,
        "Unsupported parameter declarator."
      );
    }

    variables.push({
      ...variable,
      type:
        variable.kind === "pointer"
          ? `${type} *`
          : variable.kind === "reference"
            ? `${type} &`
            : type,
    });
  }

  return {
    name,
    body,
    variables,
  };
}

// ========================================
// GENERATE SNAPSHOT EXPRESSIONS
// ========================================

function snapshot(
  event,
  line,
  scope
) {
  const variables = [...scope.values()]
    .slice(-MAX_VARIABLES);

  const expressions = variables.map(
    (variable) => {
      const {
        name,
        type,
        classInfo,
      } = variable;

      if (classInfo) {
        const fields = classInfo.fields.map(
          (member) =>
            `scpp::field(${literal(member.name)},${name}.${member.name})`
        );

        return `scpp::object(${literal(name)},${literal(type)},{${fields.join(",")}})`;
      }

      return `scpp::var(${literal(name)},${literal(type)},${name})`;
    }
  );

  return `scpp::snap("${event}",${line},scpp_guard,{${expressions.join(",")}})`;
}

// ========================================
// AST INSTRUMENTATION
// ========================================

function transform(source, root, classes) {
  function addVariables(scope, variables) {
    const next = new Map(scope);

    for (const variable of variables) {
      next.set(variable.name, variable);
    }

    return next;
  }

  function replaceChildren(node, changes) {
    let result = node.text;

    const sorted = [...changes].sort(
      (a, b) =>
        b[0].startIndex - a[0].startIndex
    );

    for (const [child, text] of sorted) {
      const start =
        child.startIndex - node.startIndex;

      const end =
        child.endIndex - node.startIndex;

      result =
        result.slice(0, start) +
        text +
        result.slice(end);
    }

    return result;
  }

  function before(node, scope) {
    return snapshot(
      "line",
      lineOf(node),
      scope
    );
  }

  function after(node, scope) {
    return snapshot(
      "after",
      endLine(node),
      scope
    );
  }

  function renderBlock(
    node,
    outerScope,
    entry = ""
  ) {
    let scope = new Map(outerScope);

    let result = "{\n" + entry;

    let position = node.startIndex + 1;

    for (const child of children(node)) {
      result += source.slice(
        position,
        child.startIndex
      );

      if (child.type === "declaration") {
        const declarations =
          readDeclaration(child, classes);

        result += before(child, scope) + ";\n";

        result += child.text + "\n";

        scope = addVariables(
          scope,
          declarations
        );

        result += after(child, scope) + ";\n";

      } else {
        result += renderStatement(
          child,
          scope
        );
      }

      position = child.endIndex;
    }

    result += source.slice(
      position,
      node.endIndex - 1
    );

    result += "\n" +
      after(node, scope) +
      ";\n}";

    return result;
  }

  function renderBranch(node, scope) {
    if (!node) {
      fail(node, "Missing statement body.");
    }

    if (node.type === "compound_statement") {
      return renderBlock(node, scope);
    }

    return "{\n" +
      renderStatement(
        node,
        new Map(scope)
      ) +
      "\n}";
  }

  function conditionExpression(node) {
    if (!node) return "true";

    if (node.type === "condition_clause") {
      const value =
        field(node, "value") ||
        children(node)[0];

      if (
        !value ||
        children(node).some(
          (child) =>
            child.type === "declaration" ||
            child.type === "init_statement"
        )
      ) {
        fail(
          node,
          "Declarations inside conditions are not supported."
        );
      }

      return value.text;
    }

    return node.text;
  }

  function conditionHook(
    condition,
    owner,
    scope
  ) {
    return `(${before(owner,scope)},(${conditionExpression(condition)}))`;
  }

  function renderStatement(node, scope) {
    switch (node.type) {
      case "compound_statement":
        return renderBlock(node, scope);

      case "expression_statement":
        return before(node, scope) +
          ";\n" +
          node.text +
          "\n" +
          after(node, scope) +
          ";\n";

      case "return_statement":
      case "break_statement":
      case "continue_statement":
        return before(node, scope) +
          ";\n" +
          node.text +
          "\n";

      case "if_statement": {
        const condition =
          field(node, "condition");

        const consequence =
          field(node, "consequence");

        const alternative =
          field(node, "alternative");

        let result =
          "if " +
          conditionHook(
            condition,
            node,
            scope
          ) +
          renderBranch(consequence, scope);

        if (alternative) {
          const branch =
            alternative.type === "else_clause"
              ? children(alternative)[0]
              : alternative;

          result += " else " +
            renderBranch(branch, scope);
        }

        return result + "\n";
      }

      case "while_statement": {
        return "while " +
          conditionHook(
            field(node, "condition"),
            node,
            scope
          ) +
          renderBranch(
            field(node, "body"),
            scope
          ) +
          "\n";
      }

      case "do_statement": {
        return "do " +
          renderBranch(
            field(node, "body"),
            scope
          ) +
          " while " +
          conditionHook(
            field(node, "condition"),
            node,
            scope
          ) +
          ";\n";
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

        let loopScope = new Map(scope);

        if (initializer?.type === "declaration") {
          loopScope = addVariables(
            loopScope,
            readDeclaration(initializer, classes)
          );
        }

        const init = (
          initializer?.text || ""
        ).replace(/;\s*$/, "");

        return `for(${init};` +
          conditionHook(
            condition,
            node,
            loopScope
          ) +
          `;${update?.text || ""})` +
          renderBranch(body, loopScope) +
          "\n";
      }

      case "for_range_loop": {
        const type = field(node, "type")?.text || "";

        const declarator = readDeclarator(
          field(node, "declarator")
        );

        const body = field(node, "body");

        if (
          !declarator ||
          !body ||
          declarator.kind === "pointer" ||
          declarator.kind === "array" ||
          (
            !typeCategory(type) &&
            type !== "auto"
          )
        ) {
          fail(node, "Unsupported range-for declaration.");
        }

        const loopScope = addVariables(
          scope,
          [{
            ...declarator,
            type:
              declarator.kind === "reference"
                ? `${type} &`
                : type,
          }]
        );

        const prefix = source.slice(
          node.startIndex,
          body.startIndex
        );

        return before(node, scope) +
          ";\n" +
          prefix +
          "{\n" +
          snapshot(
            "line",
            lineOf(node),
            loopScope
          ) +
          ";\n" +
          renderBranch(body, loopScope) +
          "\n}\n";
      }

      default:
        fail(
          node,
          `Unsupported C++ statement: ${node.type}. Use Run code.`
        );
    }
  }

  const replacements = [];

  for (const node of children(root)) {
    if (
      [
        "preproc_include",
        "using_declaration",
        "using_directive",
        "class_specifier",
        "struct_specifier",
      ].includes(node.type)
    ) {
      continue;
    }

    if (node.type === "function_definition") {
      const fn = readFunction(node);

      const scope = addVariables(
        new Map(),
        fn.variables
      );

      const entry =
        `scpp::Frame scpp_guard(${literal(fn.name)},${endLine(fn.body)});\n` +
        snapshot(
          "call",
          lineOf(node),
          scope
        ) +
        ";\n";

      const body = renderBlock(
        fn.body,
        scope,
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

    // Some grammar versions wrap class
    // definitions in declaration nodes.
    if (
      node.type === "declaration" &&
      children(node).some(
        (child) =>
          child.type === "class_specifier" ||
          child.type === "struct_specifier"
      ) &&
      !children(node).some(
        (child) =>
          child.type === "init_declarator" ||
          child.type === "identifier"
      )
    ) {
      continue;
    }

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
      "Unsupported file-scope declaration. Use includes, simple data classes and standalone functions."
    );
  }

  return replaceChildren(
    root,
    replacements
  );
}

// ========================================
// PUBLIC INSTRUMENTATION API
// ========================================

export async function instrumentCpp(source) {
  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new CppVisualizationError(
      "Please enter C++ source code."
    );
  }

  if (source.length > MAX_SOURCE) {
    throw new CppVisualizationError(
      "C++ visualization supports source code up to 6000 characters."
    );
  }

  if (/[^\x00-\x7F]/.test(source)) {
    throw new CppVisualizationError(
      "The initial C++ visualizer supports ASCII source text only."
    );
  }

  const parser = await getParser();

  const tree = parser.parse(source);

  if (!tree) {
    throw new CppVisualizationError(
      "Unable to parse C++ source."
    );
  }

  try {
    const root = tree.rootNode;

    if (root.hasError) {
      let invalid = root;

      walk(root, (node) => {
        if (
          node.type === "ERROR" ||
          node.isMissing
        ) {
          invalid = node;
        }
      });

      fail(
        invalid,
        "C++ syntax could not be parsed. Check declarations, semicolons and brackets."
      );
    }

    const classes = new Map();

    let hasMain = false;

    walk(root, (node) => {
      if (
        [
          "identifier",
          "namespace_identifier",
          "type_identifier",
        ].includes(node.type) &&
        (
          node.text === "scpp" ||
          node.text.startsWith("scpp_")
        )
      ) {
        fail(node, "Reserved visualization identifier.");
      }

      if (
        node.type.startsWith("preproc_") &&
        node.type !== "preproc_include"
      ) {
        fail(
          node,
          "Macros and conditional preprocessing are not supported."
        );
      }

      if ([
        "goto_statement",
        "labeled_statement",
        "switch_statement",
        "case_statement",
        "try_statement",
        "throw_statement",
        "lambda_expression",
        "template_declaration",
        "union_specifier",
        "enum_specifier",
        "namespace_definition",
        "type_definition",
        "alias_declaration",
        "new_expression",
        "delete_expression",
        "asm_statement",
      ].includes(node.type)) {
        fail(
          node,
          `Unsupported visualization construct: ${node.type}. Use Run code.`
        );
      }

      if (
        node.type === "class_specifier" ||
        node.type === "struct_specifier"
      ) {
        if (
          field(node, "body") &&
          field(node, "name")
        ) {
          const info = readClass(node);

          classes.set(info.name, info);
        }
      }

      if (node.type === "function_definition") {
        if (readFunction(node).name === "main") {
          hasMain = true;
        }
      }
    });

    if (!hasMain) {
      fail(root, "A main() function is required.");
    }

    const marker = "SCPP_" +
      crypto.randomUUID().replace(/-/g, "");

    const transformed = transform(
      source,
      root,
      classes
    );

    const code =
      runtimeHeader(marker) +
      transformed;

    if (code.length > MAX_GENERATED) {
      throw new CppVisualizationError(
        "Instrumented C++ source exceeds the existing compiler's size limit. Try a smaller program."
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
