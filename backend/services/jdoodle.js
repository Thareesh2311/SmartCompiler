const JDOODLE_URL =
  "https://api.jdoodle.com/v1/execute";

const REQUEST_TIMEOUT = 45000;

const MAX_OUTPUT = 64000;

// ========================================
// CUSTOM PROVIDER ERROR
// ========================================

class JDoodleError extends Error {
  constructor(message, status = 502) {
    super(message);

    this.name = "JDoodleError";

    this.status = status;
  }
}

// ========================================
// PROVIDER HTTP ERROR HANDLING
// ========================================

function getProviderError(status) {
  if (
    status === 401 ||
    status === 403
  ) {
    return new JDoodleError(
      "Java compiler authentication failed. " +
      "Check JDoodle configuration.",
      503
    );
  }

  if (status === 429) {
    return new JDoodleError(
      "Java execution quota or provider rate limit reached.",
      429
    );
  }

  if (
    status === 408 ||
    status === 504
  ) {
    return new JDoodleError(
      "Java execution provider timed out.",
      504
    );
  }

  return new JDoodleError(
    "Java compiler service is temporarily unavailable.",
    502
  );
}

// ========================================
// TIMEOUT DETECTION
// ========================================

function detectTimeout(output) {
  if (typeof output !== "string") {
    return false;
  }

  const patterns = [
    /(?:^|\n)\s*JDoodle\s*[-:]\s*Timeout\b/i,

    /time limit exceeded/i,

    /execution timed out/i,

    /execution timeout/i,

    /program timed out/i,
  ];

  return patterns.some(
    (pattern) => pattern.test(output)
  );
}

// ========================================
// PROGRAM ERROR DETECTION
// ========================================

function detectProgramError(output) {
  if (typeof output !== "string") {
    return false;
  }

  const patterns = [
    /(?:^|\n).*\.java:\d+:\s*error:/i,

    /Exception in thread "/,

    /Error: Could not find or load main class/,

    /Error: Main method not found/,

    /memory limit exceeded/i,

    /compilation failed/i,

    /(?:^|\n)\s*JDoodle\s*[-:]\s*Error\b/i,
  ];

  return (
    detectTimeout(output) ||
    patterns.some(
      (pattern) => pattern.test(output)
    )
  );
}

// ========================================
// STANDARD INPUT PREPARATION
// ========================================

function prepareStandardInput(stdin) {
  if (typeof stdin !== "string") {
    return "";
  }

  return stdin.replace(
    /\r\n?/g,
    "\n"
  );
}

// ========================================
// IMPROVED TIMEOUT MESSAGE
// ========================================

function createTimeoutMessage(
  output,
  stdin
) {
  const lines = [
    "Java execution timed out.",
    "",
    "Possible reasons:",
  ];

  if (!stdin.length) {
    lines.push(
      "- Your program may be waiting for standard input."
    );

    lines.push(
      "- Enter the required values in the Standard Input box before clicking Run."
    );

    lines.push(
      "- For example, if Scanner.nextInt() reads an integer, enter 25."
    );

  } else {
    lines.push(
      "- Your program may require more input values than were supplied."
    );
  }

  lines.push(
    "- Check for infinite loops or excessively long computations."
  );

  lines.push(
    "- The remote execution time limit may have been reached."
  );

  lines.push(
    "",
    "SmartCompiler currently uses predefined standard input for Java."
  );

  lines.push(
    "Live interactive input during execution is not supported by this REST execution mode."
  );

  if (output && output.trim()) {
    lines.push(
      "",
      "Original JDoodle response:",
      output
    );
  }

  return lines
    .join("\n")
    .slice(0, MAX_OUTPUT);
}

// ========================================
// EXECUTION TIME NORMALIZATION
// ========================================

function normalizeExecutionTime(cpuTime) {
  if (
    cpuTime === null ||
    cpuTime === undefined ||
    cpuTime === ""
  ) {
    return null;
  }

  const seconds = Number(cpuTime);

  if (
    !Number.isFinite(seconds) ||
    seconds < 0
  ) {
    return null;
  }

  // Convert provider CPU time
  // from seconds to milliseconds.

  return (seconds * 1000).toFixed(2);
}

// ========================================
// PROGRAM SUCCESS DETECTION
// ========================================

