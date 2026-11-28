
import {
  readFileSync,
  writeFileSync,
  existsSync,
} from "node:fs";

import path from "node:path";

import {
  fileURLToPath,
} from "node:url";

import {
  parse,
} from "@babel/parser";

const root = fileURLToPath(
  new URL("../", import.meta.url)
);

const appPath = path.join(
  root,
  "src",
  "App.jsx"
);

const requiredFiles = [
  "src/services/workspaceStorage.js",
  "src/hooks/useWorkspace.js",
  "src/components/workspace/WorkspaceExplorer.jsx",
  "src/components/workspace/WorkspaceTabs.jsx",
  "src/components/workspace/Workspace.css",
];

for (const filename of requiredFiles) {
  const fullPath = path.join(root, filename);

  if (
    !existsSync(fullPath) ||
    !readFileSync(fullPath, "utf8").trim()
  ) {
    throw new Error(
      `Missing or empty file: ${filename}`
    );
  }
}

const original = readFileSync(
  appPath,
  "utf8"
).replace(/\r\n/g, "\n");

if (
  original.includes("SmartCompiler 4.1") &&
  original.includes("useWorkspace")
) {
  console.log(
    "SmartCompiler 4.1 is already installed."
  );

  process.exit(0);
}

if (!original.includes("SmartCompiler 4.0")) {
  throw new Error(
    "Expected SmartCompiler 4.0 App.jsx. No files changed."
  );
}

let app = original;

function replaceRequired(
  search,
  replacement,
  description
) {
  if (!app.includes(search)) {
    throw new Error(
      `Migration stopped: ${description} not found. App.jsx was not changed.`
    );
  }

  app = app.replace(
    search,
    replacement
  );

  console.log(
    `PASS: ${description}`
  );
}

function replaceFunction(
  functionName,
  replacement
) {
  const ast = parse(app, {
    sourceType: "module",
    plugins: ["jsx"],
  });

  const appFunction = ast.program.body.find(
    (node) =>
      node.type === "FunctionDeclaration" &&
      node.id?.name === "App"
  );

  if (!appFunction) {
    throw new Error(
      "Could not locate App component."
    );
  }

  const target = appFunction.body.body.find(
    (node) =>
      node.type === "FunctionDeclaration" &&
      node.id?.name === functionName
  );

  if (!target) {
    throw new Error(
      `Could not locate ${functionName}().`
    );
  }

  app =
    app.slice(0, target.start) +
    replacement +
    app.slice(target.end);

  console.log(
    `PASS: ${functionName}() integration`
  );
}

// ========================================
// IMPORT WORKSPACE COMPONENTS
// ========================================

replaceRequired(
  `import "./App.css";`,
  `import useWorkspace from "./hooks/useWorkspace";

import WorkspaceExplorer from
  "./components/workspace/WorkspaceExplorer";

import WorkspaceTabs from
  "./components/workspace/WorkspaceTabs";

import {
  getNodePath,
  LANGUAGE_EXTENSIONS,
} from "./services/workspaceStorage";

import "./App.css";`,
  "workspace imports"
);

// ========================================
// INITIALIZE WORKSPACE HOOK
// ========================================

replaceRequired(
  `const config = LANGUAGES[language];

  const code = codes[language];`,
  `const workspaceManager = useWorkspace({
    legacyCodes: initial.codes,
    preferredLanguage: initial.language,
    autoSave: settings.autoSave,
  });

  const activeWorkspaceFile =
    workspaceManager.activeFile;

  const activeFileId =
    activeWorkspaceFile?.id || null;

  const activeFilename =
    activeWorkspaceFile?.name || "No file";

  const activePath =
    activeWorkspaceFile
      ? getNodePath(
          workspaceManager.nodes,
          activeWorkspaceFile.id
        )
      : "No file selected";

  const fileLanguage =
    activeWorkspaceFile?.language ||
    "plaintext";

  const supportedFile =
    Boolean(
      activeWorkspaceFile &&
      Object.hasOwn(
        LANGUAGES,
        fileLanguage
      )
    );

  const config =
    supportedFile
      ? LANGUAGES[fileLanguage]
      : {
          name: "Plain Text",
          short: "TXT",
          filename: activeFilename,
          monaco: "plaintext",
          color: "#94a3b8",
          runtime: "No execution",
        };

  const code =
    activeWorkspaceFile?.content || "";`,
  "active workspace file"
);

// Keep the existing language state for
// old settings, but execution is guarded
// until it matches the selected file.

replaceRequired(
  `const executable =
    canExecute(language);`,
  `const executable =
    workspaceManager.ready &&
    supportedFile &&
    language === fileLanguage &&
    canExecute(language);`,
  "compiler language guard"
);

replaceRequired(
  `const visualizable =
    canVisualize(language);`,
  `const visualizable =
    workspaceManager.ready &&
    supportedFile &&
    language === fileLanguage &&
    canVisualize(language);`,
  "visualizer language guard"
);

