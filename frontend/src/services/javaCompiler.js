
const API_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "http://localhost:5000" : "")
).replace(/\/+$/, "");

const JAVA_TIMEOUT = 90000;

let activeController = null;

// Cancel pending Java request
export function stopJavaExecution() {
  activeController?.abort();
}

// Execute Java through the backend
export async function executeJava(
  code,
  stdin = "",
  onStatus = () => {}
) {
  if (!API_URL) {
    throw new Error(
      "Java backend configuration is missing."
    );
  }

  if (activeController) {
    throw new Error(
      "Another Java program is already running."
    );
  }

  const controller = new AbortController();

  activeController = controller;

  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, JAVA_TIMEOUT);

  try {
    onStatus(
      "Compiling and executing Java through JDoodle..."
    );

    const response = await fetch(
      `${API_URL}/api/java/execute`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        signal: controller.signal,

        body: JSON.stringify({
          code,
          stdin,
        }),
      }
    );

    const data = await response.json().catch(
      () => null
    );

    if (!response.ok) {
      throw new Error(
        data?.error ||
          "Java compiler request failed."
      );
    }

    if (
      !data ||
      typeof data.success !== "boolean"
    ) {
      throw new Error(
        "Invalid Java compiler response."
      );
    }

    return {
      success: data.success,

      stdout: data.stdout || "",

      stderr: data.stderr || "",

      compileTime: data.compileTime ?? null,

      executionTime: data.executionTime ?? null,

      memory: data.memory ?? null,

      provider: "jdoodle",
    };

  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        timedOut
          ? "Java execution request timed out."
          : "Execution stopped."
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        "Unable to connect to the Java backend."
      );
    }

    throw error;

  } finally {
    clearTimeout(timer);

    if (activeController === controller) {
      activeController = null;
    }
  }
}
