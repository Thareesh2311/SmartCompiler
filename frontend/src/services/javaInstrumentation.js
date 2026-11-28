
const MAX_SOURCE = 6000;
const MAX_GENERATED = 20000;
const MAX_VARIABLES = 12;

let parserPromise = null;

export class JavaVisualizationError extends Error {
  constructor(message, line = null) {
    super(message);

    this.name = "JavaVisualizationError";
    this.line = line;
  }
}

// ========================================
// TREE-SITTER JAVA INITIALIZATION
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
        `${base}parsers/tree-sitter-java.wasm`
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
// JAVA TRACE RUNTIME
// ========================================

function runtimeSource(marker, classNames) {
  const allowedClasses = classNames
    .map((name) => JSON.stringify(name))
    .join(",");

  return String.raw`

final class SCJavaTrace {

    private static final int MAX_EVENTS = 100;
    private static final int MAX_BYTES = 12000;
    private static final int MAX_ITEMS = 12;
    private static final int MAX_DEPTH = 2;

    private static int events = 0;
    private static int bytes = 0;
    private static int nextId = 0;

    private static final String MARKER =
        "${marker}";

    private static final java.util.Set<String> OBJECT_TYPES =
        new java.util.HashSet<String>(
            java.util.Arrays.asList(
                new String[]{${allowedClasses}}
            )
        );

    static final class Frame {
        final int id;
        final String name;
        int line;
        boolean failed;

        Frame(String name, int line) {
            this.id = ++nextId;
            this.name = name;
            this.line = line;
        }
    }

    // ------------------------------------
    // JSON ENCODING
    // ------------------------------------

    private static String quote(String value) {
        StringBuilder out = new StringBuilder("\"");

        String digits = "0123456789abcdef";

        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);

            if (c == '"' || c == '\\') {
                out.append('\\').append(c);

            } else if (c < 32 || c > 126) {
                out.append("\\u");

                out.append(digits.charAt((c >> 12) & 15));
                out.append(digits.charAt((c >> 8) & 15));
                out.append(digits.charAt((c >> 4) & 15));
                out.append(digits.charAt(c & 15));

            } else {
                out.append(c);
            }
        }

        return out.append('"').toString();
    }

    private static String simple(
        String type,
        String jsonValue
    ) {
        return "{\"type\":" + quote(type) +
            ",\"value\":" + jsonValue + "}";
    }

    private static String text(String value) {
        boolean truncated = value.length() > 160;

        String part = value.substring(
            0,
            Math.min(160, value.length())
        );

        return "{\"type\":\"string\",\"value\":" +
            quote(part) +
            ",\"truncated\":" + truncated + "}";
    }

    private static String collection(
        String name,
        int length,
        String items,
        boolean truncated
    ) {
        return "{\"type\":\"array\",\"container\":" +
            quote(name) +
            ",\"length\":" + length +
            ",\"items\":[" + items +
            "],\"truncated\":" + truncated + "}";
    }

    private static String entry(
        String key,
        String value
    ) {
        return "{\"key\":" + key +
            ",\"value\":" + value + "}";
    }

    private static String opaque(Object value) {
        return simple(
            "object",
            quote("<" + value.getClass().getSimpleName() + ">")
        );
    }

    // ------------------------------------
    // BOUNDED OBJECT SERIALIZATION
    // ------------------------------------

    private static String data(
        Object value,
        int depth,
        java.util.IdentityHashMap<Object, Boolean> seen,
        int[] budget
    ) {
        if (--budget[0] < 0) {
            return simple("limited", quote("<snapshot limit>"));
        }

        if (value == null) {
            return simple("null", "null");
        }

        Class<?> type = value.getClass();

        if (type == Boolean.class) {
            return simple("boolean", value.toString());
        }

        if (type == Character.class) {
            return simple("char", quote(value.toString()));
        }

        if (
            type == Byte.class ||
            type == Short.class ||
            type == Integer.class ||
            type == Long.class
        ) {
            long n = ((Number)value).longValue();

            String number = Long.toString(n);

            if (
                n > 9007199254740991L ||
                n < -9007199254740991L
            ) {
                number = quote(number);
            }

            return simple(
                type.getSimpleName(),
                number
            );
        }

        if (
            type == Float.class ||
            type == Double.class
        ) {
            double n = ((Number)value).doubleValue();

            String number =
                Double.isNaN(n) || Double.isInfinite(n)
                    ? quote(Double.toString(n))
                    : value.toString();

            return simple(
                type.getSimpleName(),
                number
            );
        }

        if (type == String.class) {
            return text((String)value);
        }

        if (depth >= MAX_DEPTH) {
            return opaque(value);
        }

        if (seen.containsKey(value)) {
            return simple(
                "reference",
                quote("<circular reference>")
            );
        }

        seen.put(value, Boolean.TRUE);

        try {
            // Java primitive and object arrays.

            if (type.isArray()) {
                int length =
                    java.lang.reflect.Array.getLength(value);

                StringBuilder items = new StringBuilder();

                int count = Math.min(length, MAX_ITEMS);

                for (int i = 0; i < count; i++) {
                    if (i > 0) items.append(',');

                    Object element =
                        java.lang.reflect.Array.get(value, i);

                    items.append(
                        data(element, depth + 1, seen, budget)
                    );
                }

                return collection(
                    type.getSimpleName(),
                    length,
                    items.toString(),
                    length > MAX_ITEMS
                );
            }

            // Use exact supported collection classes.
            // Avoid invoking methods on unknown subclasses.

            if (
                type == java.util.ArrayList.class ||
                type == java.util.Stack.class ||
                type == java.util.LinkedList.class
            ) {
                java.util.List<?> list =
                    (java.util.List<?>)value;

                int length = list.size();

                int count = Math.min(length, MAX_ITEMS);

                boolean stack =
                    type == java.util.Stack.class;

                StringBuilder items = new StringBuilder();

                for (int i = 0; i < count; i++) {
                    if (i > 0) items.append(',');

                    int index =
                        stack ? length - 1 - i : i;

                    items.append(
                        data(
                            list.get(index),
                            depth + 1,
                            seen,
                            budget
                        )
                    );
                }

                String name =
                    stack
                        ? "Java Stack (top first)"
                        : type == java.util.LinkedList.class
                            ? "Java LinkedList (front first)"
                            : "Java ArrayList";

                return collection(
                    name,
                    length,
                    items.toString(),
                    length > MAX_ITEMS
                );
            }

            // FIFO queue / deque snapshots.

            if (type == java.util.ArrayDeque.class) {
                java.util.ArrayDeque<?> queue =
                    (java.util.ArrayDeque<?>)value;

                int length = queue.size();

                StringBuilder items = new StringBuilder();

                int count = 0;

                for (Object item : queue) {
                    if (count >= MAX_ITEMS) break;

                    if (count > 0) items.append(',');

                    items.append(
                        data(
                            item,
                            depth + 1,
                            seen,
                            budget
                        )
                    );

                    count++;
                }

                return collection(
                    "Java ArrayDeque (front first)",
                    length,
                    items.toString(),
                    length > MAX_ITEMS
                );
            }

            // HashMap key/value snapshots.

            if (
                type == java.util.HashMap.class ||
                type == java.util.LinkedHashMap.class
            ) {
                java.util.Map<?, ?> map =
                    (java.util.Map<?, ?>)value;

                StringBuilder items = new StringBuilder();

                int count = 0;

                for (
                    java.util.Map.Entry<?, ?> item :
                    map.entrySet()
                ) {
                    if (count >= MAX_ITEMS) break;

                    if (count > 0) items.append(',');

                    items.append(
                        entry(
                            data(
                                item.getKey(),
                                depth + 1,
                                seen,
                                budget
                            ),
                            data(
                                item.getValue(),
                                depth + 1,
                                seen,
                                budget
                            )
                        )
                    );

                    count++;
                }

                return "{\"type\":\"object\",\"container\":" +
                    quote(type.getSimpleName()) +
                    ",\"length\":" + map.size() +
                    ",\"items\":[" + items.toString() +
                    "],\"truncated\":" +
                    (map.size() > MAX_ITEMS) + "}";
            }

            // Inspect public instance fields only on
            // classes declared in the submitted program.

            if (
                OBJECT_TYPES.contains(
                    type.getSimpleName()
                )
            ) {
                java.lang.reflect.Field[] fields =
                    type.getFields();

                StringBuilder items = new StringBuilder();

                int count = 0;
                int total = 0;

                for (java.lang.reflect.Field f : fields) {
                    int modifiers = f.getModifiers();

                    if (
                        java.lang.reflect.Modifier
                            .isStatic(modifiers) ||
                        f.isSynthetic()
                    ) {
                        continue;
                    }

                    total++;

                    if (count >= MAX_ITEMS) continue;

                    Object fieldValue;

                    try {
                        fieldValue = f.get(value);

                    } catch (IllegalAccessException ex) {
                        continue;
                    }

                    if (count > 0) items.append(',');

                    items.append(
                        entry(
                            simple("string", quote(f.getName())),
                            data(
                                fieldValue,
                                depth + 1,
                                seen,
                                budget
                            )
                        )
                    );

                    count++;
                }

                return "{\"type\":\"object\",\"declaredType\":" +
                    quote(type.getSimpleName()) +
                    ",\"items\":[" + items.toString() +
                    "],\"truncated\":" +
                    (total > count) + "}";
            }

            // Scanner, custom collections and other
            // unknown objects remain opaque.

            return opaque(value);

        } finally {
            seen.remove(value);
        }
    }

    // ------------------------------------
    // VARIABLE SNAPSHOT
    // ------------------------------------

    static String var(
        String name,
        String declaredType,
        Object value
    ) {
        String item = data(
            value,
            0,
            new java.util.IdentityHashMap<Object, Boolean>(),
            new int[]{60}
        );

        item =
            item.substring(0, item.length() - 1) +
            ",\"declaredType\":" +
            quote(declaredType) + "}";

        return "{\"name\":" + quote(name) +
            ",\"data\":" + item + "}";
    }

    // ------------------------------------
    // TRACE OUTPUT AND LIMITS
    // ------------------------------------

    private static void limit() {
        System.out.println();
        System.out.println(MARKER + "|LIMIT");
        System.out.flush();

        System.exit(0);
    }

    private static void emit(
        String event,
        Frame frame,
        int line,
        String payload
    ) {
        String record =
            MARKER + "|" +
            event + "|" +
            line + "|" +
            frame.id + "|" +
            frame.name + "|" +
            payload;

        if (
            events >= MAX_EVENTS ||
            bytes + record.length() + 2 > MAX_BYTES
        ) {
            limit();
        }

        events++;
        bytes += record.length() + 2;

        System.out.println();
        System.out.println(record);
        System.out.flush();
    }

    static Frame enter(
        String name,
        int line,
        String... variables
    ) {
        Frame frame = new Frame(name, line);

        snap(
            "call",
            frame,
            line,
            variables
        );

        return frame;
    }

    static void snap(
        String event,
        Frame frame,
        int line,
        String... variables
    ) {
        frame.line = line;

        StringBuilder payload = new StringBuilder("[");

        for (int i = 0; i < variables.length; i++) {
            if (i > 0) payload.append(',');

            payload.append(variables[i]);
        }

        payload.append(']');

        emit(
            event,
            frame,
            line,
            payload.toString()
        );
    }

    static void exception(
        Frame frame,
        Throwable error
    ) {
        frame.failed = true;

        String message = error.getMessage();

        if (message == null) message = "";

        message = message.substring(
            0,
            Math.min(300, message.length())
        );

        String payload =
            "{\"type\":" +
            quote(error.getClass().getSimpleName()) +
            ",\"message\":" +
            quote(message) + "}";

        emit(
            "exception",
            frame,
            frame.line,
            payload
        );
    }

    static void leave(
        Frame frame,
        int line
    ) {
        emit(
            frame.failed ? "failed_leave" : "leave",
            frame,
            line,
            "[]"
        );
    }
}
`;
}

