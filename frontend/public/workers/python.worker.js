
const PYODIDE_URL =
  "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";

let runtimePromise = null;

function initializePython() {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      importScripts(PYODIDE_URL + "pyodide.js");

      return await loadPyodide({
        indexURL: PYODIDE_URL,
      });
    })().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }

  return runtimePromise;
}

self.onmessage = async (event) => {
  const { code, stdin = "" } = event.data;

  let stdout = "";
  let stderr = "";
  let globals = null;

  const MAX_OUTPUT = 64000;

  function appendOutput(current, value) {
    return (
      current + String(value) + "\n"
    ).slice(0, MAX_OUTPUT);
  }

  try {
    self.postMessage({
      type: "status",
      message: "Initializing Python runtime...",
    });

    const pyodide = await initializePython();

    const inputLines = stdin
      ? stdin.replace(/\r\n/g, "\n").split("\n")
      : [];

    let inputIndex = 0;

    pyodide.setStdin({
      stdin: () =>
        inputIndex < inputLines.length
          ? inputLines[inputIndex++]
          : null,
      isatty: false,
    });

    pyodide.setStdout({
      batched: (value) => {
        stdout = appendOutput(stdout, value);
      },
    });

    pyodide.setStderr({
      batched: (value) => {
        stderr = appendOutput(stderr, value);
      },
    });

    self.postMessage({
      type: "running",
      message: "Executing Python...",
    });

    const startTime = performance.now();

    // Separate global variables for each execution.
    globals = pyodide.toPy({
      __name__: "__main__",
    });

    const result = await pyodide.runPythonAsync(code, {
      globals,
    });

    // Release returned Python proxy objects.
    if (result && typeof result.destroy === "function") {
      result.destroy();
    }

    self.postMessage({
      type: "result",
      success: true,
      stdout,
      stderr,
      executionTime:
        (performance.now() - startTime).toFixed(2),
    });
  } catch (error) {
    self.postMessage({
      type: "result",
      success: false,
      stdout,
      stderr:
        (stderr + (error.message || String(error)))
          .slice(0, MAX_OUTPUT),
    });
  } finally {
    if (globals) {
      globals.destroy();
    }
  }
};
