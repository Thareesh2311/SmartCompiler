import {
  visualizeJava,
  stopJavaVisualization,
} from "./javaVisualizer";


import {
  visualizeC,
  stopCVisualization,
} from "./cVisualizer";

import {
  visualizeCpp,
  stopCppVisualization,
} from "./cppVisualizer";

const STARTUP_TIMEOUT = 90000;
const EXECUTION_TIMEOUT = 20000;

let activeSession = null;

const SUPPORTED_LANGUAGES = new Set([
  "python",
  "node",
  "c",
  "cpp",
  "java",
]);

export function canVisualize(language) {
  return SUPPORTED_LANGUAGES.has(language);
}

export function stopVisualization() {
  activeSession?.cancel();
}

// ========================================
// WORKER FACTORY
// ========================================

function createWorker(language) {
  if (language === "python") {
    return new Worker(
      `${import.meta.env.BASE_URL}workers/pythonVisualizer.worker.js`
    );
  }

  if (language === "node") {
    return new Worker(
      new URL(
        "../workers/javascriptVisualizer.worker.js",
        import.meta.url
      ),
      {
        type: "module",
      }
    );
  }

  throw new Error(
    "Unsupported worker language."
  );
}

// ========================================
// NATIVE LANGUAGE VISUALIZERS
// ========================================

async function runNativeVisualization(
  language,
  code,
  stdin,
  onStatus
) {
  const execute =
    language === "java"
      ? visualizeJava
      : language === "cpp"
        ? visualizeCpp
        : visualizeC;

  const stop =
    language === "java"
      ? stopJavaVisualization
      : language === "cpp"
        ? stopCppVisualization
        : stopCVisualization;

  const session = {
    cancel() {
      stop();
    },
  };

  activeSession = session;

  try {
    return await execute(
      code,
      stdin,
      onStatus
    );

  } finally {
    if (activeSession === session) {
      activeSession = null;
    }
  }
}

// ========================================
// SHARED PUBLIC API
// ========================================

export function visualizeCode(
  language,
  code,
  stdin = "",
  onStatus = () => {}
) {
  if (!canVisualize(language)) {
    return Promise.reject(
      new Error(
        "Visualization supports Python, JavaScript, C, C++ and Java."
      )
    );
  }

  if (activeSession) {
    return Promise.reject(
      new Error(
        "Another visualization is already running."
      )
    );
  }

  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    return Promise.reject(
      new Error(
        "Please enter source code."
      )
    );
  }

  if (
    typeof stdin !== "string" ||
    code.length > 20000 ||
    stdin.length > 5000
  ) {
    return Promise.reject(
      new Error(
        "Source code or input exceeds the supported limit."
      )
    );
  }

  // C and C++ reuse the existing
  // Clang WASM execution service.

  if (
    language === "c" ||
    language === "cpp" ||
    language === "java"
  ) {
    return runNativeVisualization(
      language,
      code,
      stdin,
      onStatus
    );
  }

  // Python and JavaScript retain
  // their separate tracing workers.

  return new Promise((resolve, reject) => {
    let worker;

    try {
      worker = createWorker(language);

    } catch (error) {
      reject(error);

      return;
    }

    let timer;

    let settled = false;

    const session = {
      cancel() {
        finish(
          new Error(
            "Visualization stopped."
          )
        );
      },
    };

    activeSession = session;

    function finish(error, result) {
      if (settled) return;

      settled = true;

      clearTimeout(timer);

      worker.onmessage = null;

      worker.onerror = null;

      worker.onmessageerror = null;

      worker.terminate();

      if (activeSession === session) {
        activeSession = null;
      }

      if (error) {
        reject(error);

      } else {
        resolve(result);
      }
    }

    function setDeadline(
      duration,
      message
    ) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        finish(
          new Error(message)
        );
      }, duration);
    }

    setDeadline(
      STARTUP_TIMEOUT,
      "Visualization runtime initialization timed out."
    );

    worker.onmessage = (event) => {
      const data = event.data || {};

      if (data.type === "status") {
        onStatus(data.message);

        return;
      }

      if (data.type === "running") {
        onStatus(data.message);

        setDeadline(
          EXECUTION_TIMEOUT,
          "Visualization exceeded the execution time limit."
        );

        return;
      }

      if (data.type === "result") {
        if (
          !data.result ||
          !Array.isArray(data.result.steps)
        ) {
          finish(
            new Error(
              "Invalid execution trace."
            )
          );

          return;
        }

        finish(
          null,
          {
            ...data.result,
            language,
          }
        );

        return;
      }

      if (data.type === "failure") {
        finish(
          new Error(
            data.error ||
            "Visualization failed."
          )
        );
      }
    };

    worker.onerror = (event) => {
      finish(
        new Error(
          event.message ||
          "Visualization worker failed."
        )
      );
    };

    worker.onmessageerror = () => {
      finish(
        new Error(
          "Unable to read execution trace."
        )
      );
    };

    try {
      onStatus(
        language === "python"
          ? "Preparing Python visualization..."
          : "Preparing JavaScript AST visualizer..."
      );

      worker.postMessage({
        code,
        stdin,
      });

    } catch (error) {
      finish(error);
    }
  });
}