// ========================================
// AST HELPERS
// ========================================

function field(node, name) {
  return node?.childForFieldName(name) || null;
}

function children(node) {
  return (node?.namedChildren || []).filter(
    (child) =>
      child.type !== "line_comment" &&
      child.type !== "block_comment" &&
      child.type !== "comment"
  );
}

function lineOf(node) {
  return node.startPosition.row + 1;
}

function endLineOf(node) {
  return node.endPosition.row + 1;
}

function fail(node, message) {
  throw new JavaVisualizationError(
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

function nameOf(node) {
  if (
    !node ||
    !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(node.text)
  ) {
    fail(node, "Unsupported Java identifier.");
  }

  return node.text;
}

function modifiersOf(node) {
  return children(node).find(
    (child) => child.type === "modifiers"
  )?.text || "";
}

function addVariables(scope, variables) {
  const next = new Map(scope);

  for (const variable of variables) {
    next.set(variable.name, variable);
  }

  return next;
}

// ========================================
// LOCAL DECLARATIONS
// ========================================

function readDeclaration(node) {
  const type =
    field(node, "type")?.text || "unknown";

  const variables = [];

  for (const child of children(node)) {
    if (child.type !== "variable_declarator") {
      continue;
    }

    const name = nameOf(
      field(child, "name")
    );

    const initializer = field(
      child,
      "value"
    );

    if (!initializer) {
      fail(
        child,
        "Initialize local variables before visualizing. Example: int count = 0;"
      );
    }

    const dimensions =
      field(child, "dimensions")?.text || "";

    variables.push({
      name,

      type: type + dimensions,

      expression: name,
    });
  }

  if (!variables.length) {
    fail(
      node,
      "Unsupported local variable declaration."
    );
  }

  return variables;
}

function readParameters(node) {
  const variables = [];

  for (const parameter of children(node)) {
    if (parameter.type !== "formal_parameter") {
      fail(
        parameter,
        "Only ordinary Java method parameters are supported."
      );
    }

    const name = nameOf(
      field(parameter, "name")
    );

    const type =
      field(parameter, "type")?.text ||
      "parameter";

    const dimensions =
      field(parameter, "dimensions")?.text || "";

    variables.push({
      name,

      type: type + dimensions,

      expression: name,
    });
  }

  return variables;
}

// ========================================
// SNAPSHOT CODE GENERATION
// ========================================

function snapshotArguments(scope) {
  return [...scope.values()]
    .slice(-MAX_VARIABLES)
    .map((variable) => {
      return (
        `SCJavaTrace.var(` +
        `${literal(variable.name)},` +
        `${literal(variable.type)},` +
        `${variable.expression})`
      );
    });
}

function snapshot(event, line, scope) {
  const args = snapshotArguments(scope);

  return (
    `SCJavaTrace.snap(` +
    `${literal(event)},` +
    `scj_frame,${line}` +
    (args.length ? "," + args.join(",") : "") +
    `)`
  );
}

// ========================================
// JAVA SOURCE TRANSFORMATION
// ========================================

function transformSource(source, root) {
  function before(node, scope) {
    return snapshot(
      "line",
      lineOf(node),
      scope
    ) + ";\n";
  }

  function after(node, scope) {
    return snapshot(
      "after",
      endLineOf(node),
      scope
    ) + ";\n";
  }

  function renderBlock(node, initialScope) {
    let scope = new Map(initialScope);

    let result = "{\n";

    let position = node.startIndex + 1;

    for (const child of children(node)) {
      result += source.slice(
        position,
        child.startIndex
      );

      if (child.type === "local_variable_declaration") {
        const variables =
          readDeclaration(child);

        result += before(child, scope);

        result += child.text + "\n";

        scope = addVariables(
          scope,
          variables
        );

        result += after(child, scope);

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

    // Do not add unconditional end-of-block
    // hooks, which could be unreachable after
    // return, throw or break.

    return result + "\n}";
  }

  function renderBranch(node, scope) {
    if (!node) {
      fail(node, "Missing Java statement body.");
    }

    if (node.type === "block") {
      return renderBlock(node, scope);
    }

    return (
      "{\n" +
      renderStatement(
        node,
        new Map(scope)
      ) +
      "\n}"
    );
  }

  function loopBody(
    owner,
    body,
    scope
  ) {
    return (
      "{\n" +
      snapshot(
        "line",
        lineOf(owner),
        scope
      ) +
      ";\n" +
      renderBranch(body, scope) +
      "\n}"
    );
  }

  // --------------------------------------
  // TRY / CATCH / FINALLY
  // --------------------------------------

  function renderTry(node, scope) {
    const body = field(node, "body");

    if (!body) {
      fail(node, "Unsupported try statement.");
    }

    let result =
      before(node, scope) +
      "try " +
      renderBlock(body, scope);

    for (const child of children(node)) {
      if (child.type === "catch_clause") {
        const parameter =
          children(child).find(
            (item) =>
              item.type === "catch_formal_parameter"
          );

        const block =
          field(child, "body") ||
          children(child).find(
            (item) => item.type === "block"
          );

        if (!parameter || !block) {
          fail(child, "Unsupported catch clause.");
        }

        const name = nameOf(
          field(parameter, "name")
        );

        const catchScope = addVariables(
          scope,
          [{
            name,
            type: "caught exception",
            expression: name,
          }]
        );

        result +=
          ` catch (${parameter.text}) ` +
          "{\n" +
          snapshot(
            "caught",
            lineOf(child),
            catchScope
          ) +
          ";\n" +
          renderBlock(block, catchScope) +
          "\n}";

      } else if (child.type === "finally_clause") {
        const block =
          children(child).find(
            (item) => item.type === "block"
          );

        if (!block) {
          fail(child, "Unsupported finally clause.");
        }

        result +=
          " finally " +
          renderBlock(block, scope);
      }
    }

    return result + "\n";
  }

  // --------------------------------------
  // STATEMENTS AND LOOPS
  // --------------------------------------

  function renderStatement(node, scope) {
    switch (node.type) {
      case "block":
        return renderBlock(node, scope);

      case "expression_statement":
        return (
          before(node, scope) +
          node.text +
          "\n" +
          after(node, scope)
        );

      case "return_statement":
      case "throw_statement":
      case "break_statement":
      case "continue_statement":
      case "assert_statement":
        return (
          before(node, scope) +
          node.text +
          "\n"
        );

      case "empty_statement":
        return node.text;

      case "if_statement": {
        const condition =
          field(node, "condition");

        const consequence =
          field(node, "consequence");

        const alternative =
          field(node, "alternative");

        let result =
          before(node, scope) +
          `if (${condition.text}) ` +
          renderBranch(consequence, scope);

        if (alternative) {
          result +=
            " else " +
            renderBranch(alternative, scope);
        }

        return result + "\n";
      }

      case "while_statement":
      case "for_statement":
      case "enhanced_for_statement": {
        const body = field(node, "body");

        if (!body) {
          fail(node, "Missing loop body.");
        }

        let loopScope = new Map(scope);

        if (node.type === "for_statement") {
          const init =
            field(node, "init");

          if (
            init?.type ===
            "local_variable_declaration"
          ) {
            loopScope = addVariables(
              loopScope,
              readDeclaration(init)
            );
          }
        }

        if (node.type === "enhanced_for_statement") {
          const name = nameOf(
            field(node, "name")
          );

          const type =
            field(node, "type")?.text ||
            "loop element";

          loopScope = addVariables(
            loopScope,
            [{
              name,
              type,
              expression: name,
            }]
          );
        }

        const prefix = source.slice(
          node.startIndex,
          body.startIndex
        );

        // Keep the original loop condition and
        // update expression intact, preserving
        // normal evaluation and continue behavior.

        return (
          before(node, scope) +
          prefix +
          loopBody(
            node,
            body,
            loopScope
          ) +
          "\n"
        );
      }

      case "do_statement": {
        const body = field(node, "body");

        const suffix = source.slice(
          body.endIndex,
          node.endIndex
        );

        return (
          before(node, scope) +
          "do " +
          loopBody(
            node,
            body,
            scope
          ) +
          suffix +
          "\n"
        );
      }

      case "try_statement":
        return renderTry(node, scope);

      default:
        fail(
          node,
          `Unsupported Java visualization statement: ${node.type}. Use normal Run code.`
        );
    }
  }

  // --------------------------------------
  // METHOD INSTRUMENTATION
  // --------------------------------------

  function renderMethod(node) {
    const body = field(node, "body");

    if (!body) {
      return null;
    }

    if (body.type !== "block") {
      fail(
        node,
        "Unsupported Java method body."
      );
    }

    const name = nameOf(
      field(node, "name")
    );

    const parameters = readParameters(
      field(node, "parameters")
    );

    const isStatic =
      /\bstatic\b/.test(
        modifiersOf(node)
      );

    let scope = addVariables(
      new Map(),
      parameters
    );

    if (!isStatic) {
      scope = addVariables(
        scope,
        [{
          name: "this",
          type: "instance",
          expression: "this",
        }]
      );
    }

    const args = snapshotArguments(scope);

    const entry =
      `SCJavaTrace.Frame scj_frame = ` +
      `SCJavaTrace.enter(${literal(name)},` +
      `${lineOf(node)}` +
      (args.length ? "," + args.join(",") : "") +
      `);\n`;

    const transformed = renderBlock(
      body,
      scope
    );

    // Preserve original return expressions.
    // Java's precise rethrow analysis permits
    // rethrowing exceptions declared by the
    // original method.

    return (
      "{\n" +
      entry +
      "try " +
      transformed +
      "\ncatch (Throwable scj_error) {\n" +
      "SCJavaTrace.exception(scj_frame, scj_error);\n" +
      "throw scj_error;\n" +
      "}\nfinally {\n" +
      `SCJavaTrace.leave(scj_frame,${endLineOf(body)});\n` +
      "}\n}"
    );
  }

  const replacements = [];

  walk(root, (node) => {
    if (node.type !== "method_declaration") {
      return;
    }

    const body = field(node, "body");

    const transformed =
      renderMethod(node);

    if (body && transformed !== null) {
      replacements.push({
        start: body.startIndex,
        end: body.endIndex,
        text: transformed,
      });
    }
  });

  replacements.sort(
    (a, b) => b.start - a.start
  );

  let result = source;

  let previousStart = source.length;

  for (const replacement of replacements) {
    if (replacement.end > previousStart) {
      throw new JavaVisualizationError(
        "Nested method instrumentation is not supported."
      );
    }

    result =
      result.slice(0, replacement.start) +
      replacement.text +
      result.slice(replacement.end);

    previousStart = replacement.start;
  }

  return result;
}

// ========================================
// PUBLIC INSTRUMENTATION API
// ========================================

export async function instrumentJava(source) {
  if (
    typeof source !== "string" ||
    !source.trim()
  ) {
    throw new JavaVisualizationError(
      "Please enter Java source code."
    );
  }

  if (source.length > MAX_SOURCE) {
    throw new JavaVisualizationError(
      "Java visualization supports source code up to 6000 characters."
    );
  }

  if (/[^\x00-\x7F]/.test(source)) {
    throw new JavaVisualizationError(
      "The initial Java visualizer supports ASCII source text only."
    );
  }

  // Java processes Unicode escapes before
  // tokenization. Reject them to avoid a
  // mismatch with the parser's source tree.

  if (/\\u+[0-9a-fA-F]{4}/.test(source)) {
    throw new JavaVisualizationError(
      "Unicode escapes are not supported by Java visualization."
    );
  }

  const parser = await getParser();

  const tree = parser.parse(source);

  if (!tree) {
    throw new JavaVisualizationError(
      "Unable to parse Java source."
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
        "Java syntax could not be parsed. Check brackets, declarations and semicolons."
      );
    }

    const classNames = new Set();

    let hasMain = false;

    walk(root, (node) => {
      if (
        [
          "identifier",
          "type_identifier",
        ].includes(node.type) &&
        (
          node.text === "SCJavaTrace" ||
          node.text.startsWith("scj_")
        )
      ) {
        fail(
          node,
          "Reserved visualization identifier."
        );
      }

      if ([
        "package_declaration",
        "lambda_expression",
        "method_reference",
        "switch_expression",
        "switch_statement",
        "labeled_statement",
        "synchronized_statement",
        "try_with_resources_statement",
        "enum_declaration",
        "record_declaration",
        "interface_declaration",
        "annotation_type_declaration",
      ].includes(node.type)) {
        fail(
          node,
          `Unsupported visualization construct: ${node.type}. Use Run code.`
        );
      }

      if (node.type === "class_declaration") {
        const name = nameOf(
          field(node, "name")
        );

        // Support top-level classes and member
        // classes, not method-local classes.

        if (
          node.parent?.type !== "program" &&
          node.parent?.type !== "class_body"
        ) {
          fail(
            node,
            "Local classes are not supported."
          );
        }

        classNames.add(name);
      }

      if (node.type === "object_creation_expression") {
        if (
          children(node).some(
            (child) => child.type === "class_body"
          )
        ) {
          fail(
            node,
            "Anonymous classes are not supported."
          );
        }
      }

      if (node.type === "method_declaration") {
        const name =
          field(node, "name")?.text;

        if (
          name === "main" &&
          /\bstatic\b/.test(
            modifiersOf(node)
          ) &&
          field(node, "body")
        ) {
          hasMain = true;
        }
      }

      // This does not implement a security
      // sandbox. Reject obvious concurrency
      // constructs in the educational subset.

      if (
        node.type === "type_identifier" &&
        [
          "Thread",
          "Runnable",
          "ExecutorService",
          "CompletableFuture",
        ].includes(node.text)
      ) {
        fail(
          node,
          "Concurrent Java execution is outside the visualization subset."
        );
      }
    });

    if (!hasMain) {
      fail(
        root,
        "A static main() method is required."
      );
    }

    const marker =
      "SCJAVA_" +
      crypto.randomUUID().replace(/-/g, "");

    const transformed = transformSource(
      source,
      root
    );

    const code =
      transformed +
      "\n\n" +
      runtimeSource(
        marker,
        [...classNames]
      );

    if (code.length > MAX_GENERATED) {
      throw new JavaVisualizationError(
        "Instrumented Java source exceeds the compiler source size limit. Try a smaller program."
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
