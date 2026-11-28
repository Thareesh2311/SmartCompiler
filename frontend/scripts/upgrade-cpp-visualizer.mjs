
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

let component = originalComponent;

if (
  app.includes("SmartCompiler 3.3") &&
  component.includes(
    "Real C++ runtime snapshots"
  )
) {
  console.log(
    "SmartCompiler 3.3 migration is already installed."
  );

  process.exit(0);
}

if (!app.includes("SmartCompiler 3.2")) {
  throw new Error(
    "Expected SmartCompiler 3.2 App.jsx. No UI source files changed."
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
      `Migration stopped: ${description} not found. No UI source files changed.`
    );
  }

  return source.replaceAll(
    search,
    replacement
  );
}

// ========================================
// APP.JSX
// ========================================

app = replaceRequired(
  app,
  "SmartCompiler 3.2",
  "SmartCompiler 3.3",
  "application version"
);

app = replaceRequired(
  app,
  "Visualization currently supports Python, JavaScript and C.",
  "Visualization currently supports Python, JavaScript, C and C++.",
  "visualization support message"
);

app = replaceRequired(
  app,
  "Visualization supports Python, JavaScript and C",
  "Visualization supports Python, JavaScript, C and C++",
  "toolbar tooltip"
);

app = replaceRequired(
  app,
  "Visualize Python / JavaScript / C",
  "Visualize Python / JavaScript / C / C++",
  "keyboard shortcut"
);

app = replaceRequired(
  app,
  `"Preparing C AST instrumentation..."`,
  `"Preparing C AST instrumentation..."`,
  "existing C status"
);

app = replaceRequired(
  app,
  `"Preparing JavaScript AST runtime..."`,
  `language === "cpp"
            ? "Preparing C++ AST instrumentation..."
            : "Preparing JavaScript AST runtime..."`,
  "C++ status"
);

app = replaceRequired(
  app,
  `"Python runtime visualization available."`,
  `language === "cpp"
                          ? "C++ runtime visualization available."
                          : "Python runtime visualization available."`,
  "C++ runtime description"
);

// ========================================
// SHARED VISUALIZER
// ========================================

component = replaceRequired(
  component,
  `? "C"
        : "Python";`,
  `? "C"
        : language === "cpp"
          ? "C++"
          : "Python";`,
  "C++ language name"
);

component = replaceRequired(
  component,
  `: "Real Python runtime snapshots"`,
  `: language === "cpp"
                    ? "Real C++ runtime snapshots"
                    : "Real Python runtime snapshots"`,
  "C++ heading"
);

component = replaceRequired(
  component,
  "Python, JavaScript & C visualization",
  "Python, JavaScript, C & C++ visualization",
  "supported language heading"
);

component = replaceRequired(
  component,
  "Select Python, JavaScript or C to",
  "Select Python, JavaScript, C or C++ to",
  "supported language description"
);

component = replaceRequired(
  component,
  "C++ and Java retain normal",
  "Java retains normal",
  "remaining language description"
);

component = replaceRequired(
  component,
  `language === "node" || language === "c"`,
  `language === "node" || language === "c" || language === "cpp"`,
  "caller frame explanation"
);

// ========================================
// STL CONTAINER LABELS
// ========================================

component = replaceRequired(
  component,
  `{data.type} · {data.length} items`,
  `{data.container || data.type} · {data.length} items`,
  "STL container labels"
);

component = replaceRequired(
  component,
  `<small>[{index}]</small>`,
  `<small>
              {index === 0 && data.container?.startsWith("std::stack")
                ? "TOP"
                : index === 0 && data.container?.startsWith("std::queue")
                  ? "FRONT"
                  : \`[\${index}]\`}
            </small>`,
  "stack and queue element labels"
);

// Display declared C++ types where
// available; preserve Python/JS/C types.

component = replaceRequired(
  component,
  `{variable.data.type}
                  </span>`,
  `{variable.data.declaredType || variable.data.type}
                  </span>`,
  "declared C++ variable types"
);

// ========================================
// C++ SUPPORTED SUBSET NOTICE
// ========================================

component = replaceRequired(
  component,
  `Run code for unsupported C constructs.
                  </p>
                )}`,
  `Run code for unsupported C constructs.
                  </p>
                )}

                {language === "cpp" && (
                  <p>
                    Supports initialized primitive variables,
                    arrays, strings, vectors, stacks, queues,
                    ordinary functions, loops, simple pointers,
                    references and basic public-data objects.
                    Use Run code for unsupported C++ constructs.
                  </p>
                )}`,
  "C++ supported subset notice"
);

// ========================================
// GUARDED BACKUPS AND WRITES
// ========================================

const timestamp = Date.now();

const backupDirectory =
  process.env.TEMP ||
  process.env.TMP ||
  root;

const appBackup = path.join(
  backupDirectory,
  `SmartCompiler-App-before-CPP-${timestamp}.jsx`
);

const componentBackup = path.join(
  backupDirectory,
  `SmartCompiler-Visualizer-before-CPP-${timestamp}.jsx`
);

// All required replacements have been
// checked before either file is modified.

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
  "SmartCompiler 3.3 migration complete."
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
