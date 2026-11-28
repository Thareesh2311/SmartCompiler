import Babel from "@babel/standalone";

const {
  parser,
  traverse: traversePackage,
  generator,
  types: t,
} = Babel.packages;

const parse = parser.parse;

const traverse =
  traversePackage.default || traversePackage;

const generate =
  generator.default || generator;

const MAX_STEPS = 500;
const MAX_TRACE_SIZE = 4_000_000;
const MAX_OUTPUT = 4000;
const MAX_VARIABLES = 20;
const MAX_ITEMS = 24;
const MAX_STACK = 10;
const MAX_DEPTH = 3;

class TraceLimitError extends Error {
  constructor(message) {
    super(message);
    this.name = "TraceLimitError";
  }
}

class UnsupportedCodeError extends Error {
  constructor(message, line = null) {
    super(message);
    this.name = "UnsupportedCodeError";
    this.line = line;
  }
}

// ========================================
// AST INSTRUMENTATION
// ========================================

function instrumentCode(source) {
  const ast = parse(source, {
    sourceType: "script",
    allowReturnOutsideFunction: false,
    allowAwaitOutsideFunction: false,
    errorRecovery: false,
  });

  const sourceLines = source.split("\n").length;

  let apiId;

  // Reject language features that cannot
  // be traced reliably by this implementation.

  traverse(ast, {
    Program(path) {
      apiId = path.scope.generateUidIdentifier(
        "smartTrace"
      );
    },

    Function(path) {
      if (
        path.node.async ||
        path.node.generator
      ) {
        throw new UnsupportedCodeError(
          "Async functions and generators are not supported by the visualizer yet.",
          path.node.loc?.start.line
        );
      }
    },

    Class(path) {
      throw new UnsupportedCodeError(
        "Class visualization is not supported yet. Use normal Run code.",
        path.node.loc?.start.line
      );
    },

    AwaitExpression(path) {
      throw new UnsupportedCodeError(
        "Await is not supported in synchronous visualization.",
        path.node.loc?.start.line
      );
    },

    WithStatement(path) {
      throw new UnsupportedCodeError(
        "The with statement cannot be instrumented reliably.",
        path.node.loc?.start.line
      );
    },

    CallExpression(path) {
      const callee = path.node.callee;

      if (
        t.isIdentifier(callee, {
          name: "eval",
        }) ||
        callee.type === "Import"
      ) {
        throw new UnsupportedCodeError(
          "Dynamic evaluation and imports are not supported in visualization.",
          path.node.loc?.start.line
        );
      }
    },

    ImportExpression(path) {
      throw new UnsupportedCodeError(
        "Dynamic imports are not supported in visualization.",
        path.node.loc?.start.line
      );
    },

    LabeledStatement(path) {
      throw new UnsupportedCodeError(
        "Labeled statements are not supported in visualization yet.",
        path.node.loc?.start.line
      );
    },
  });

  // Normalize single-statement branches
  // and loop bodies into blocks.

  traverse(ast, {
    IfStatement(path) {
      const node = path.node;

      if (!t.isBlockStatement(node.consequent)) {
        node.consequent = t.blockStatement([
          node.consequent,
        ]);
      }

      if (
        node.alternate &&
        !t.isBlockStatement(node.alternate)
      ) {
        node.alternate = t.blockStatement([
          node.alternate,
        ]);
      }
    },

    Loop(path) {
      if (!t.isBlockStatement(path.node.body)) {
        path.node.body = t.blockStatement([
          path.node.body,
        ]);
      }
    },

    ArrowFunctionExpression(path) {
      if (!t.isBlockStatement(path.node.body)) {
        const original = path.node.body;

        const returnNode =
          t.returnStatement(original);

        returnNode.loc = original.loc;

        path.node.body = t.blockStatement([
          returnNode,
        ]);

        path.node.expression = false;
      }
    },
  });

  // Build lexical bindings again after
  // normalizing the source tree.

  traverse(ast, {
    Program(path) {
      path.scope.crawl();
    },
  });

  function apiCall(method, args = []) {
    return t.callExpression(
      t.memberExpression(
        t.cloneNode(apiId),
        t.identifier(method)
      ),
      args
    );
  }

  function getBindings(path, localOnly = false) {
    const all = path.scope.getAllBindings();

    const functionScope =
      path.scope.getFunctionParent();

    return Object.entries(all)
      .filter(([name, binding]) => {
        if (name === apiId.name) {
          return false;
        }

        if (
          !t.isValidIdentifier(name, false) ||
          binding.kind === "module"
        ) {
          return false;
        }

        if (!localOnly) return true;

        const owner =
          binding.scope.getFunctionParent();

        return owner === functionScope;
      })
      .slice(0, MAX_VARIABLES);
  }

  // Create deferred variable getters.
  // Reading an uninitialized let/const
  // is handled by the snapshot engine.

  function bindingsExpression(
    path,
    localOnly = false
  ) {
    const bindings = getBindings(
      path,
      localOnly
    );

    return t.arrayExpression(
      bindings.map(([name]) =>
        t.arrayExpression([
          t.stringLiteral(name),

          t.arrowFunctionExpression(
            [],
            t.identifier(name)
          ),
        ])
      )
    );
  }

  function lineHook(path, line) {
    return apiCall("line", [
      t.numericLiteral(line || 1),
      bindingsExpression(path),
      bindingsExpression(path, true),
    ]);
  }

  function functionName(path) {
    if (path.node.id?.name) {
      return path.node.id.name;
    }

    const parent = path.parentPath;

    if (
      parent?.isVariableDeclarator() &&
      t.isIdentifier(parent.node.id)
    ) {
      return parent.node.id.name;
    }

    if (
      path.isObjectMethod() &&
      t.isIdentifier(path.node.key)
    ) {
      return path.node.key.name;
    }

    if (
      parent?.isObjectProperty() &&
      t.isIdentifier(parent.node.key)
    ) {
      return parent.node.key.name;
    }

    return path.isArrowFunctionExpression()
      ? "<arrow>"
      : "<anonymous>";
  }

  const originalNodes = [];

  // Collect original paths before inserting
  // any generated tracing expressions.

  traverse(ast, {
    enter(path) {
      const node = path.node;

      if (!node.loc) return;

      if (
        path.isFunction() ||
        path.isStatement() ||
        path.isLoop()
      ) {
        originalNodes.push({
          path,
          line: node.loc.start.line,
          hook: (
            path.isStatement() ||
            path.isLoop()
          )
            ? lineHook(
                path,
                node.loc.start.line
              )
            : null,
          bindings:
            path.isFunction() ||
            path.isReturnStatement()
              ? bindingsExpression(path)
              : null,
          locals:
            path.isFunction() ||
            path.isReturnStatement()
              ? bindingsExpression(path, true)
              : null,
        });
      }
    },
  });

  let programEndHook;

  traverse(ast, {
    Program(path) {
      programEndHook = t.expressionStatement(
        apiCall("complete", [
          t.numericLiteral(sourceLines),
          bindingsExpression(path),
        ])
      );
    },
  });

  // Process deepest nodes first. Generated
  // nodes are not visited again.

  for (
    let index = originalNodes.length - 1;
    index >= 0;
    index--
  ) {
    const item = originalNodes[index];

    const {
      path,
      line,
      hook,
      bindings,
      locals,
    } = item;

    if (
      path.removed ||
      !path.node
    ) {
      continue;
    }

    const node = path.node;

    // Instrument real function entry and
    // exit. Finally executes during return
    // and exception unwinding.

    if (path.isFunction()) {
      const originalBody = node.body.body;

      const entry = t.expressionStatement(
        apiCall("enter", [
          t.stringLiteral(functionName(path)),
          t.numericLiteral(line),
          bindings,
          locals,
        ])
      );

      const errorId =
        path.scope.generateUidIdentifier(
          "traceError"
        );

      const errorHandler = t.catchClause(
        t.cloneNode(errorId),

        t.blockStatement([
          t.expressionStatement(
            apiCall("captureError", [
              t.cloneNode(errorId),
            ])
          ),

          t.throwStatement(
            t.cloneNode(errorId)
          ),
        ])
      );

      node.body.body = [
        entry,

        t.tryStatement(
          t.blockStatement(originalBody),

          errorHandler,

          t.blockStatement([
            t.expressionStatement(
              apiCall("leave", [
                t.numericLiteral(
                  node.loc?.end.line || line
                ),
              ])
            ),
          ])
        ),
      ];

      continue;
    }

    // Record loop conditions each time
    // they are actually evaluated.

    if (
      path.isWhileStatement() ||
      path.isDoWhileStatement() ||
      path.isForStatement()
    ) {
      node.test = t.sequenceExpression([
        t.cloneNode(hook, true),
        node.test || t.booleanLiteral(true),
      ]);

      continue;
    }

    // for...of and for...in are recorded
    // upon entering each iteration.

    if (
      path.isForOfStatement() ||
      path.isForInStatement()
    ) {
      node.body.body.unshift(
        t.expressionStatement(hook)
      );

      continue;
    }

    // Evaluate the original return value
    // exactly once before recording it.

    if (path.isReturnStatement()) {
      node.argument = apiCall(
        "returnValue",
        [
          t.numericLiteral(line),

          node.argument ||
            t.unaryExpression(
              "void",
              t.numericLiteral(0)
            ),

          bindings,
          locals,
        ]
      );
    }

    // Only inject statement hooks into
    // real statement lists. Never insert
    // statements into for-loop headers.

    if (
      path.inList &&
      (
        path.parentPath.isBlockStatement() ||
        path.parentPath.isProgram() ||
        path.parentPath.isSwitchCase()
      ) &&
      !path.isBlockStatement() &&
      !path.isEmptyStatement() &&
      !path.isFunctionDeclaration()
    ) {
      path.insertBefore(
        t.expressionStatement(hook)
      );
    }
  }

  ast.program.body.push(programEndHook);

  const transformed = generate(
    ast,
    {
      comments: false,
      compact: false,
    }
  ).code;

  return {
    code: transformed,
    apiName: apiId.name,
  };
}