// ========================================
// RESET RESULTS WHEN FILE CHANGES
// ========================================

replaceRequired(
  `// CLEAR STALE RESULTS`,
  `// CLEAR STALE RESULTS`,
  "existing result reset section"
);

const resetEffect = `
  useEffect(() => {
    if (!workspaceManager.ready) return;

    if (
      activeWorkspaceFile &&
      Object.hasOwn(
        LANGUAGES,
        activeWorkspaceFile.language
      )
    ) {
      setLanguage(
        activeWorkspaceFile.language
      );
    }

    setStdin("");
    setOutput("");
    setCompileTime(null);
    setExecutionTime(null);
    setExecutionStatus("idle");

    setExplanation(null);
    setAiError("");

    setDiagnostic("");
    setDebugLocation(null);
    setDebugRevision(
      (value) => value + 1
    );

    setTrace(null);
    setStepIndex(0);
    setTraceStatus("");
    setTraceError("");

    setRightTab("terminal");

    decorationsRef.current?.clear();

  }, [
    activeFileId,
    fileLanguage,
    workspaceManager.ready,
  ]);

`;

replaceRequired(
  `  function resetDiagnostic() {`,
  resetEffect +
    `  function resetDiagnostic() {`,
  "file switch result invalidation"
);

// ========================================
// SOURCE CODE EDITING
// ========================================

replaceFunction(
  "updateCode",
  `function updateCode(value) {
    if (
      !workspaceManager.ready ||
      !activeFileId ||
      isBusy()
    ) {
      return;
    }

    const nextCode = value ?? "";

    if (nextCode === code) return;

    if (
      !workspaceManager.updateFile(
        activeFileId,
        nextCode
      )
    ) {
      setNotice(
        "Unable to update workspace file."
      );

      return;
    }

    // Preserve the legacy language cache.
    // IndexedDB is the main file store.
    if (supportedFile) {
      setCodes((previous) => ({
        ...previous,
        [fileLanguage]: nextCode,
      }));
    }

    setExplanation(null);
    setAiError("");

    resetDiagnostic();
    resetTrace();
    resetExecutionResult();
  }`
);

// ========================================
// LANGUAGE SELECTOR
// ========================================

replaceFunction(
  "changeLanguage",
  `function changeLanguage(nextLanguage) {
    if (
      isBusy() ||
      !workspaceManager.ready ||
      !Object.hasOwn(
        LANGUAGES,
        nextLanguage
      )
    ) {
      return;
    }

    if (
      activeWorkspaceFile?.language ===
      nextLanguage
    ) {
      return;
    }

    const existing =
      workspaceManager.openFiles.find(
        (file) =>
          file.language === nextLanguage
      ) ||
      workspaceManager.nodes.find(
        (file) =>
          file.kind === "file" &&
          file.language === nextLanguage
      );

    if (existing) {
      workspaceManager.openFile(existing.id);
      return;
    }

    const extension =
      LANGUAGE_EXTENSIONS[nextLanguage];

    const parentId =
      workspaceManager.workspace.selectedFolderId;

    let filename =
      nextLanguage === "java"
        ? "Main.java"
        : "main" + extension;

    let index = 2;

    while (
      workspaceManager.nodes.some(
        (node) =>
          node.parentId === parentId &&
          node.name.toLowerCase() ===
            filename.toLowerCase()
      )
    ) {
      filename =
        "main-" + index++ + extension;
    }

    workspaceManager.createFile(
      filename,
      parentId,
      DEFAULT_CODE[nextLanguage]
    );
  }`
);

// ========================================
// DOWNLOAD ACTIVE FILE
// ========================================

replaceFunction(
  "downloadCode",
  `function downloadCode() {
    if (!activeFileId) {
      setNotice("No active file.");
      return;
    }

    workspaceManager.downloadFile(
      activeFileId
    );

    setNotice(
      "Source export requested"
    );
  }`
);

// ========================================
// RESET ACTIVE FILE
// ========================================

replaceFunction(
  "resetCode",
  `function resetCode() {
    if (
      isBusy() ||
      !supportedFile ||
      !activeFileId
    ) {
      return;
    }

    if (
      !window.confirm(
        "Replace this file with the starter program?"
      )
    ) {
      return;
    }

    updateCode(
      DEFAULT_CODE[fileLanguage]
    );

    setNotice(
      "Starter program restored"
    );
  }`
);

// ========================================
// SAVE WORKSPACE
// ========================================

replaceRequired(
  `const saveWorkspace = useCallback(`,
  `const saveLegacyWorkspace = useCallback(`,
  "legacy settings save function"
);

