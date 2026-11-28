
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

function readSource(filename) {
  if (!existsSync(filename)) {
    throw new Error(
      `Missing file: ${filename}`
    );
  }

  return readFileSync(
    filename,
    "utf8"
  ).replace(/\r\n/g, "\n");
}

const originalApp =
  readSource(appPath);

const originalComponent =
  readSource(componentPath);

let app = originalApp;

let component =
  originalComponent;

if (
  app.includes("SmartCompiler 3.2") &&
  component.includes(
    "Real C runtime snapshots"
  )
) {
  console.log(
    "SmartCompiler 3.2 migration is already installed."
  );

  process.exit(0);
}

if (
  !app.includes(
    "SmartCompiler 3.1"
  )
) {
  throw new Error(
    "Expected SmartCompiler 3.1 App.jsx. No files changed."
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
// APP.JSX UPDATES
// ========================================

app = replaceRequired(
  app,
  "SmartCompiler 3.1",
  "SmartCompiler 3.2",
  "application version"
);

app = replaceRequired(
  app,
  "Visualization currently supports Python and JavaScript.",
  "Visualization currently supports Python, JavaScript and C.",
  "visualization support message"
);

app = replaceRequired(
  app,
  "Visualization supports Python and JavaScript",
  "Visualization supports Python, JavaScript and C",
  "visualization toolbar tooltip"
);

app = replaceRequired(
  app,
  "Visualize Python / JavaScript",
  "Visualize Python / JavaScript / C",
  "visualization keyboard shortcut"
);

app = replaceRequired(
  app,
  `"Preparing JavaScript AST runtime..."`,
  `language === "c"
          ? "Preparing C AST instrumentation..."
          : "Preparing JavaScript AST runtime..."`,
  "C visualization status"
);

app = replaceRequired(
  app,
  `"Python runtime visualization available."`,
  `language === "c"
                        ? "C runtime visualization available."
                        : "Python runtime visualization available."`,
  "C runtime information"
);

// C diagnostics can refer to generated
// source. Keep their highlights advisory.

app = replaceRequired(
  app,
  `language === "node" &&
          current.event === "error"`,
  `language !== "python" &&
          current.event === "error"`,
  "advisory error location"
);

// Display actual compilation metrics
// when returned by the C service.

app = replaceRequired(
  app,
  `setTrace(result);

      setStepIndex(0);`,
  `setTrace(result);

      setCompileTime(
        result.compileTime ?? null
      );

      setExecutionTime(
        result.executionTime ?? null
      );

      setStepIndex(0);`,
  "trace execution metrics"
);

// ========================================
// VISUALIZER COMPONENT UPDATES
// ========================================

component = replaceRequired(
  component,
  `const languageName =
    language === "node"
      ? "JavaScript"
      : "Python";`,
  `const languageName =
    language === "node"
      ? "JavaScript"
      : language === "c"
        ? "C"
        : "Python";`,
  "visualizer language names"
);

component = replaceRequired(
  component,
  `: "Real Python runtime snapshots"`,
  `: language === "c"
                  ? "Real C runtime snapshots"
                  : "Real Python runtime snapshots"`,
  "C visualizer heading"
);

component = replaceRequired(
  component,
  "Python & JavaScript visualization",
  "Python, JavaScript & C visualization",
  "unsupported language heading"
);

component = replaceRequired(
  component,
  "Select Python or JavaScript to",
  "Select Python, JavaScript or C to",
  "supported language description"
);

component = replaceRequired(
  component,
  "C, C++ and Java retain normal",
  "C++ and Java retain normal",
  "remaining language description"
);

component = replaceRequired(
  component,
  `line: "Before executing line",`,
  `line: "Before executing line",
    after: "After executing statement or block",`,
  "C post-statement event labels"
);

component = replaceRequired(
  component,
  `{language === "node" && (
                    <p className="viz-muted">
                      Suspended caller frames`,
  `{(language === "node" || language === "c") && (
                    <p className="viz-muted">
                      Suspended caller frames`,
  "C caller scope explanation"
);

component = replaceRequired(
  component,
  `{language === "node" &&
                        trace.errorLine &&`,
  `{language !== "python" &&
                        trace.errorLine &&`,
  "C advisory error diagnostic"
);

// Add a C-specific explanation to the
// existing empty-state interface.

component = replaceRequired(
  component,
  `Supports synchronous JavaScript.
                    Use normal Run code for unsupported
                    syntax and asynchronous programs.
                  </p>
                )}`,
  `Supports synchronous JavaScript.
                    Use normal Run code for unsupported
                    syntax and asynchronous programs.
                  </p>
                )}

                {language === "c" && (
                  <p>
                    Supports initialized primitive variables,
                    fixed-size arrays, ordinary functions,
                    loops and simple pointers. Use normal
                    Run code for unsupported C constructs.
                  </p>
                )}`,
  "C supported subset notice"
);

// Add pointer details to the variable
// inspector without changing Python or JS.

component = replaceRequired(
  component,
  `{formatValue(variable.data)}
                  </code>`,
  `{formatValue(variable.data)}
                  </code>

                  {variable.data.type === "pointer" && (
                    <div className="viz-muted">
                      {variable.data.cType}
                      {" · recorded address"}
                    </div>
                  )}`,
  "pointer address display"
);

// ========================================
// WRITE COMPLETE UPDATED FILES
// ========================================

// All expected anchors have been verified
// before writing either source file.

const timestamp = Date.now();

const backupDirectory =
  process.env.TEMP ||
  process.env.TMP ||
  root;

const appBackup = path.join(
  backupDirectory,
  `SmartCompiler-App-before-C-${timestamp}.jsx`
);

const componentBackup = path.join(
  backupDirectory,
  `SmartCompiler-Visualizer-before-C-${timestamp}.jsx`
);

writeFileSync(
  appBackup,
  originalApp,
  "utf8"
);

writeFileSync(
  componentBackup,
  originalComponent,
  "utf8"
);

try {
  writeFileSync(
    appPath,
    app,
    "utf8"
  );

  writeFileSync(
    componentPath,
    component,
    "utf8"
  );

} catch (error) {
  writeFileSync(
    appPath,
    originalApp,
    "utf8"
  );

  writeFileSync(
    componentPath,
    originalComponent,
    "utf8"
  );

  throw error;
}

console.log(
  "SmartCompiler 3.2 migration complete."
);

console.log(
  "Updated: src/App.jsx"
);

console.log(
  "Updated: src/components/visualizer/ExecutionVisualizer.jsx"
);

console.log(
  `App backup: ${appBackup}`
);

console.log(
  `Visualizer backup: ${componentBackup}`
);