// ========================================
// SERIALIZE REAL JAVASCRIPT VALUES
// ========================================

function serializeValue(
  value,
  depth = 0,
  seen = new WeakSet(),
  budget = { remaining: 120 }
) {
  if (--budget.remaining < 0) {
    return {
      type: "limited",
      value: "<snapshot limit>",
      truncated: true,
    };
  }

  if (value === null) {
    return {
      type: "null",
      value: null,
    };
  }

  const type = typeof value;

  if (type === "undefined") {
    return {
      type,
      value: "undefined",
    };
  }

  if (type === "boolean") {
    return { type, value };
  }

  if (type === "number") {
    return {
      type,
      value: Number.isFinite(value)
        ? value
        : String(value),
    };
  }

  if (type === "bigint") {
    return {
      type,
      value:
        String(value).slice(0, 180) + "n",
    };
  }

  if (type === "string") {
    return {
      type,
      value: value.slice(0, 180),
      truncated: value.length > 180,
    };
  }

  if (type === "symbol") {
    return {
      type,
      value: String(value).slice(0, 180),
    };
  }

  if (type === "function") {
    return {
      type,
      value: "<function>",
    };
  }

  if (seen.has(value)) {
    return {
      type: "reference",
      value: "<circular reference>",
    };
  }

  if (depth >= MAX_DEPTH) {
    return {
      type: "object",
      value: "<nested object>",
      truncated: true,
    };
  }

  seen.add(value);

  try {
    if (Array.isArray(value)) {
      const items = [];

      for (
        let index = 0;
        index < Math.min(
          value.length,
          MAX_ITEMS
        );
        index++
      ) {
        const descriptor =
          Object.getOwnPropertyDescriptor(
            value,
            String(index)
          );

        if (!descriptor) {
          items.push({
            type: "empty",
            value: "<empty>",
          });

        } else if ("value" in descriptor) {
          items.push(
            serializeValue(
              descriptor.value,
              depth + 1,
              seen,
              budget
            )
          );

        } else {
          items.push({
            type: "accessor",
            value: "<getter/setter>",
          });
        }
      }

      return {
        type: "array",
        items,
        length: value.length,
        truncated: value.length > MAX_ITEMS,
      };
    }

    const keys =
      Object.keys(value);

    const items = keys
      .slice(0, MAX_ITEMS)
      .map((key) => {
        const descriptor =
          Object.getOwnPropertyDescriptor(
            value,
            key
          );

        return {
          key: {
            type: "string",
            value: key.slice(0, 180),
          },

          value:
            descriptor &&
            "value" in descriptor
              ? serializeValue(
                  descriptor.value,
                  depth + 1,
                  seen,
                  budget
                )
              : {
                  type: "accessor",
                  value: "<getter/setter>",
                },
        };
      });

    return {
      type: "object",
      items,
      length: keys.length,
      truncated: keys.length > MAX_ITEMS,
    };

  } catch {
    return {
      type: "object",
      value: "<unavailable object>",
    };

  } finally {
    seen.delete(value);
  }
}

