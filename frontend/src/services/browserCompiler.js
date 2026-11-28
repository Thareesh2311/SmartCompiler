
import CppWorker from "../workers/cpp.worker.js?worker";

import {
  executeJava,
  stopJavaExecution,
} from "./javaCompiler";

let pythonWorker = null;

let activeExecution = null;

// ========================================
// EXECUTION TIMEOUTS
// ========================================

const PYTHON_STARTUP_TIMEOUT = 60000;

const CPP_STARTUP_TIMEOUT = 180000;

const COMPILATION_TIMEOUT = 180000;

const EXECUTION_TIMEOUT = 10000;

// ========================================
// SUPPORTED LANGUAGES
// ========================================

const SUPPORTED_LANGUAGES = new Set([
  "python",
  "node",
  "c",
  "cpp",
  "java",
]);

export function canExecute(language) {
  return SUPPORTED_LANGUAGES.has(language);
}

function isCompiledLanguage(language) {
  return language === "c" || language === "cpp";
}

// ========================================
// BROWSER WORKERS
// ========================================

function createWorker(language) {
  if (language === "python") {
    if (!pythonWorker) {
      pythonWorker = new Worker(
        "/workers/python.worker.js"
      );
    }

    return pythonWorker;
  }

  if (language === "node") {
    return new Worker(
      "/workers/javascript.worker.js"
    );
  }

  if (isCompiledLanguage(language)) {
    return new CppWorker();
  }

  throw new Error(
    "Unsupported execution language."
  );
}

// ========================================
// STOP EXECUTION
// ========================================

export function stopExecution() {
  activeExecution?.cancel();
}

// ========================================
// MAIN EXECUTION FUNCTION
// ========================================

export function executeCode(
  language,
  code,
  stdin = "",
  onStatus = () => {}
) {
  // Validate programming language

  if (!canExecute(language)) {
    return Promise.reject(
      new Error(
        "Execution is not available for this language."
      )
    );
  }

  // Prevent simultaneous execution

  if (activeExecution) {
    return Promise.reject(
      new Error(
        "Another program is already running."
      )
    );
  }

  // Validate source code

  if (
    typeof code !== "string" ||
    !code.trim()
  ) {
    return Promise.reject(
      new Error(
        "Please enter some source code."
      )
    );
  }

  // Validate source and input sizes

  if (
    typeof stdin !== "string" ||
    code.length > 20000 ||
    stdin.length > 5000
  ) {
    return Promise.reject(
      new Error(
        "Source code or input is too large."
      )
    );
  }

  // ======================================
  // JAVA - JDOODLE CLOUD EXECUTION
  // ======================================

  if (language === "java") {
    const execution = {
      cancel: stopJavaExecution,
    };

    activeExecution = execution;

    return executeJava(
      code,
      stdin,
      onStatus
    ).finally(() => {
      if (activeExecution === execution) {
        activeExecution = null;
      }
    });
  }

  // ======================================
  // PYTHON, JAVASCRIPT, C AND C++
  // ======================================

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

    // Terminate the runtime worker

    function terminateWorker() {
      worker.terminate();

      if (worker === pythonWorker) {
        pythonWorker = null;
      }
    }

    // Complete execution

    function finish(
      error,
      result,
      terminate = false
    ) {
      if (settled) return;

      settled = true;

      clearTimeout(timer);

      worker.onmessage = null;

      worker.onerror = null;

      worker.onmessageerror = null;

      activeExecution = null;

      // Reuse Python runtime.
      // Release other workers after execution.

      if (
        terminate ||
        language !== "python"
      ) {
        terminateWorker();
      }

      if (error) {
        reject(error);
      } else {
        resolve(result);
      }
    }

    // Set execution timeout

    function setDeadline(ms, message) {
      clearTimeout(timer);

      timer = setTimeout(() => {
        finish(
          new Error(message),
          null,
          true
        );
      }, ms);
    }

    // Register stop handler

    activeExecution = {
      cancel() {
        finish(
          new Error("Execution stopped."),
          null,
          true
        );
      },
    };

    // Initialize runtime deadline

    if (isCompiledLanguage(language)) {
      setDeadline(
        CPP_STARTUP_TIMEOUT,
        "C/C++ compiler initialization timed out."
      );

    } else if (language === "python") {
      setDeadline(
        PYTHON_STARTUP_TIMEOUT,
        "Python runtime initialization timed out."
      );

    } else {
      setDeadline(
        EXECUTION_TIMEOUT,
        "Execution exceeded the time limit."
      );
    }

    // Handle worker messages

    worker.onmessage = (event) => {
      const data = event.data;

      if (data.type === "status") {
        onStatus(data.message);
        return;
      }

      if (data.type === "compiling") {
        onStatus(data.message);

        setDeadline(
          COMPILATION_TIMEOUT,
          "Compilation exceeded the time limit."
        );

        return;
      }

      if (data.type === "running") {
        onStatus(data.message);

        setDeadline(
          EXECUTION_TIMEOUT,
          "Execution exceeded the 10-second time limit."
        );

        return;
      }

      if (data.type === "result") {
        finish(
          null,
          data,
          !data.success
        );
      }
    };

    // Handle worker errors

    worker.onerror = (event) => {
      console.error(
        "Compiler worker failed:",
        event
      );

      finish(
        new Error(
          event.message ||
            "Browser runtime failed."
        ),
        null,
        true
      );
    };

    // Handle invalid messages

    worker.onmessageerror = () => {
      finish(
        new Error(
          "Invalid execution response."
        ),
        null,
        true
      );
    };

    // Submit source code

    try {
      onStatus(
        "Preparing execution..."
      );

      worker.postMessage({
        language,
        code,
        stdin,
      });

    } catch (error) {
      finish(
        error,
        null,
        true
      );
    }
  });
}