replaceRequired(
  `  // ======================================
  // MONACO EDITOR`,
  `  async function saveWorkspace() {
    saveLegacyWorkspace();

    const success =
      await workspaceManager.save();

    setNotice(
      success
        ? "Workspace saved locally"
        : "Workspace save failed."
    );
  }

  // ======================================
  // MONACO EDITOR`,
  "combined workspace save"
);

// ========================================
// EXECUTION GUARDS
// ========================================

replaceRequired(
  `async function explainCode() {
    if (isBusy()) return;`,
  `async function explainCode() {
    if (
      isBusy() ||
      !supportedFile ||
      !workspaceManager.ready ||
      fileLanguage !== language
    ) {
      return;
    }`,
  "AI source file guard"
);

replaceRequired(
  `async function runVisualization() {
    if (isBusy()) return;`,
  `async function runVisualization() {
    if (
      isBusy() ||
      !workspaceManager.ready ||
      !supportedFile ||
      fileLanguage !== language
    ) {
      return;
    }`,
  "visualization source file guard"
);

replaceRequired(
  `readOnly: busy,`,
  `readOnly:
        busy ||
        !workspaceManager.ready ||
        !activeFileId,`,
  "editor read-only state"
);

replaceRequired(
  `settings.tabSize,
      busy,`,
  `settings.tabSize,
      busy,
      workspaceManager.ready,
      activeFileId,`,
  "editor option dependencies"
);

// ========================================
// FILE EXPLORER
// ========================================

replaceRequired(
  `<div className="explorer-footer">`,
  `<WorkspaceExplorer
              manager={workspaceManager}
              busy={busy}
            />

            <div className="explorer-footer">`,
  "workspace folder explorer"
);

// ========================================
// EDITOR TABS
// ========================================

replaceRequired(
  `<div className="editor-tab">
                  <LanguageIcon
                    language={language}
                  />

                  <span>{config.filename}</span>

                  <span className="file-dot" />
                </div>`,
  `<WorkspaceTabs
                  manager={workspaceManager}
                  busy={busy}
                />`,
  "multiple editor tabs"
);

// ========================================
// MONACO MODEL IDENTITY
// ========================================

replaceRequired(
  `path={config.filename}
                    language={config.monaco}`,
  `key={activeFileId || "empty-workspace"}
                    path={activeFileId
                      ? "workspace/" +
                        activeFileId +
                        "/" +
                        activeFilename
                      : "workspace/empty.txt"}
                    language={config.monaco}`,
  "unique Monaco file models"
);

// Re-create the decorations collection
// whenever Monaco mounts a new editor.

replaceRequired(
  `setEditorReady(true);`,
  `setEditorReady(true);
    editor.getModel()?.onWillDispose(() => {
      if (editorRef.current === editor) {
        decorationsRef.current = null;
      }
    });`,
  "editor model cleanup"
);

// ========================================
// DISPLAY ACTIVE FILENAMES
// ========================================

const filenameMatches =
  app.split("{config.filename}").length - 1;

if (!filenameMatches) {
  throw new Error(
    "Could not find active filename labels."
  );
}

app = app.replaceAll(
  "{config.filename}",
  "{activeFilename}"
);

replaceRequired(
  `<span>workspace</span>

                <ChevronRight size={12} />

                <span>{activeFilename}</span>`,
  `<span>workspace</span>

                <ChevronRight size={12} />

                <span title={activePath}>
                  {activePath}
                </span>`,
  "workspace path breadcrumb"
);

// ========================================
// STATUS BAR
// ========================================

replaceRequired(
  `{saveStatus}`,
  `{workspaceManager.status}`,
  "workspace storage status"
);

replaceRequired(
  `Saved source code stays in this
                browser. Do not store confidential
                code or credentials.`,
  `Workspace files stay in IndexedDB in
                this browser. Export a ZIP backup
                before clearing browser storage.`,
  "workspace privacy notice"
);

// ========================================
// APPLICATION VERSION
// ========================================

replaceRequired(
  "SmartCompiler 4.0",
  "SmartCompiler 4.1",
  "application version"
);

// ========================================
// FINAL SYNTAX VALIDATION
// ========================================

parse(app, {
  sourceType: "module",
  plugins: ["jsx"],
});

console.log(
  "PASS: Updated App.jsx syntax"
);

const backupPath = path.join(
  process.env.TEMP ||
    process.env.TMP ||
    root,

  `SmartCompiler-App-before-Workspace-${Date.now()}.jsx`
);

writeFileSync(
  backupPath,
  original,
  "utf8"
);

try {
  writeFileSync(
    appPath,
    app,
    "utf8"
  );

} catch (error) {
  writeFileSync(
    appPath,
    original,
    "utf8"
  );

  throw error;
}

console.log(
  "\nSmartCompiler 4.1 migration complete."
);

console.log(
  "Updated: src/App.jsx"
);

console.log(
  `Backup: ${backupPath}`
);

console.log(
  "All existing compiler and visualizer services remain unchanged."
);
