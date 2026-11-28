
import {
  executeCode,
  stopExecution,
} from "./browserCompiler";

import {
  instrumentC,
  CVisualizationError,
} from "./cInstrumentation";

let activeSession = null;

const MAX_OUTPUT = 4000;

function parseNumber(value) {
  if (
    /^(nan|[+-]?inf(?:inity)?)$/i.test(
      value
    )
  ) {
    return value;
  }

  const number = Number(value);

  return Number.isFinite(number)
    ? number
    : value;
}

// ========================================
// DECODE C VARIABLE RECORDS
// ========================================

function decodeVariable(record) {
  const parts = record.split(",");

  const [
    kind,
    name,
    type,
    value,
    ...remaining
  ] = parts;

  if (!name || !type) {
    return null;
  }

  if (kind === "N") {
    return {
      name,

      data: {
        type,
        value: parseNumber(value),
        address: remaining[0] || null,
      },
    };
  }

  if (kind === "P") {
    return {
      name,

      data: {
        type: "pointer",
        cType: type,
        value,
        address: value,
      },
    };
  }

  if (kind === "A") {
    const length = Number(value);

    const items = remaining.map(
      (item) => ({
        type,
        value: parseNumber(item),
      })
    );

    return {
      name,

      data: {
        type: "array",
        elementType: type,
        length,
        items,
        truncated:
          items.length < length,
      },
    };
  }

  return null;
}

// ========================================
// POINTER TARGET LABELS
// ========================================

function resolvePointerTargets(
  variables
) {
  return variables.map((variable) => {
    if (
      variable.data.type !== "pointer"
    ) {
      return variable;
    }

    const pointer =
      variable.data.address;

    // Only identify matching addresses
    // in the same recorded scope.

    const target = variables.find(
      (item) =>
        item.name !== variable.name &&
        item.data.type !== "pointer" &&
        item.data.address &&
        item.data.address === pointer
    );

    return {
      ...variable,

      data: {
        ...variable.data,

        value: target
          ? `${pointer} → ${target.name}`
          : pointer,
      },
    };
  });
}

// ========================================
// CONVERT COMPILER OUTPUT TO TRACE
// ========================================

export function decodeCTrace(
  result,
  marker
) {
  const rawOutput =
    String(result.stdout || "");

  const rawError =
    String(result.stderr || "");

  const steps = [];

  const stack = [];

  const lineCounts = {};

  let stdout = "";

  let outputTruncated = false;

  let truncated = false;

  let traceMalformed = false;

  let error = "";

  let errorLine = null;

  let lastMainVariables = [];

  let lastLine = 1;

  let position = 0;

  let lastStack = [];

  const pattern = new RegExp(
    `(?:^|\\n)${marker}\\|([^\\r\\n]*)(?:\\r?\\n|$)`,
    "g"
  );

  function appendOutput(value) {
    const remaining = Math.max(
      0,
      MAX_OUTPUT - stdout.length
    );

    if (value.length > remaining) {
      outputTruncated = true;
    }

    stdout += value.slice(
      0,
      remaining
    );
  }

  function copyStack() {
    return stack
      .slice(-10)
      .reverse()
      .map((frame) => ({
        id: frame.id,
        function: frame.function,
        line: frame.line,
        variables: frame.variables,
      }));
  }

  function record(lineData) {
    if (lineData === "LIMIT") {
      truncated = true;

      return;
    }

    const [
      event,
      rawLine,
      rawFrameId,
      functionName,
      ...records
    ] = lineData.split("|");

    const line = Number(rawLine);

    const frameId =
      Number(rawFrameId);

    if (
      ![
        "call",
        "line",
        "after",
        "leave",
      ].includes(event) ||
      !Number.isInteger(line) ||
      line < 1 ||
      !Number.isInteger(frameId) ||
      !functionName
    ) {
      traceMalformed = true;

      return;
    }

    if (event === "call") {
      stack.push({
        id: frameId,
        function: functionName,
        line,
        variables: [],
      });
    }

    const frame =
      stack[stack.length - 1];

    if (
      !frame ||
      frame.id !== frameId
    ) {
      traceMalformed = true;

      return;
    }

    if (event !== "leave") {
      frame.variables =
        resolvePointerTargets(
          records
            .map(decodeVariable)
            .filter(Boolean)
        );
    }

    frame.line = line;

    if (event === "line") {
      lineCounts[line] =
        (lineCounts[line] || 0) + 1;
    }

    if (functionName === "main") {
      lastMainVariables =
        frame.variables;
    }

    const currentStack =
      copyStack();

    steps.push({
      index: steps.length,
      event,
      line,
      function: functionName,
      frameId,
      variables: frame.variables,
      globals: [],
      stack: currentStack,
      stdout,
      stderr: "",
      visits: lineCounts[line] || 0,
    });

    lastStack = currentStack;

    lastLine = line;

    if (event === "leave") {
      stack.pop();
    }
  }

  for (
    const match of
    rawOutput.matchAll(pattern)
  ) {
    appendOutput(
      rawOutput.slice(
        position,
        match.index
      )
    );

    record(match[1]);

    position =
      match.index +
      match[0].length;
  }

  appendOutput(
    rawOutput.slice(position)
  );

  if (
    !result.success &&
    !truncated
  ) {
    error =
      rawError ||
      "C compilation or execution failed.";

    const sourceMatch =
      error.match(
        /main\.c:(\d+):\d+:\s*(?:fatal )?error:/
      );

    if (sourceMatch) {
      errorLine =
        Number(sourceMatch[1]);

    } else if (steps.length) {
      errorLine = lastLine;
    }
  }

  if (
    !error &&
    !truncated &&
    (
      traceMalformed ||
      !steps.length ||
      stack.length > 0
    )
  ) {
    error =
      "The execution trace is incomplete. The program may have exited early or the compiler output may have been truncated.";
  }

  if (truncated) {
    error =
      "The C visualization recording limit was reached. Use fewer iterations or smaller arrays.";
  }

  const success =
    Boolean(result.success) &&
    !error &&
    !truncated;

  const previous =
    steps[steps.length - 1];

  const finalVariables =
    success
      ? lastMainVariables
      : previous?.variables || [];

  steps.push({
    index: steps.length,

    event: success
      ? "completed"
      : truncated
        ? "limit"
        : "error",

    line:
      errorLine ||
      lastLine,

    function: success
      ? "main"
      : previous?.function ||
        "main",

    variables: finalVariables,

    globals: [],

    stack: success
      ? []
      : lastStack,

    stdout,

    stderr: rawError.slice(
      0,
      MAX_OUTPUT
    ),

    visits:
      lineCounts[
        errorLine || lastLine
      ] || 0,

    error,
  });

  return {
    language: "c",

    success,
    truncated,
    error,
    errorLine,

    // Generated source can shift diagnostic
    // columns and some line locations.
    // Treat locations as advisory.

    errorLineConfirmed: false,

    stdout,

    stderr: rawError.slice(
      0,
      MAX_OUTPUT
    ),

    outputTruncated:
      outputTruncated ||
      rawError.length > MAX_OUTPUT,

    steps,
    lineCounts,

    compileTime:
      result.compileTime ?? null,

    executionTime:
      result.executionTime ?? null,
  };
}

