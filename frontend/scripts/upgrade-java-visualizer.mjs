
import {
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";

import path from "node:path";

import {
  fileURLToPath,
} from "node:url";

const root = fileURLToPath(
  new URL("../", import.meta.url)
);

const appPath = path.join(
  root,
  "src",
  "App.jsx"
);

const componentPath = path.join(
  root,
  "src",
  "components",
  "visualizer",
  "ExecutionVisualizer.jsx"
);

const servicePath = path.join(
  root,
  "src",
  "services",
  "visualizer.js"
);

// ========================================
// FILE VALIDATION
// ========================================

function readSource(filename) {
  if (!existsSync(filename)) {
    throw new Error(
      `Missing file: ${filename}`
    );
  }

  const source = readFileSync(
    filename,
    "utf8"
  ).replace(/\r\n/g, "\n");

  if (!source.trim()) {
    throw new Error(
      `Empty file: ${filename}`
    );
  }

  return source;
}

const originalApp =
  readSource(appPath);

const originalComponent =
  readSource(componentPath);

const originalService =
  readSource(servicePath);

let app = originalApp;

let component = originalComponent;

let service = originalService;

// ========================================
// VERSION GUARD
// ========================================

if (
  app.includes("SmartCompiler 4.0") &&
  component.includes("Real Java runtime snapshots") &&
  service.includes("visualizeJava") &&
  service.includes('"java"')
) {
  console.log(
    "SmartCompiler 4.0 migration is already installed."
  );

  process.exit(0);
}

if (!app.includes("SmartCompiler 3.3")) {
  throw new Error(
    "Expected SmartCompiler 3.3 App.jsx. No source files changed."
  );
}

if (
  !service.includes("visualizeCpp") ||
  !service.includes("stopCppVisualization")
) {
  throw new Error(
    "Expected the working C++ visualization service. No source files changed."
  );
}

function replaceRequired(
  source,
  search,
  replacement,
  description
) {
  if (!source.includes(search)) {
    throw new Error(
      `Migration stopped: ${description} was not found. No source files changed.`
    );
  }

  return source.replaceAll(
    search,
    replacement
  );
}

// ========================================
// VISUALIZATION SERVICE
// ========================================

service =
  `import {
  visualizeJava,
  stopJavaVisualization,
} from "./javaVisualizer";

` + service;

service = replaceRequired(
  service,
  `  "c",
  "cpp",
]);`,
  `  "c",
  "cpp",
  "java",
]);`,
  "Java language registration"
);

service = replaceRequired(
  service,
  `const execute =
    language === "cpp"
      ? visualizeCpp
      : visualizeC;`,
  `const execute =
    language === "java"
      ? visualizeJava
      : language === "cpp"
        ? visualizeCpp
        : visualizeC;`,
  "Java visualization dispatch"
);

service = replaceRequired(
  service,
  `const stop =
    language === "cpp"
      ? stopCppVisualization
      : stopCVisualization;`,
  `const stop =
    language === "java"
      ? stopJavaVisualization
      : language === "cpp"
        ? stopCppVisualization
        : stopCVisualization;`,
  "Java cancellation dispatch"
);

service = replaceRequired(
  service,
  `language === "c" ||
    language === "cpp"`,
  `language === "c" ||
    language === "cpp" ||
    language === "java"`,
  "Java service routing"
);

service = replaceRequired(
  service,
  "Visualization supports Python, JavaScript, C and C++.",
  "Visualization supports Python, JavaScript, C, C++ and Java.",
  "service support message"
);

// ========================================
// APP.JSX — APPLICATION VERSION
// ========================================

app = replaceRequired(
  app,
  "SmartCompiler 3.3",
  "SmartCompiler 4.0",
  "application version"
);

app = replaceRequired(
  app,
  "Visualization currently supports Python, JavaScript, C and C++.",
  "Visualization currently supports all five languages.",
  "application support message"
);

app = replaceRequired(
  app,
  "Visualization supports Python, JavaScript, C and C++",
  "Visualization supports all five languages",
  "toolbar support tooltip"
);

app = replaceRequired(
  app,
  "Visualize Python / JavaScript / C / C++",
  "Visualize current program",
  "visualization keyboard shortcut"
);

// ========================================
// JAVA RUNTIME STATUS
// ========================================

app = replaceRequired(
  app,
  `"Preparing JavaScript AST runtime..."`,
  `language === "java"
              ? "Preparing Java AST instrumentation..."
              : "Preparing JavaScript AST runtime..."`,
  "Java visualization preparation status"
);

app = replaceRequired(
  app,
  `"Python runtime visualization available."`,
  `language === "java"
                            ? "Remote Java visualization available."
                            : "Python runtime visualization available."`,
  "Java runtime description"
);

// ========================================
// JDoodle CREDIT CONFIRMATION
// ========================================

app = replaceRequired(
  app,
  `resetTrace();
    resetDiagnostic();
    resetExecutionResult();

    if (!code.trim())`,
  `if (
      language === "java" &&
      code.trim() &&
      !window.confirm(
        "Record Java execution using JDoodle? " +
        "This may consume an API execution credit. " +
        "Playback does not consume additional credits."
      )
    ) {
      return;
    }

    resetTrace();
    resetDiagnostic();
    resetExecutionResult();

    if (!code.trim())`,
  "Java execution credit confirmation"
);

// ========================================
// JAVA CANCELLATION MESSAGE
// ========================================

app = replaceRequired(
  app,
  `setTraceError(error.message);

      setOutput(error.message);`,
  `const stoppedRemoteJava =
        language === "java" &&
        error.message === "Visualization stopped.";

      const message = stoppedRemoteJava
        ? "Stopped waiting for Java visualization. Remote execution may continue."
        : error.message;

      setTraceError(message);

      setOutput(message);`,
  "Java remote cancellation message"
);

// ========================================
// VISUALIZER — LANGUAGE NAME
// ========================================

component = replaceRequired(
  component,
  `? "C++"
          : "Python";`,
  `? "C++"
          : language === "java"
            ? "Java"
            : "Python";`,
  "Java visualizer language name"
);

component = replaceRequired(
  component,
  `: "Real Python runtime snapshots"`,
  `: language === "java"
                      ? "Real Java runtime snapshots · JDoodle"
                      : "Real Python runtime snapshots"`,
  "Java visualizer heading"
);

// ========================================
// VISUALIZER — SUPPORTED LANGUAGES
// ========================================

component = replaceRequired(
  component,
  "Python, JavaScript, C & C++ visualization",
  "Five-language execution visualization",
  "supported language heading"
);

component = replaceRequired(
  component,
  "Select Python, JavaScript, C or C++ to",
  "Select a supported language to",
  "supported language description"
);

component = replaceRequired(
  component,
  "Java retains normal",
  "Normal compilers retain standard",
  "language fallback description"
);

component = replaceRequired(
  component,
  `language === "node" || language === "c" || language === "cpp"`,
  `language === "node" || language === "c" || language === "cpp" || language === "java"`,
  "Java caller frame explanation"
);

// ========================================
// JAVA EVENT LABELS
// ========================================

component = replaceRequired(
  component,
  `after: "After executing statement or block",`,
  `after: "After executing statement or block",
    caught: "Entered exception handler",`,
  "Java caught exception event"
);

// ========================================
// JAVA STACK AND QUEUE LABELS
// ========================================

component = replaceRequired(
  component,
  `data.container?.startsWith("std::stack")`,
  `(data.container?.startsWith("std::stack") ||
                data.container?.startsWith("Java Stack"))`,
  "Java stack TOP label"
);

component = replaceRequired(
  component,
  `data.container?.startsWith("std::queue")`,
  `(data.container?.startsWith("std::queue") ||
                  data.container?.includes("front first"))`,
  "Java queue FRONT label"
);

// ========================================
// JAVA SUPPORTED SUBSET NOTICE
// ========================================

component = replaceRequired(
  component,
  `Use Run code for unsupported C++ constructs.
                  </p>
                )}`,
  `Use Run code for unsupported C++ constructs.
                  </p>
                )}

                {language === "java" && (
                  <p>
                    Supports initialized local variables,
                    strings, arrays, ArrayLists, HashMaps,
                    stacks, queues, ordinary methods,
                    recursion and public-field objects.
                    Use Run code for unsupported constructs.
                  </p>
                )}`,
  "Java supported subset notice"
);

// ========================================
// ALWAYS SHOW REMOTE EXECUTION WARNING
// ========================================

component = replaceRequired(
  component,
  `</button>
          </div>

          {loading && (`,
  `</button>

            {language === "java" && (
              <p className="viz-muted">
                Java source code and standard input are sent
                to JDoodle. Each recording uses a remote
                execution request. Playback is local and free
                of additional execution requests.
              </p>
            )}
          </div>

          {loading && (`,
  "JDoodle visualizer notice"
);

// ========================================
// FINAL INTEGRATION GUARD
// ========================================

const checks = [
  [
    app.includes("SmartCompiler 4.0"),
    "Application version",
  ],
  [
    service.includes('"java"'),
    "Java language registration",
  ],
  [
    service.includes("visualizeJava"),
    "Java service dispatch",
  ],
  [
    service.includes("stopJavaVisualization"),
    "Java cancellation",
  ],
  [
    component.includes("Real Java runtime snapshots"),
    "Java visualizer heading",
  ],
  [
    component.includes("Java Stack"),
    "Java stack labels",
  ],
  [
    app.includes("API execution credit"),
    "JDoodle credit confirmation",
  ],
];

for (const [passed, name] of checks) {
  if (!passed) {
    throw new Error(
      `Final integration check failed: ${name}. No source files changed.`
    );
  }
}

// ========================================
// BACKUPS AND GUARDED WRITES
// ========================================

const timestamp = Date.now();

const backupDirectory =
  process.env.TEMP ||
  process.env.TMP ||
  root;

const updates = [
  {
    filename: appPath,

    original: originalApp,

    updated: app,

    backup: path.join(
      backupDirectory,
      `SmartCompiler-App-before-Java-${timestamp}.jsx`
    ),
  },
  {
    filename: componentPath,

    original: originalComponent,

    updated: component,

    backup: path.join(
      backupDirectory,
      `SmartCompiler-Visualizer-before-Java-${timestamp}.jsx`
    ),
  },
  {
    filename: servicePath,

    original: originalService,

    updated: service,

    backup: path.join(
      backupDirectory,
      `SmartCompiler-Service-before-Java-${timestamp}.js`
    ),
  },
];

// All replacement anchors are verified
// before writing any application file.

for (const update of updates) {
  writeFileSync(
    update.backup,
    update.original,
    "utf8"
  );
}

try {
  for (const update of updates) {
    writeFileSync(
      update.filename,
      update.updated,
      "utf8"
    );
  }

} catch (error) {
  for (const update of updates) {
    writeFileSync(
      update.filename,
      update.original,
      "utf8"
    );
  }

  throw error;
}

console.log(
  "\nSmartCompiler 4.0 migration complete.\n"
);

for (const update of updates) {
  console.log(
    `Updated: ${path.relative(root, update.filename)}`
  );

  console.log(
    `Backup:  ${update.backup}\n`
  );
}

console.log(
  "All five visualization language routes are registered."
);

console.log(
  "Existing compiler and backend files remain unchanged."
);
