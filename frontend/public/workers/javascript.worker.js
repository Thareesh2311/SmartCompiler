
self.onmessage = async (event) => {
  const { code, stdin = "" } = event.data;

  let stdout = "";
  let stderr = "";

  const MAX_OUTPUT = 64000;

  // ========================================
  // CONSOLE VALUE FORMATTING
  // ========================================

  function formatValue(value) {
    // Strings
    if (typeof value === "string") {
      return value;
    }

    // Undefined
    if (typeof value === "undefined") {
      return "undefined";
    }

    // Null
    if (value === null) {
      return "null";
    }

    // Numbers, including special numeric values
    if (typeof value === "number") {
      if (Number.isNaN(value)) {
        return "NaN";
      }

      if (value === Infinity) {
        return "Infinity";
      }

      if (value === -Infinity) {
        return "-Infinity";
      }

      if (Object.is(value, -0)) {
        return "-0";
      }

      return String(value);
    }

    // BigInt
    if (typeof value === "bigint") {
      return value.toString() + "n";
    }

    // Boolean and Symbol
    if (
      typeof value === "boolean" ||
      typeof value === "symbol"
    ) {
      return String(value);
    }

    // Functions
    if (typeof value === "function") {
      return `[Function: ${value.name || "anonymous"}]`;
    }

    // Error objects
    if (value instanceof Error) {
      return `${value.name}: ${value.message}`;
    }

    // Arrays and objects
    try {
      const ancestors = [];

      return JSON.stringify(
        value,

        function (key, item) {
          // Preserve special numeric values
          if (typeof item === "number") {
            if (Number.isNaN(item)) {
              return "NaN";
            }

            if (item === Infinity) {
              return "Infinity";
            }

            if (item === -Infinity) {
              return "-Infinity";
            }

            if (Object.is(item, -0)) {
              return "-0";
            }
          }

          // Handle nested BigInt values
          if (typeof item === "bigint") {
            return item.toString() + "n";
          }

          // Handle nested undefined values
          if (typeof item === "undefined") {
            return "undefined";
          }

          // Handle nested symbols
          if (typeof item === "symbol") {
            return String(item);
          }

          // Handle nested functions
          if (typeof item === "function") {
            return `[Function: ${item.name || "anonymous"}]`;
          }

          // Handle circular references
          if (
            typeof item === "object" &&
            item !== null
          ) {
            while (
              ancestors.length > 0 &&
              ancestors[ancestors.length - 1] !== this
            ) {
              ancestors.pop();
            }

            if (ancestors.includes(item)) {
              return "[Circular]";
            }

            ancestors.push(item);
          }

          return item;
        },

        2
      ) ?? String(value);

    } catch {
      try {
        return String(value);
      } catch {
        return "[Unserializable value]";
      }
    }
  }

  // ========================================
  // OUTPUT MANAGEMENT
  // ========================================

  function append(current, values) {
    if (current.length >= MAX_OUTPUT) {
      return current;
    }

    return (
      current +
      values.map(formatValue).join(" ") +
      "\n"
    ).slice(0, MAX_OUTPUT);
  }

  // ========================================
  // CUSTOM CONSOLE
  // ========================================

  const customConsole = {
    log: (...values) => {
      stdout = append(stdout, values);
    },

    info: (...values) => {
      stdout = append(stdout, values);
    },

    warn: (...values) => {
      stderr = append(stderr, values);
    },

    error: (...values) => {
      stderr = append(stderr, values);
    },

    table: (...values) => {
      stdout = append(stdout, values);
    },
  };

  // ========================================
  // STANDARD INPUT
  // ========================================

  const lines = stdin
    ? stdin.replace(/\r\n/g, "\n").split("\n")
    : [];

  let inputIndex = 0;

  const input = () =>
    inputIndex < lines.length
      ? lines[inputIndex++]
      : null;

  // Preserve worker response function
  const sendResult = self.postMessage.bind(self);

  // ========================================
  // JAVASCRIPT EXECUTION
  // ========================================

  try {
    const startTime = performance.now();

    const AsyncFunction =
      Object.getPrototypeOf(async function () {})
        .constructor;

    const execute = new AsyncFunction(
      "console",
      "input",
      "stdin",
      '"use strict";\n' + code
    );

    await execute(
      customConsole,
      input,
      stdin
    );

    // Successful execution
    sendResult({
      type: "result",
      success: true,
      stdout,
      stderr,

      executionTime:
        (performance.now() - startTime).toFixed(2),
    });

  } catch (error) {
    // Preserve exception type and message
    const errorMessage =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : formatValue(error);

    sendResult({
      type: "result",
      success: false,
      stdout,

      stderr: (
        stderr +
        errorMessage
      ).slice(0, MAX_OUTPUT),
    });
  }
};
