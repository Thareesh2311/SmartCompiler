
import {
  executeCode,
  stopExecution,
} from "./browserCompiler";

import {
  instrumentCpp,
  CppVisualizationError,
} from "./cppInstrumentation";

const MAX_OUTPUT = 4000;

let activeSession = null;

// ========================================
// POINTER TARGET RESOLUTION
// ========================================

function resolvePointers(variables) {
  return variables.map((variable) => {
    const data = variable.data;

    if (data.type !== "pointer") {
      return variable;
    }

    const pointer = data.address;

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
        ...data,

        cType:
          data.declaredType ||
          "C++ pointer",

        value: target
          ? `${pointer} → ${target.name}`
          : pointer,
      },
    };
  });
}

// ========================================
// TRACE DECODER
// ========================================

export function decodeCppTrace(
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

  let position = 0;

  let malformed = false;

  let truncated = false;

  let outputTruncated = false;

  let lastLine = 1;

  let lastStack = [];

  let lastMainVariables = [];

  let error = "";

  let errorLine = null;

  const pattern = new RegExp(
    `(?:^|\\n)${marker}\\|([^\\r\\n]*)(?:\\r?\\n|$)`,
    "g"
  );

  function appendOutput(text) {
    const remaining = Math.max(
      0,
      MAX_OUTPUT - stdout.length
    );

    if (text.length > remaining) {
      outputTruncated = true;
    }

    stdout += text.slice(0, remaining);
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

  function readRecord(record) {
    if (record === "LIMIT") {
      truncated = true;

      return;
    }

    // Parse only the protocol header.
    // JSON strings may contain pipe characters.
    const match = record.match(
      /^(call|line|after|leave)\|(\d+)\|(\d+)\|([A-Za-z_]\w*)\|([\s\S]+)$/
    );

    if (!match) {
      malformed = true;

      return;
    }

    const [
      ,
      event,
      rawLine,
      rawId,
      functionName,
      payload,
    ] = match;

    const line = Number(rawLine);

    const frameId = Number(rawId);

    let variables;

    try {
      variables = JSON.parse(payload);

      if (
        !Array.isArray(variables) ||
        variables.length > 12 ||
        variables.some(
          (item) =>
            !item ||
            typeof item.name !== "string" ||
            !item.data ||
            typeof item.data.type !== "string"
        )
      ) {
        malformed = true;

        return;
      }

    } catch {
      malformed = true;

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
      frame.id !== frameId ||
      frame.function !== functionName
    ) {
      malformed = true;

      return;
    }

    if (event !== "leave") {
      frame.variables =
        resolvePointers(variables);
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

    const recordedStack =
      copyStack();

    steps.push({
      index: steps.length,

      event,

      line,

      function: functionName,

      frameId,

      variables: frame.variables,

      globals: [],

      stack: recordedStack,

      stdout,

      stderr: "",

      visits: lineCounts[line] || 0,
    });

    lastLine = line;

    lastStack = recordedStack;

    if (event === "leave") {
      stack.pop();
    }
  }

  // Separate actual user output from
  // instrumentation records.

  for (const match of rawOutput.matchAll(pattern)) {
    appendOutput(
      rawOutput.slice(
        position,
        match.index
      )
    );

    readRecord(match[1]);

    position =
      match.index +
      match[0].length;
  }

  const remainingOutput =
    rawOutput.slice(position);

  if (remainingOutput.includes(marker)) {
    malformed = true;

    appendOutput(
      remainingOutput.split(marker)[0]
    );

  } else {
    appendOutput(remainingOutput);
  }

  // Preserve real compiler/runtime diagnostics.

  if (!result.success && !truncated) {
    error =
      rawError ||
      "C++ compilation or execution failed.";

    const location = error.match(
      /main\.cpp:(\d+):\d+:\s*(?:fatal )?error:/
    );

    if (location) {
      errorLine = Number(location[1]);

    } else if (steps.length) {
      errorLine = lastLine;
    }
  }

  if (
    !error &&
    !truncated &&
    (
      malformed ||
      !steps.length ||
      stack.length !== 0
    )
  ) {
    error =
      "The C++ trace is incomplete. The program may have exited early or the compiler output may have been truncated.";
  }

  if (truncated) {
    error =
      "C++ visualization recording limit reached. Try fewer iterations or smaller containers.";
  }

  const success =
    Boolean(result.success) &&
    !error &&
    !truncated;

  const previous =
    steps[steps.length - 1];

  const stderr =
    rawError.slice(0, MAX_OUTPUT);

  steps.push({
    index: steps.length,

    event:
      success
        ? "completed"
        : truncated
          ? "limit"
          : "error",

    line:
      errorLine || lastLine,

    function:
      success
        ? "main"
        : previous?.function || "main",

    variables:
      success
        ? lastMainVariables
        : previous?.variables || [],

    globals: [],

    stack:
      success
        ? []
        : lastStack,

    stdout,

    stderr,

    visits:
      lineCounts[errorLine || lastLine] || 0,

    error,
  });

  return {
    language: "cpp",

    success,

    truncated,

    error,

    errorLine,

    // Generated source locations are
    // advisory until source mapping is added.
    errorLineConfirmed: false,

    stdout,

    stderr,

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
// PARSER / SUBSET ERROR
// ========================================

function parserErrorResult(error) {
  const message =
    `C++ visualizer: ${error.message}`;

  return {
    language: "cpp",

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

    steps: [{
      index: 0,

      event: "error",

      line: error.line || 1,

      function: "main",

      variables: [],

      globals: [],

      stack: [],

      stdout: "",

      stderr: message,

      visits: 0,

      error: message,
    }],
  };
}

// ========================================
// CANCELLATION
// ========================================

export function stopCppVisualization() {
  if (!activeSession) return;

  activeSession.cancelled = true;

  if (activeSession.executing) {
    stopExecution();
  }
}

// ========================================
// PUBLIC EXECUTION API
// ========================================

export async function visualizeCpp(
  code,
  stdin = "",
  onStatus = () => {}
) {
  if (activeSession) {
    throw new Error(
      "Another C++ visualization is already running."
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
      "Loading C++ syntax parser..."
    );

    const instrumented =
      await instrumentCpp(code);

    checkCancelled();

    onStatus(
      "Compiling instrumented C++ program..."
    );

    session.executing = true;

    const result = await executeCode(
      "cpp",

      instrumented.code,

      stdin,

      (message) => {
        if (!session.cancelled) {
          onStatus(String(message));
        }
      }
    );

    checkCancelled();

    onStatus(
      "Decoding C++ runtime snapshots..."
    );

    return decodeCppTrace(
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
      error instanceof CppVisualizationError
    ) {
      return parserErrorResult(error);
    }

    throw error;

  } finally {
    session.executing = false;

    if (activeSession === session) {
      activeSession = null;
    }
  }
}