// ========================================
// PARSER ERROR RESULT
// ========================================

function parserErrorResult(error) {
  const message = error.message;

  const line =
    error.line || 1;

  return {
    language: "c",

    success: false,
    truncated: false,

    error: message,

    errorLine:
      error.line || null,

    errorLineConfirmed: false,

    stdout: "",
    stderr: message,

    outputTruncated: false,

    lineCounts: {},

    steps: [
      {
        index: 0,
        event: "error",
        line,
        function: "main",
        variables: [],
        globals: [],
        stack: [],
        stdout: "",
        stderr: message,
        visits: 0,
        error: message,
      },
    ],
  };
}

// ========================================
// C VISUALIZATION LIFECYCLE
// ========================================

export function stopCVisualization() {
  if (!activeSession) return;

  activeSession.cancelled = true;

  if (activeSession.executing) {
    stopExecution();
  }
}

export async function visualizeC(
  code,
  stdin = "",
  onStatus = () => {}
) {
  if (activeSession) {
    throw new Error(
      "A C visualization is already running."
    );
  }

  const session = {
    cancelled: false,
    executing: false,
  };

  activeSession = session;

  function checkCancelled() {
    if (session.cancelled) {
      throw new Error(
        "Visualization stopped."
      );
    }
  }

  try {
    onStatus(
      "Loading C syntax parser..."
    );

    const instrumented =
      await instrumentC(code);

    checkCancelled();

    onStatus(
      "Compiling instrumented C program..."
    );

    session.executing = true;

    const result = await executeCode(
      "c",

      instrumented.code,

      stdin,

      (message) => {
        if (!session.cancelled) {
          onStatus(
            String(message)
          );
        }
      }
    );

    checkCancelled();

    onStatus(
      "Decoding C runtime snapshots..."
    );

    return decodeCTrace(
      result,
      instrumented.marker
    );

  } catch (error) {
    if (session.cancelled) {
      throw new Error(
        "Visualization stopped."
      );
    }

    if (
      error instanceof
      CVisualizationError
    ) {
      return parserErrorResult(
        error
      );
    }

    throw error;

  } finally {
    session.executing = false;

    if (activeSession === session) {
      activeSession = null;
    }
  }
}
