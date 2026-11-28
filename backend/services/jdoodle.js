
const JDOODLE_URL =
  "https://api.jdoodle.com/v1/execute";

const REQUEST_TIMEOUT = 30000;

const MAX_OUTPUT = 64000;

// ========================================
// CUSTOM ERROR
// ========================================

class JDoodleError extends Error {
  constructor(message, status = 502) {
    super(message);

    this.name = "JDoodleError";

    this.status = status;
  }
}

// ========================================
// PROVIDER ERROR HANDLING
// ========================================

function getProviderError(status) {
  if (status === 401 || status === 403) {
    return new JDoodleError(
      "Java compiler authentication failed. Check JDoodle credentials.",
      503
    );
  }

  if (status === 429) {
    return new JDoodleError(
      "Java execution quota or provider rate limit reached.",
      429
    );
  }

  return new JDoodleError(
    "Java compiler service is temporarily unavailable.",
    502
  );
}

// ========================================
// PROGRAM ERROR DETECTION
// ========================================

function detectProgramError(output) {
  const patterns = [
    /(?:^|\n).*\.java:\d+:\s*error:/i,

    /Exception in thread "/,

    /Error: Could not find or load main class/,

    /Error: Main method not found/,

    /time limit exceeded/i,

    /execution timed out/i,

    /memory limit exceeded/i,

    /compilation failed/i,
  ];

  return patterns.some((pattern) =>
    pattern.test(output)
  );
}

// ========================================
// EXECUTE JAVA
// ========================================

async function executeJava(
  code,
  stdin = ""
) {
  const clientId =
    process.env.JDOODLE_CLIENT_ID?.trim();

  const clientSecret =
    process.env.JDOODLE_CLIENT_SECRET?.trim();

  if (!clientId || !clientSecret) {
    throw new JDoodleError(
      "Java compiler credentials are not configured.",
      503
    );
  }

  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT);

  try {
    const response = await fetch(JDOODLE_URL, {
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

        stdin,

        language: "java",

        versionIndex:
          process.env.JDOODLE_VERSION_INDEX || "5",
      }),
    });

    const data = await response.json().catch(
      () => null
    );

    if (!response.ok) {
      throw getProviderError(response.status);
    }

    if (!data || typeof data !== "object") {
      throw new JDoodleError(
        "Invalid response from Java compiler."
      );
    }

    const providerStatus =
      Number(data.statusCode);

    if (providerStatus !== 200) {
      throw getProviderError(providerStatus);
    }

    if (typeof data.output !== "string") {
      throw new JDoodleError(
        "Java compiler returned an invalid output."
      );
    }

    const output = data.output.slice(
      0,
      MAX_OUTPUT
    );

    const cpuTime =
      data.cpuTime !== null &&
      data.cpuTime !== undefined &&
      data.cpuTime !== ""
        ? Number(data.cpuTime)
        : NaN;

    const executionTime =
      Number.isFinite(cpuTime) &&
      cpuTime >= 0
        ? (cpuTime * 1000).toFixed(2)
        : null;

    const hasExitCode =
      data.exitCode !== undefined &&
      data.exitCode !== null &&
      Number.isFinite(Number(data.exitCode));

    const failed =
      typeof data.isExecutionSuccess === "boolean"
        ? !data.isExecutionSuccess
        : hasExitCode
          ? Number(data.exitCode) !== 0
          : detectProgramError(output);

    return {
      success: !failed,

      stdout: failed ? "" : output,

      stderr: failed
        ? output || "Java program execution failed."
        : "",

      compileTime: null,

      executionTime,

      memory: data.memory ?? null,

      provider: "jdoodle",
    };

  } catch (error) {
    if (error instanceof JDoodleError) {
      throw error;
    }

    if (controller.signal.aborted) {
      throw new JDoodleError(
        "Java compiler request timed out.",
        504
      );
    }

    throw new JDoodleError(
      "Unable to connect to Java compiler service.",
      502
    );

  } finally {
    clearTimeout(timeout);
  }
}

// ========================================
// COMMONJS EXPORTS
// ========================================

module.exports = {
  executeJava,
  JDoodleError,
};