function snapshotBindings(bindings = []) {
  const variables = [];

  const budget = { remaining: 300 };

  for (
    const [name, getter] of
    bindings.slice(0, MAX_VARIABLES)
  ) {
    try {
      const value = getter();

      if (typeof value === "function") {
        continue;
      }

      variables.push({
        name,
        data: serializeValue(
          value,
          0,
          new WeakSet(),
          budget
        ),
      });

    } catch {
      // let/const in the temporal dead zone
      // must not interrupt the user's program.
    }
  }

  return variables;
}

// ========================================
// CONSOLE FORMATTING
// ========================================

function formatConsoleValue(value) {
  if (typeof value === "string") {
    return value.slice(0, MAX_OUTPUT);
  }

  const data = serializeValue(value);

  function format(item) {
    if (item.type === "null") {
      return "null";
    }

    if (item.type === "array") {
      return `[${item.items.map(format).join(", ")}${item.truncated ? ", …" : ""}]`;
    }

    if (item.type === "object" && item.items) {
      return `{${item.items.map(
        (entry) =>
          `${format(entry.key)}: ${format(entry.value)}`
      ).join(", ")}${item.truncated ? ", …" : ""}}`;
    }

    return String(item.value ?? "");
  }

  return format(data);
}

// ========================================
// EXECUTION AND TRACE RECORDING
// ========================================