function hasProgramFailed(data, output) {
  // Recognize JDoodle's explicit timeout
  // response even when the HTTP request
  // itself was successful.

  if (
    /^\s*JDoodle\s*[-:]\s*Timeout\b/i.test(
      output
    )
  ) {
    return true;
  }

  // Prefer explicit provider execution
  // status over text-based heuristics.

  if (
    typeof data.isExecutionSuccess === "boolean"
  ) {
    return !data.isExecutionSuccess;
  }

  const hasExitCode =
    data.exitCode !== undefined &&
    data.exitCode !== null &&
    data.exitCode !== "" &&
    Number.isFinite(
      Number(data.exitCode)
    );

  if (hasExitCode) {
    return Number(data.exitCode) !== 0;
  }

  return detectProgramError(output);
}

// ========================================
// EXECUTE JAVA
// ========================================

async function executeJava(
  code,
  stdin = ""
) {
  // ======================================
  // PROVIDER CREDENTIALS
  // ======================================

  const clientId =
    process.env.JDOODLE_CLIENT_ID?.trim();

  const clientSecret =
    process.env.JDOODLE_CLIENT_SECRET?.trim();

  const versionIndex =
    process.env.JDOODLE_VERSION_INDEX?.trim()
    || "5";

  if (!clientId || !clientSecret) {
    throw new JDoodleError(
      "Java compiler credentials are not configured.",
      503
    );
  }

  // ======================================
  // PREPARE STANDARD INPUT
  // ======================================

  const preparedInput =
    prepareStandardInput(stdin);

  // ======================================
  // REQUEST TIMEOUT
  // ======================================

  const controller =
    new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();

  }, REQUEST_TIMEOUT);

  try {
    // ====================================
    // SEND REQUEST TO JDOODLE
    // ====================================

    const response = await fetch(
      JDOODLE_URL,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",

          Accept: "application/json",
        },

        redirect: "error",

        signal: controller.signal,

        body: JSON.stringify({
          clientId,

          clientSecret,

          script: code,

          stdin: preparedInput,

          language: "java",

          versionIndex,
        }),
      }
    );

    // ====================================
    // HTTP STATUS VALIDATION
    // ====================================

    if (!response.ok) {
      throw getProviderError(
        response.status
      );
    }

    const data = await response
      .json()
      .catch((error) => {
        if (controller.signal.aborted) {
          throw error;
        }

        return null;
      });

    if (
      !data ||
      typeof data !== "object"
    ) {
      throw new JDoodleError(
        "Invalid response from Java compiler."
      );
    }

    const providerStatus =
      Number(data.statusCode);

    if (providerStatus !== 200) {
      throw getProviderError(
        providerStatus
      );
    }

    if (
      typeof data.output !== "string"
    ) {
      throw new JDoodleError(
        "Java compiler returned an invalid output."
      );
    }

    // ====================================
    // NORMALIZE PROVIDER OUTPUT
    // ====================================

    const output = data.output.slice(
      0,
      MAX_OUTPUT
    );

    const executionTime =
      normalizeExecutionTime(
        data.cpuTime
      );

    const failed =
      hasProgramFailed(
        data,
        output
      );

    let stderr = "";

    // ====================================
    // EXECUTION FAILURE HANDLING
    // ====================================

    if (failed) {
      if (detectTimeout(output)) {
        stderr = createTimeoutMessage(
          output,
          preparedInput
        );

      } else {
        stderr =
          output ||
          "Java program execution failed.";
      }
    }

    // ====================================
    // STANDARD COMPILER RESULT
    // ====================================

    return {
      success: !failed,

      stdout: failed
        ? ""
        : output,

      stderr,

      compileTime: null,

      executionTime,

      memory:
        data.memory ?? null,

      provider: "jdoodle",
    };

  } catch (error) {
    // Preserve known provider errors.

    if (error instanceof JDoodleError) {
      throw error;
    }

    // Remote HTTP request timeout.

    if (controller.signal.aborted) {
      throw new JDoodleError(
        "Java compiler request timed out. " +
        "Check the required standard input, program logic, " +
        "and provider availability.",
        504
      );
    }

    // Network or unexpected provider failure.

    throw new JDoodleError(
      "Unable to connect to Java compiler service.",
      502
    );

  } finally {
    clearTimeout(timeout);
  }
}
// COMMONJS EXPORTS

module.exports = {
  executeJava,

  JDoodleError,
};
