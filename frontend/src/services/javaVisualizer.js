
import {
  executeCode,
  stopExecution,
} from "./browserCompiler";

import {
  instrumentJava,
  JavaVisualizationError,
} from "./javaInstrumentation";

const MAX_OUTPUT = 4000;
const MAX_TRACE_STEPS = 100;

let activeSession = null;

// ========================================
// JAVA TRACE DECODER
// ========================================

export function decodeJavaTrace(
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

  let mainCompleted = false;

  let mainFailed = false;

  let mainException = null;

  let lastMainVariables = [];

  let lastStack = [];

  let lastLine = 1;

  let error = "";

  let errorLine = null;

  const pattern = new RegExp(
    `(?:^|\\r?\\n)${marker}\\|([^\\r\\n]*)(?:\\r?\\n|$)`,
    "g"
  );

  // --------------------------------------
  // PROGRAM OUTPUT
  // --------------------------------------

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

  // --------------------------------------
  // STACK SNAPSHOT
  // --------------------------------------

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

  // --------------------------------------
  // VARIABLE VALIDATION
  // --------------------------------------

  function validVariables(variables) {
    return (
      Array.isArray(variables) &&
      variables.length <= 12 &&
      variables.every(
        (item) =>
          item &&
          typeof item.name === "string" &&
          item.data &&
          typeof item.data.type === "string"
      )
    );
  }

  // --------------------------------------
  // TRACE RECORD PROCESSOR
  // --------------------------------------

  function readRecord(record) {
    if (record === "LIMIT") {
      truncated = true;
      return;
    }

    if (steps.length >= MAX_TRACE_STEPS) {
      malformed = true;
      return;
    }

    const match = record.match(
      /^(call|line|after|caught|exception|leave|failed_leave)\|(\d+)\|(\d+)\|([A-Za-z_$][\w$]*)\|([\s\S]+)$/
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

    if (
      !Number.isSafeInteger(line) ||
      line < 1 ||
      !Number.isSafeInteger(frameId) ||
      frameId < 1
    ) {
      malformed = true;
      return;
    }

    let parsed;

    try {
      parsed = JSON.parse(payload);

    } catch {
      malformed = true;
      return;
    }

    if (event === "exception") {
      if (
        !parsed ||
        typeof parsed.type !== "string" ||
        typeof parsed.message !== "string"
      ) {
        malformed = true;
        return;
      }

    } else if (!validVariables(parsed)) {
      malformed = true;
      return;
    }

    if (event === "call") {
      stack.push({
        id: frameId,

        function: functionName,

        line,

        variables: [],

        exception: null,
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

    const leaving =
      event === "leave" ||
      event === "failed_leave";

    if (event === "exception") {
      frame.exception = parsed;

    } else if (!leaving) {
      frame.variables = parsed;
    }

    frame.line = line;

    if (event === "line") {
      lineCounts[line] =
        (lineCounts[line] || 0) + 1;
    }

    const rootMain =
      functionName === "main" &&
      stack.length === 1;

    if (rootMain) {
      lastMainVariables =
        frame.variables;
    }

    if (
      rootMain &&
      event === "exception"
    ) {
      mainException = {
        ...parsed,
        line,
      };
    }

    const recordedStack = copyStack();

    const step = {
      index: steps.length,

      event:
        event === "failed_leave"
          ? "leave"
          : event,

      line,

      function: functionName,

      frameId,

      variables: frame.variables,

      globals: [],

      stack: recordedStack,

      stdout,

      stderr: "",

      visits: lineCounts[line] || 0,
    };

    if (event === "exception") {
      step.exception = parsed;
    }

    if (event === "failed_leave") {
      step.exception =
        frame.exception || {
          type: "Exception",
          message:
            "Method exited while propagating an exception.",
        };
    }

    steps.push(step);

    lastLine = line;

    lastStack = recordedStack;

    if (leaving) {
      if (rootMain) {
        mainCompleted =
          event === "leave";

        mainFailed =
          event === "failed_leave";
      }

      stack.pop();
    }
  }

  // --------------------------------------
  // EXTRACT RECORDS FROM JDoodle OUTPUT
  // --------------------------------------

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

  // --------------------------------------
  // DETERMINE ACTUAL EXECUTION OUTCOME
  // --------------------------------------

  if (truncated) {
    error =
      "Java visualization reached its recording limit. Use fewer iterations or smaller collections.";

  } else if (mainFailed) {
    const exception =
      mainException || {
        type: "Exception",
        message: "Java execution failed.",
      };

    error =
      `${exception.type}: ${exception.message}`;

    errorLine =
      exception.line || lastLine;

    if (errorLine) {
      error +=
        `\nLast recorded source line: ${errorLine}`;
    }

  } else if (!result.success) {
    error =
      rawError ||
      (!steps.length ? stdout : "") ||
      "JDoodle compilation or execution failed.";

  } else if (!steps.length) {
    // JDoodle can return compiler diagnostics
    // as ordinary output with HTTP success.

    error =
      rawError ||
      stdout ||
      "No Java runtime trace was returned.";

  } else if (
    malformed ||
    stack.length !== 0 ||
    !mainCompleted
  ) {
    error =
      rawError ||
      "Java execution did not return a complete trace. The program may have exited early, timed out, or exceeded the provider output limit.";
  }

  if (
    error &&
    !errorLine &&
    !truncated
  ) {
    const location = error.match(
      /(?:Main|Solution|MyClass)\.java:(\d+)/
    );

    if (location) {
      errorLine = Number(location[1]);

    } else if (steps.length) {
      errorLine = lastLine;
    }
  }

  const success =
    Boolean(result.success) &&
    mainCompleted &&
    !mainFailed &&
    !truncated &&
    !malformed &&
    !error;

  const stderr =
    rawError.slice(0, MAX_OUTPUT);

  const previous =
    steps[steps.length - 1];

  // --------------------------------------
  // FINAL SUMMARY EVENT
  // --------------------------------------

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
      success ? [] : lastStack,

    stdout,

    stderr,

    visits:
      lineCounts[errorLine || lastLine] || 0,

    error,
  });

  return {
    language: "java",

    success,

    truncated,

    error,

    errorLine,

    // Generated code changes source positions.
    // These are advisory locations, not verified
    // original Java compiler line mappings.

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
// PARSER ERROR RESULT
// ========================================

function parserErrorResult(error) {
  const message =
    `Java visualizer: ${error.message}`;

  return {
    language: "java",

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

export function stopJavaVisualization() {
  if (!activeSession) return;

  activeSession.cancelled = true;

  if (activeSession.executing) {
    stopExecution();
  }
}

// ========================================
// JAVA VISUALIZATION API
// ========================================

export async function visualizeJava(
  code,
  stdin = "",
  onStatus = () => {}
) {
  if (activeSession) {
    throw new Error(
      "A Java visualization is already running."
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
      "Loading Java syntax parser..."
    );

    const instrumented =
      await instrumentJava(code);

    checkCancelled();

    onStatus(
      "Sending instrumented Java program to JDoodle..."
    );

    session.executing = true;

    // Exactly one execution request.
    // No automatic retries.

    const result = await executeCode(
      "java",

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
      "Decoding Java runtime snapshots..."
    );

    return decodeJavaTrace(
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
      JavaVisualizationError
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
