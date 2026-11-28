
self.onmessage = async (event) => {
  const { code, stdin = "" } = event.data;

  let stdout = "";
  let stderr = "";

  const MAX_OUTPUT = 64000;

  function formatValue(value) {
    if (typeof value === "string") {
      return value;
    }

    if (typeof value === "undefined") {
      return "undefined";
    }

    if (typeof value === "bigint") {
      return value.toString() + "n";
    }

    try {
      return JSON.stringify(value, null, 2) ??
        String(value);
    } catch {
      return String(value);
    }
  }

  function append(current, values) {
    return (
      current +
      values.map(formatValue).join(" ") +
      "\n"
    ).slice(0, MAX_OUTPUT);
  }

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

  const lines = stdin
    ? stdin.replace(/\r\n/g, "\n").split("\n")
    : [];

  let inputIndex = 0;

  const input = () =>
    inputIndex < lines.length
      ? lines[inputIndex++]
      : null;

  const sendResult = self.postMessage.bind(self);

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

    sendResult({
      type: "result",
      success: true,
      stdout,
      stderr,
      executionTime:
        (performance.now() - startTime).toFixed(2),
    });
  } catch (error) {
    sendResult({
      type: "result",
      success: false,
      stdout,
      stderr:
        (stderr + (error.message || String(error)))
          .slice(0, MAX_OUTPUT),
    });
  }
};