function executeTrace(source, stdin) {
  const steps = [];

  const lineCounts = {};

  const stack = [
    {
      id: 0,
      function: "<module>",
      line: 1,
      variables: [],
    },
  ];

  let nextFrameId = 1;

  let stdout = "";
  let stderr = "";

  let outputTruncated = false;

  let traceSize = 0;

  let halted = false;

  let lastError = null;

  let lastLine = 1;

  let lastVariables = [];

  let lastGlobals = [];

  let success = false;

  let truncated = false;

  let error = "";

  let errorLine = null;

  let errorLineConfirmed = false;

  const inputLines =
    stdin === ""
      ? []
      : stdin.split(/\r?\n/);

  let inputIndex = 0;

  function appendOutput(text, isError) {
    const previous =
      isError ? stderr : stdout;

    const remaining =
      Math.max(
        0,
        MAX_OUTPUT - previous.length
      );

    if (text.length > remaining) {
      outputTruncated = true;
    }

    const next =
      previous + text.slice(0, remaining);

    if (isError) {
      stderr = next;
    } else {
      stdout = next;
    }
  }

  function writeConsole(args, isError) {
    const text = args
      .slice(0, MAX_ITEMS)
      .map(formatConsoleValue)
      .join(" ");

    appendOutput(
      text + "\n",
      isError
    );
  }

  function readInput(promptText = "") {
    if (promptText) {
      appendOutput(
        String(promptText),
        false
      );
    }

    if (inputIndex >= inputLines.length) {
      throw new Error(
        "No more standard input is available."
      );
    }

    return inputLines[inputIndex++];
  }

  function captureStack() {
    return stack
      .slice(-MAX_STACK)
      .reverse()
      .map((frame) => ({
        id: frame.id,
        function: frame.function,
        line: frame.line,
        variables: frame.variables,
      }));
  }

  function limitError(message) {
    halted = true;

    throw new TraceLimitError(message);
  }

  function record(
    event,
    line,
    visibleBindings,
    localBindings,
    extra = {}
  ) {
    if (halted) {
      throw new TraceLimitError(
        "Trace recording has been stopped."
      );
    }

    if (steps.length >= MAX_STEPS) {
      limitError(
        "Stopped after 500 recorded events. Use a smaller input or fewer iterations."
      );
    }

    const frame =
      stack[stack.length - 1];

    const variables = visibleBindings
      ? snapshotBindings(visibleBindings)
      : frame?.variables || lastVariables;

    if (frame) {
      frame.line = line;

      frame.variables = localBindings
        ? snapshotBindings(localBindings)
        : frame.variables;
    }

    const globals =
      stack.length > 1
        ? stack[0].variables
        : [];

    if (event === "line") {
      lineCounts[line] =
        (lineCounts[line] || 0) + 1;
    }

    const step = {
      index: steps.length,
      event,
      line,
      function:
        frame?.function || "<module>",
      frameId: frame?.id ?? 0,
      variables,
      globals,
      stack: captureStack(),
      stdout,
      stderr,
      visits: lineCounts[line] || 0,
      ...extra,
    };

    const size =
      JSON.stringify(step).length;

    if (
      traceSize + size >
      MAX_TRACE_SIZE
    ) {
      limitError(
        "The trace size limit was reached. Try a smaller collection or fewer iterations."
      );
    }

    traceSize += size;

    steps.push(step);

    lastLine = line;
    lastVariables = variables;
    lastGlobals = globals;

    return step;
  }

  function captureError(value) {
    if (
      halted ||
      value instanceof TraceLimitError
    ) {
      return;
    }

    const current =
      steps[steps.length - 1];

    // Preserve the deepest available
    // source location during unwinding.

    if (
      lastError &&
      Object.is(lastError.value, value)
    ) {
      return;
    }

    const type =
      value instanceof Error
        ? value.name
        : "Thrown value";

    const message =
      value instanceof Error
        ? String(value.message)
        : formatConsoleValue(value);

    lastError = {
      value,
      line: current?.line || lastLine,
      function:
        current?.function || "<module>",
      variables:
        current?.variables || lastVariables,
      globals:
        current?.globals || lastGlobals,
      stack: captureStack(),
      exception: {
        type,
        message: message.slice(0, 500),
      },
    };

    record(
      "exception",
      lastError.line,
      null,
      null,
      {
        exception: lastError.exception,
        variables: lastError.variables,
      }
    );
  }

  const traceApi = {
    console: Object.freeze({
      log: (...args) =>
        writeConsole(args, false),

      info: (...args) =>
        writeConsole(args, false),

      debug: (...args) =>
        writeConsole(args, false),

      warn: (...args) =>
        writeConsole(args, true),

      error: (...args) =>
        writeConsole(args, true),

      table: (...args) =>
        writeConsole(args, false),

      assert(condition, ...args) {
        if (!condition) {
          writeConsole(
            [
              "Assertion failed:",
              ...args,
            ],
            true
          );
        }
      },
    }),

    input: readInput,

    line(line, bindings, locals) {
      record(
        "line",
        line,
        bindings,
        locals
      );
    },

    enter(name, line, bindings, locals) {
      stack.push({
        id: nextFrameId++,
        function: name,
        line,
        variables: [],
        returned: false,
      });

      record(
        "call",
        line,
        bindings,
        locals
      );
    },

    returnValue(
      line,
      value,
      bindings,
      locals
    ) {
      const frame =
        stack[stack.length - 1];

      if (frame) {
        frame.returned = true;
      }

      record(
        "return",
        line,
        bindings,
        locals,
        {
          returnValue:
            serializeValue(value),
        }
      );

      return value;
    },

    leave(line) {
      if (stack.length <= 1) return;

      const frame =
        stack[stack.length - 1];

      if (
        !halted &&
        !frame.returned
      ) {
        record(
          "leave",
          line,
          null,
          null
        );
      }

      stack.pop();
    },

    captureError,

    complete(line, bindings) {
      record(
        "completed",
        line,
        bindings,
        bindings
      );
    },
  };

  try {
    const transformed =
      instrumentCode(source);

    // Provide familiar browser compiler
    // helpers without modifying global console.

    const runner = new Function(
      transformed.apiName,

      `
      const console = ${transformed.apiName}.console;
      const input = ${transformed.apiName}.input;
      const prompt = ${transformed.apiName}.input;

      return (function () {
        ${transformed.code}
      }).call(undefined);
      `
    );

    runner(traceApi);

    if (halted) {
      throw new TraceLimitError(
        "Trace recording was stopped."
      );
    }

    success = true;

  } catch (caught) {
    if (
      halted ||
      caught instanceof TraceLimitError
    ) {
      truncated = true;

      error =
        caught?.message ||
        "Trace limit reached.";

    } else if (
      caught instanceof UnsupportedCodeError
    ) {
      error =
        caught.message;

      errorLine =
        caught.line || null;

    } else {
      const syntaxLine =
        caught?.loc?.line;

      if (
        Number.isInteger(syntaxLine)
      ) {
        errorLine = syntaxLine;
        errorLineConfirmed = true;

      } else {
        errorLine =
          lastError &&
          Object.is(
            lastError.value,
            caught
          )
            ? lastError.line
            : steps.at(-1)?.line || null;
      }

      const type =
        caught instanceof Error
          ? caught.name
          : "Thrown value";

      const message =
        caught instanceof Error
          ? caught.message
          : formatConsoleValue(caught);

      error =
        `${type}: ${String(message).slice(0, 3000)}`;

      if (errorLine) {
        error += errorLineConfirmed
          ? `\nmain.js:${errorLine}:1`
          : `\nLast recorded source line: ${errorLine}`;
      }
    }
  }

  if (!success) {
    const failedSnapshot =
      lastError?.line === errorLine
        ? lastError
        : null;

    steps.push({
      index: steps.length,

      event: truncated
        ? "limit"
        : "error",

      line:
        errorLine || lastLine,

      function:
        failedSnapshot?.function ||
        steps.at(-1)?.function ||
        "<module>",

      variables:
        failedSnapshot?.variables ||
        lastVariables,

      globals:
        failedSnapshot?.globals ||
        lastGlobals,

      stack:
        failedSnapshot?.stack ||
        captureStack(),

      stdout,
      stderr,
      error,

      visits:
        lineCounts[errorLine || lastLine] || 0,
    });
  }

  return {
    success,
    truncated,
    error,
    errorLine,
    errorLineConfirmed,
    steps,
    stdout,
    stderr,
    outputTruncated,
    lineCounts,
  };
}

// ========================================
// WORKER MESSAGES
// ========================================

const send = self.postMessage.bind(self);

self.onmessage = (event) => {
  const { code, stdin = "" } =
    event.data || {};

  try {
    send({
      type: "running",
      message:
        "Instrumenting and recording JavaScript execution...",
    });

    const result = executeTrace(
      code,
      stdin
    );

    send({
      type: "result",
      result,
    });

  } catch (error) {
    send({
      type: "failure",
      error:
        error?.message ||
        "JavaScript visualization failed.",
    });

  } finally {
    self.close();
  }
};
