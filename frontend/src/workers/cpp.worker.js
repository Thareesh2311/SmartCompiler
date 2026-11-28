
import {
  WASI,
  File,
  OpenFile,
  ConsoleStdout,
} from "@bjorn3/browser_wasi_shim";

const MAX_OUTPUT = 64000;

let compilerPromise = null;

// Load the WebAssembly compiler
function loadCompiler() {
  if (!compilerPromise) {
    const compilerURL = new URL(
      "/compiler/index.js",
      self.location.origin
    ).href;

    compilerPromise = import(
      /* @vite-ignore */ compilerURL
    ).catch((error) => {
      compilerPromise = null;
      throw error;
    });
  }

  return compilerPromise;
}

// Capture program output
function createOutputBuffer() {
  const decoder = new TextDecoder();

  let content = "";

  return {
    append(bytes) {
      const text = decoder.decode(bytes, {
        stream: true,
      });

      if (content.length < MAX_OUTPUT) {
        content = (
          content + text
        ).slice(0, MAX_OUTPUT);
      }
    },

    finish() {
      return (
        content + decoder.decode()
      ).slice(0, MAX_OUTPUT);
    },
  };
}

// Handle compilation and execution
self.onmessage = async (event) => {
  const {
    language,
    code,
    stdin = "",
  } = event.data;

  const stdout = createOutputBuffer();
  const stderr = createOutputBuffer();

  let diagnostics = "";
  let compileTime = null;

  try {
    if (
      language !== "c" &&
      language !== "cpp"
    ) {
      throw new Error(
        "Unsupported C/C++ language."
      );
    }

    // Initialize compiler
    self.postMessage({
      type: "status",
      message:
        "Loading C/C++ compiler. First run may take longer...",
    });

    const compiler = await loadCompiler();

    self.postMessage({
      type: "compiling",
      message: "Compiling source code...",
    });

    const startCompile = performance.now();

    const isCpp = language === "cpp";

    const fileName = isCpp
      ? "main.cpp"
      : "main.c";

    // IMPORTANT FIX:
    // Select the global Clang driver mode.
    // Unlike -x, this works after the input filename.

    const flags = isCpp
      ? [
          "--driver-mode=g++",
          "-std=c++20",
          "-O1",
          "-fno-exceptions",
        ]
      : [
          "--driver-mode=gcc",
          "-std=c17",
          "-O1",
        ];

    // Compile source code
    const result = await compiler.compile({
      source: code,
      fileName,
      flags,
    });

    compileTime = (
      performance.now() - startCompile
    ).toFixed(2);

    diagnostics = (
      result.compileOutput || ""
    ).slice(0, MAX_OUTPUT);

    // Handle compilation errors
    if (!result.module) {
      self.postMessage({
        type: "result",
        success: false,
        stdout: "",
        stderr:
          diagnostics || "Compilation failed.",
        compileTime,
      });

      return;
    }

    // Start execution
    self.postMessage({
      type: "running",
      message: "Executing compiled program...",
    });

    // Normalize standard input
    const normalizedInput = stdin
      .replace(/\r\n/g, "\n");

    const input = new TextEncoder().encode(
      normalizedInput &&
      !normalizedInput.endsWith("\n")
        ? normalizedInput + "\n"
        : normalizedInput
    );

    // Standard input, output and error descriptors
    const descriptors = [
      new OpenFile(new File(input)),

      new ConsoleStdout((bytes) => {
        stdout.append(bytes);
      }),

      new ConsoleStdout((bytes) => {
        stderr.append(bytes);
      }),
    ];

    // Initialize WASI runtime
    const wasi = new WASI(
      [fileName],
      [],
      descriptors
    );

    // Instantiate WebAssembly module
    const instance =
      await WebAssembly.instantiate(
        result.module,
        {
          wasi_snapshot_preview1:
            wasi.wasiImport,
        }
      );

    // Execute compiled program
    const startExecution = performance.now();

    const exitCode = wasi.start(instance);

    const executionTime = (
      performance.now() - startExecution
    ).toFixed(2);

    const errors = stderr.finish();

    // Return execution result
    self.postMessage({
      type: "result",

      success: exitCode === 0,

      stdout: stdout.finish(),

      stderr: [
        diagnostics,
        errors,
        exitCode !== 0
          ? `Program exited with code ${exitCode}`
          : "",
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, MAX_OUTPUT),

      compileTime,
      executionTime,
      exitCode,
    });
  } catch (error) {
    // Return runtime or compiler errors
    self.postMessage({
      type: "result",

      success: false,

      stdout: stdout.finish(),

      stderr: [
        diagnostics,
        stderr.finish(),
        error.message || String(error),
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, MAX_OUTPUT),

      compileTime,
    });
  }
};
