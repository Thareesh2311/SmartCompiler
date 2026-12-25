import CodingMentor from "./components/CodingMentor";
import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  lazy,
  Suspense,
} from "react";

import {
  Terminal,
  Code2,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Square,
  Sparkles,
  Settings,
  Sun,
  Moon,
  Copy,
  Download,
  RotateCcw,
  Maximize,
  Minimize,
  Focus,
  FileCode,
  Check,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Loader2,
  Keyboard,
  ChevronDown,
  ChevronRight,
  Save,
  X,
  Cpu,
  Clock,
  BookOpen,
  ListOrdered,
  Workflow,
  GripVertical,
  Info,
  Bug,
} from "lucide-react";

import {
  executeCode,
  canExecute,
  stopExecution,
} from "./services/browserCompiler";

import {
  analyzeDiagnostic,
} from "./services/diagnostics";

import {
  visualizeCode,
  canVisualize,
  stopVisualization,
} from "./services/visualizer";

import DebugAssistant from
  "./components/debugger/DebugAssistant";

import ExecutionVisualizer from
  "./components/visualizer/ExecutionVisualizer";

import useWorkspace from "./hooks/useWorkspace";

import WorkspaceExplorer from
  "./components/workspace/WorkspaceExplorer";

import WorkspaceTabs from
  "./components/workspace/WorkspaceTabs";

import {
  getNodePath,
  LANGUAGE_EXTENSIONS,
} from "./services/workspaceStorage";

import "./App.css";

// ========================================
// CONFIGURATION
// ========================================

const Editor = lazy(
  () => import("@monaco-editor/react")
);

const API_URL = (
  import.meta.env.VITE_API_URL ||
  (
    import.meta.env.DEV
      ? "http://localhost:5000"
      : ""
  )
).replace(/\/+$/, "");

const STORAGE_KEY =
  "smartcompiler-workspace-v2";

const LANGUAGES = {
  python: {
    name: "Python",
    short: "PY",
    filename: "main.py",
    monaco: "python",
    color: "#5795d5",
    runtime: "Pyodide",
  },

  node: {
    name: "JavaScript",
    short: "JS",
    filename: "main.js",
    monaco: "javascript",
    color: "#e3c54c",
    runtime: "Web Worker",
  },

  c: {
    name: "C",
    short: "C",
    filename: "main.c",
    monaco: "c",
    color: "#659ad2",
    runtime: "Clang WASM",
  },

  cpp: {
    name: "C++",
    short: "C++",
    filename: "main.cpp",
    monaco: "cpp",
    color: "#7598e8",
    runtime: "Clang WASM",
  },

  java: {
    name: "Java",
    short: "JV",
    filename: "Main.java",
    monaco: "java",
    color: "#e09a55",
    runtime: "JDoodle",
  },
};

const DEFAULT_CODE = {
  python: `def main():
    print("Hello from Python")


if __name__ == "__main__":
    main()`,

  node: `function main() {
    console.log("Hello from JavaScript");
}

main();`,

  c: `#include <stdio.h>

int main() {
    printf("Hello from C\\n");
    return 0;
}`,

  cpp: `#include <iostream>
using namespace std;

int main() {
    cout << "Hello from C++" << endl;
    return 0;
}`,

  java: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello from Java");
    }
}`,
};

const DEFAULT_SETTINGS = {
  fontSize: 14,
  minimap: false,
  wordWrap: true,
  lineNumbers: true,
  autoSave: true,
  tabSize: 4,
};

const STATUS_TEXT = {
  idle: "Ready",
  running: "Running",
  success: "Execution completed",
  error: "Execution failed",
  stopped: "Cancelled",
};

const AI_TABS = [
  {
    id: "summary",
    label: "Summary",
    icon: BookOpen,
  },
  {
    id: "lines",
    label: "Line by line",
    icon: ListOrdered,
  },
  {
    id: "complexity",
    label: "Complexity",
    icon: Cpu,
  },
  {
    id: "dryrun",
    label: "Dry run",
    icon: Workflow,
  },
];

// ========================================
// LOCAL STORAGE
// ========================================

function readWorkspace() {
  const defaults = {
    language: "python",
    codes: { ...DEFAULT_CODE },
    theme: "dark",
    settings: { ...DEFAULT_SETTINGS },
    split: 60,
    sidebarOpen: true,
  };

  try {
    const raw =
      localStorage.getItem(STORAGE_KEY);

    if (!raw) return defaults;

    const saved = JSON.parse(raw);

    if (!saved || typeof saved !== "object") {
      return defaults;
    }

    const codes = { ...DEFAULT_CODE };

    for (const key of Object.keys(codes)) {
      if (
        typeof saved.codes?.[key] === "string"
      ) {
        codes[key] = saved.codes[key];
      }
    }

    const oldSettings =
      saved.settings || {};

    const fontSize =
      Number(oldSettings.fontSize);

    const split = Number(saved.split);

    return {
      language: Object.hasOwn(
        LANGUAGES,
        saved.language
      )
        ? saved.language
        : "python",

      codes,

      theme:
        saved.theme === "light"
          ? "light"
          : "dark",

      settings: {
        fontSize: Number.isFinite(fontSize)
          ? Math.max(
              12,
              Math.min(24, fontSize)
            )
          : 14,

        minimap:
          oldSettings.minimap === true,

        wordWrap:
          oldSettings.wordWrap !== false,

        lineNumbers:
          oldSettings.lineNumbers !== false,

        autoSave:
          oldSettings.autoSave !== false,

        tabSize:
          Number(oldSettings.tabSize) === 2
            ? 2
            : 4,
      },

      split: Number.isFinite(split)
        ? Math.max(
            35,
            Math.min(75, split)
          )
        : 60,

      sidebarOpen:
        saved.sidebarOpen !== false,
    };

  } catch {
    return defaults;
  }
}

// ========================================
// REUSABLE COMPONENTS
// ========================================

function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  active = false,
  className = "",
}) {
  return (
    <button
      type="button"
      className={
        `icon-button ${active ? "active" : ""} ${className}`
      }
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={16} strokeWidth={1.8} />
    </button>
  );
}

function LanguageIcon({ language }) {
  const config = LANGUAGES[language];

  return (
    <span
      className="language-icon"
      style={{ color: config.color }}
      aria-hidden="true"
    >
      {config.short}
    </span>
  );
}

function EditorLoading() {
  return (
    <div
      className="editor-loading"
      role="status"
    >
      <Loader2 size={26} className="spin" />

      <span>
        Loading Monaco Editor...
      </span>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  description,
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={25} strokeWidth={1.5} />
      </div>

      <h3>{title}</h3>

      <p>{description}</p>
    </div>
  );
}

// ========================================
// GROQ EXPLANATION API
// ========================================

async function requestExplanation(
  language,
  code
) {
  if (!API_URL) {
    throw new Error(
      "AI backend configuration is missing."
    );
  }

  let response;

  try {
    response = await fetch(
      `${API_URL}/api/explain`,
      {
        method: "POST",

        headers: {
          "Content-Type": "application/json",
        },

        signal: AbortSignal.timeout(90000),

        body: JSON.stringify({
          language,
          code,
        }),
      }
    );

  } catch (error) {
    if (
      error.name === "TimeoutError" ||
      error.name === "AbortError"
    ) {
      throw new Error(
        "AI request timed out."
      );
    }

    throw new Error(
      "Unable to connect to the AI backend."
    );
  }

  const data =
    await response.json().catch(
      () => null
    );

  if (
    !response.ok ||
    !data?.success
  ) {
    throw new Error(
      data?.error ||
      "Unable to generate AI explanation."
    );
  }

  if (!data.explanation) {
    throw new Error(
      "Empty AI explanation."
    );
  }

  return data.explanation;
}

// ========================================
// AI RESULTS
// ========================================

function AIResults({
  explanation,
  tab,
}) {
  if (!explanation) return null;

  if (typeof explanation === "string") {
    return (
      <pre className="ai-message">
        {explanation}
      </pre>
    );
  }

  if (tab === "summary") {
    return (
      <div className="ai-result-content">
        <div className="section-eyebrow">
          PROGRAM OVERVIEW
        </div>

        <h3>What this program does</h3>

        <p>
          {explanation.summary ||
            "No summary was returned."}
        </p>

        <div className="complexity-grid">
          <div className="complexity-card">
            <Clock size={17} />

            <span>Time complexity</span>

            <strong>
              {explanation.timeComplexity ||
                "Not available"}
            </strong>
          </div>

          <div className="complexity-card">
            <Cpu size={17} />

            <span>Space complexity</span>

            <strong>
              {explanation.spaceComplexity ||
                "Not available"}
            </strong>
          </div>
        </div>
      </div>
    );
  }

  if (tab === "lines") {
    const lines =
      Array.isArray(explanation.lineByLine)
        ? explanation.lineByLine
        : [];

    return (
      <div className="ai-result-content">
        <div className="section-eyebrow">
          SOURCE CODE ANALYSIS
        </div>

        <h3>Line-by-line explanation</h3>

        {!lines.length && (
          <p>
            No line explanations were returned.
          </p>
        )}

        {lines.map((item, index) => (
          <div
            className="analysis-line"
            key={index}
          >
            <div className="analysis-line-number">
              Line {item.line}
            </div>

            {item.code && (
              <pre>{item.code}</pre>
            )}

            <p>{item.explanation}</p>
          </div>
        ))}
      </div>
    );
  }

  if (tab === "complexity") {
    return (
      <div className="ai-result-content">
        <div className="section-eyebrow">
          ALGORITHM ANALYSIS
        </div>

        <h3>Performance and memory</h3>

        <div className="complexity-detail">
          <div className="complexity-heading">
            <Clock size={18} />

            Time complexity
          </div>

          <p>
            {explanation.timeComplexity ||
              "Not available"}
          </p>
        </div>

        <div className="complexity-detail">
          <div className="complexity-heading">
            <Cpu size={18} />

            Space complexity
          </div>

          <p>
            {explanation.spaceComplexity ||
              "Not available"}
          </p>
        </div>

        <p className="muted-text">
          AI complexity estimates should be
          independently verified.
        </p>
      </div>
    );
  }

  return (
    <div className="ai-result-content">
      <div className="section-eyebrow">
        EXECUTION WALKTHROUGH
      </div>

      <h3>Illustrative dry run</h3>

      <pre className="dry-run">
        {typeof explanation.dryRun === "object"
          ? JSON.stringify(
              explanation.dryRun,
              null,
              2
            )
          : explanation.dryRun ||
            "No dry run was returned."}
      </pre>

      <p className="muted-text">
        This is an AI illustration. Use
        Visualize for actual Python and
        JavaScript runtime snapshots.
      </p>
    </div>
  );
}

// ========================================
// MAIN APP
// ========================================

function App() {
  const [initial] = useState(readWorkspace);

  const [language, setLanguage] =
    useState(initial.language);

  const [codes, setCodes] =
    useState(initial.codes);

  const [theme, setTheme] =
    useState(initial.theme);

  const [settings, setSettings] =
    useState(initial.settings);

  const [split, setSplit] =
    useState(initial.split);

  const [sidebarOpen, setSidebarOpen] =
    useState(initial.sidebarOpen);

  // Normal execution

  const [stdin, setStdin] =
    useState("");

  const [output, setOutput] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  const [executionTime, setExecutionTime] =
    useState(null);

  const [compileTime, setCompileTime] =
    useState(null);

  const [executionStatus, setExecutionStatus] =
    useState("idle");

  // AI assistant

  const [explanation, setExplanation] =
    useState(null);

  const [explainLoading, setExplainLoading] =
    useState(false);

  const [aiError, setAiError] =
    useState("");

  const [aiTab, setAiTab] =
    useState("summary");

  // Debug assistant

  const [diagnostic, setDiagnostic] =
    useState("");

  const [debugLoading, setDebugLoading] =
    useState(false);

  const [debugRevision, setDebugRevision] =
    useState(0);

  const [debugLocation, setDebugLocation] =
    useState(null);

  // Execution visualizer

  const [trace, setTrace] =
    useState(null);

  const [traceLoading, setTraceLoading] =
    useState(false);

  const [traceStatus, setTraceStatus] =
    useState("");

  const [traceError, setTraceError] =
    useState("");

  const [stepIndex, setStepIndex] =
    useState(0);

  // Workspace UI

  const [rightTab, setRightTab] =
    useState("terminal");

  const [settingsOpen, setSettingsOpen] =
    useState(false);

  const [shortcutsOpen, setShortcutsOpen] =
    useState(false);

  const [focusMode, setFocusMode] =
    useState(false);

  const [isFullscreen, setIsFullscreen] =
    useState(false);

  const [inputOpen, setInputOpen] =
    useState(true);

  const [notice, setNotice] =
    useState("");

  const [saveStatus, setSaveStatus] =
    useState("Ready");

  const [cursor, setCursor] =
    useState({
      line: 1,
      column: 1,
    });

  const [dragging, setDragging] =
    useState(false);

  const [editorReady, setEditorReady] =
    useState(false);

  // Refs

  const workspaceRef = useRef(null);
  const editorRef = useRef(null);
  const decorationsRef = useRef(null);
  const cursorSubscription = useRef(null);

  const appRef = useRef(null);

  const busyRef = useRef(false);

  const debugBusyRef = useRef(false);

  const latestSnapshot = useRef(null);

  // Derived state

  const workspaceManager = useWorkspace({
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
    activeWorkspaceFile?.content || "";

  const darkMode = theme === "dark";

  const isJava = language === "java";

  const executable =
    workspaceManager.ready &&
    supportedFile &&
    language === fileLanguage &&
    canExecute(language);

  const visualizable =
    workspaceManager.ready &&
    supportedFile &&
    language === fileLanguage &&
    canVisualize(language);

  const busy =
    loading ||
    explainLoading ||
    debugLoading ||
    traceLoading;

  latestSnapshot.current = {
    language,
    codes,
    theme,
    settings,
    split,
    sidebarOpen,
  };

  function isBusy() {
    return (
      busyRef.current ||
      debugBusyRef.current
    );
  }

  const handleDebugBusy = useCallback(
    (value) => {
      debugBusyRef.current = value;

      setDebugLoading(value);
    },
    []
  );

  // ======================================
  // WORKSPACE PERSISTENCE
  // ======================================

  const persistWorkspace = useCallback(
    (workspace) => {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(workspace)
        );

        setSaveStatus("Saved locally");

        return true;

      } catch {
        setSaveStatus("Not saved");

        return false;
      }
    },
    []
  );

  const saveLegacyWorkspace = useCallback(
    () => {
      if (
        persistWorkspace(
          latestSnapshot.current
        )
      ) {
        setNotice(
          "Workspace saved locally"
        );

      } else {
        setNotice(
          "Unable to save workspace."
        );
      }
    },
    [persistWorkspace]
  );

  useEffect(() => {
    if (!settings.autoSave) {
      setSaveStatus("Auto-save off");
      return;
    }

    setSaveStatus("Saving...");

    const timer = setTimeout(() => {
      persistWorkspace(
        latestSnapshot.current
      );
    }, 500);

    return () => clearTimeout(timer);

  }, [
    codes,
    language,
    theme,
    settings,
    split,
    sidebarOpen,
    persistWorkspace,
  ]);

  useEffect(() => {
    function onPageHide() {
      const current =
        latestSnapshot.current;

      if (!current?.settings.autoSave) {
        return;
      }

      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(current)
        );

      } catch {
        // Browser storage may be blocked.
      }
    }

    window.addEventListener(
      "pagehide",
      onPageHide
    );

    return () => {
      window.removeEventListener(
        "pagehide",
        onPageHide
      );
    };
  }, []);

  async function saveWorkspace() {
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
  // MONACO EDITOR
  // ======================================

  function handleEditorMount(editor) {
    editorRef.current = editor;

    decorationsRef.current =
      editor.createDecorationsCollection([]);

    cursorSubscription.current?.dispose();

    cursorSubscription.current =
      editor.onDidChangeCursorPosition(
        (event) => {
          setCursor({
            line:
              event.position.lineNumber,

            column:
              event.position.column,
          });
        }
      );

    setEditorReady(true);
    editor.getModel()?.onWillDispose(() => {
      if (editorRef.current === editor) {
        decorationsRef.current = null;
      }
    });
  }

  useEffect(() => {
    return () => {
      cursorSubscription.current?.dispose();

      stopVisualization();

      stopExecution();
    };
  }, []);

  useEffect(() => {
    if (!editorReady) return;

    const editor = editorRef.current;

    const model = editor?.getModel();

    const collection =
      decorationsRef.current;

    if (!model || !collection) return;

    collection.clear();

    let line = null;

    let className = "";

    let gutter = "";

    if (
      rightTab === "visualizer" &&
      !focusMode &&
      !traceLoading
    ) {
      const current =
        trace?.steps?.[stepIndex];

      if (
        current &&
        current.event !== "completed"
      ) {
        line = current.line;

        const failed =
          current.event === "exception" ||
          current.event === "error";

        const advisoryLocation =
          language !== "python" &&
          current.event === "error" &&
          !trace.errorLineConfirmed;

        className =
          advisoryLocation
            ? "debug-review-line"
            : failed
              ? "viz-exception-line"
              : "viz-active-line";

        gutter =
          advisoryLocation
            ? "debug-review-gutter"
            : failed
              ? "viz-exception-gutter"
              : "viz-active-gutter";
      }

    } else if (debugLocation) {
      line = debugLocation.line;

      className =
        debugLocation.confirmed
          ? "debug-error-line"
          : "debug-review-line";

      gutter =
        debugLocation.confirmed
          ? "debug-error-gutter"
          : "debug-review-gutter";
    }

    if (
      !Number.isInteger(line) ||
      line < 1 ||
      line > model.getLineCount()
    ) {
      return;
    }

    collection.set([
      {
        range: {
          startLineNumber: line,
          startColumn: 1,
          endLineNumber: line,
          endColumn: 1,
        },

        options: {
          isWholeLine: true,

          className,

          linesDecorationsClassName:
            gutter,
        },
      },
    ]);

    editor.revealLineInCenterIfOutsideViewport(
      line
    );

  }, [
    editorReady,
    rightTab,
    focusMode,
    trace,
    traceLoading,
    stepIndex,
    debugLocation,
    language,
    code,
  ]);

  const handleDebugHighlight = useCallback(
    (line, reportedError) => {
      if (
        !Number.isInteger(line) ||
        line < 1 ||
        line > code.split("\n").length
      ) {
        return;
      }

      const local = analyzeDiagnostic({
        language,
        code,
        error: diagnostic,
      });

      setDebugLocation({
        line,

        confirmed: Boolean(
          reportedError &&
          local?.line === line
        ),
      });

      editorRef.current
        ?.revealLineInCenterIfOutsideViewport(
          line
        );
    },

    [
      language,
      code,
      diagnostic,
    ]
  );

  const editorOptions = useMemo(
    () => ({
      fontSize: settings.fontSize,

      fontFamily:
        "Cascadia Code, Consolas, monospace",

      fontLigatures: true,

      minimap: {
        enabled: settings.minimap,
      },

      lineNumbers:
        settings.lineNumbers
          ? "on"
          : "off",

      wordWrap:
        settings.wordWrap
          ? "on"
          : "off",

      tabSize: settings.tabSize,

      automaticLayout: true,

      scrollBeyondLastLine: false,

      readOnly:
        busy ||
        !workspaceManager.ready ||
        !activeFileId,

      smoothScrolling: false,

      renderLineHighlight: "line",

      padding: {
        top: 14,
        bottom: 14,
      },

      scrollbar: {
        verticalScrollbarSize: 9,
        horizontalScrollbarSize: 9,
      },
    }),

    [
      settings.fontSize,
      settings.minimap,
      settings.lineNumbers,
      settings.wordWrap,
      settings.tabSize,
      busy,
      workspaceManager.ready,
      activeFileId,
    ]
  );

  // ======================================
  // CLEAR STALE RESULTS
  // ======================================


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

  function resetDiagnostic() {
    setDiagnostic("");

    setDebugLocation(null);

    setDebugRevision(
      (value) => value + 1
    );
  }

  function resetTrace() {
    setTrace(null);
    setStepIndex(0);
    setTraceStatus("");
    setTraceError("");
  }

  function resetExecutionResult() {
    setOutput("");
    setCompileTime(null);
    setExecutionTime(null);
    setExecutionStatus("idle");
  }

  function updateCode(value) {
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
  }

  function changeLanguage(nextLanguage) {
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
  }

  function changeInput(value) {
    if (isBusy()) return;

    setStdin(value);

    resetDiagnostic();
    resetTrace();
    resetExecutionResult();
  }

  // ======================================
  // NORMAL CODE EXECUTION
  // ======================================

  async function runCode() {
    if (
      isBusy() ||
      !executable
    ) {
      return;
    }

    setFocusMode(false);
    setRightTab("terminal");

    resetDiagnostic();

    setCompileTime(null);
    setExecutionTime(null);

    if (!code.trim()) {
      setOutput(
        "Please enter some source code."
      );

      setExecutionStatus("error");

      return;
    }

    if (
      code.length > 20000 ||
      stdin.length > 5000
    ) {
      setOutput(
        "Source code or standard input exceeds the supported limit."
      );

      setExecutionStatus("error");

      return;
    }

    busyRef.current = true;

    setLoading(true);

    setExecutionStatus("running");

    setOutput(
      isJava
        ? "Connecting to JDoodle..."
        : "Preparing execution..."
    );

    try {
      const result = await executeCode(
        language,
        code,
        stdin,
        setOutput
      );

      setCompileTime(
        result.compileTime ?? null
      );

      setExecutionTime(
        result.executionTime ?? null
      );

      const combinedOutput = [
        result.stdout,
        result.stderr,
      ]
        .filter(Boolean)
        .join("\n");

      setOutput(
        combinedOutput ||
        (
          result.success
            ? "Program completed successfully with no output."
            : "Program execution failed."
        )
      );

      setExecutionStatus(
        result.success
          ? "success"
          : "error"
      );

      if (!result.success) {
        const actualError =
          result.stderr ||
          combinedOutput ||
          "Program execution failed.";

        setDiagnostic(actualError);

        const diagnosis =
          analyzeDiagnostic({
            language,
            code,
            error: actualError,
          });

        if (diagnosis?.line) {
          setDebugLocation({
            line: diagnosis.line,
            confirmed: true,
          });
        }
      }

    } catch (error) {
      const stopped =
        error.message === "Execution stopped.";

      const errorMessage =
        stopped && isJava
          ? "Stopped waiting for the Java result. Remote execution may continue."
          : "Error: " + error.message;

      setOutput(errorMessage);

      setExecutionStatus(
        stopped
          ? "stopped"
          : "error"
      );

      if (!stopped) {
        setDiagnostic(errorMessage);
      }

    } finally {
      busyRef.current = false;

      setLoading(false);
    }
  }

  // ======================================
  // PYTHON + JAVASCRIPT VISUALIZATION
  // ======================================

  async function runVisualization() {
    if (
      isBusy() ||
      !workspaceManager.ready ||
      !supportedFile ||
      fileLanguage !== language
    ) {
      return;
    }

    setFocusMode(false);

    setRightTab("visualizer");

    if (!visualizable) {
      setTraceError(
        "Visualization currently supports all five languages."
      );

      return;
    }

    if (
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

    if (!code.trim()) {
      setTraceError(
        "Please enter some source code."
      );

      return;
    }

    busyRef.current = true;

    setTraceLoading(true);

    setExecutionStatus("running");

    setTraceStatus(
      language === "python"
        ? "Preparing Python runtime..."
        : language === "c"
          ? "Preparing C AST instrumentation..."
          : language === "cpp"
            ? "Preparing C++ AST instrumentation..."
            : language === "java"
              ? "Preparing Java AST instrumentation..."
              : "Preparing JavaScript AST runtime..."
    );

    try {
      const result = await visualizeCode(
        language,
        code,
        stdin,
        setTraceStatus
      );

      setTrace(result);

      setCompileTime(
        result.compileTime ?? null
      );

      setExecutionTime(
        result.executionTime ?? null
      );

      setStepIndex(0);

      setTraceStatus(
        result.success
          ? "Recording completed."
          : result.truncated
            ? "Partial trace recorded."
            : "Error trace recorded."
      );

      setOutput(
        [
          result.stdout,
          result.stderr,
          result.error,
        ]
          .filter(Boolean)
          .join("\n")
        ||
        "Program completed with no output."
      );

      setExecutionStatus(
        result.success
          ? "success"
          : result.truncated
            ? "stopped"
            : "error"
      );

      if (
        result.error &&
        !result.truncated
      ) {
        setDiagnostic(result.error);

        if (
          Number.isInteger(result.errorLine)
        ) {
          setDebugLocation({
            line: result.errorLine,

            confirmed:
              language === "python" ||
              result.errorLineConfirmed === true,
          });
        }
      }

    } catch (error) {
      const stoppedRemoteJava =
        language === "java" &&
        error.message === "Visualization stopped.";

      const message = stoppedRemoteJava
        ? "Stopped waiting for Java visualization. Remote execution may continue."
        : error.message;

      setTraceError(message);

      setOutput(message);

      setExecutionStatus(
        error.message === "Visualization stopped."
          ? "stopped"
          : "error"
      );

    } finally {
      busyRef.current = false;

      setTraceLoading(false);
    }
  }

  const handleStepChange = useCallback(
    (nextIndex) => {
      const count =
        trace?.steps?.length || 0;

      if (!count) return;

      setStepIndex(
        Math.max(
          0,
          Math.min(
            count - 1,
            nextIndex
          )
        )
      );
    },

    [trace]
  );

  function debugTraceError() {
    if (
      !trace?.error ||
      trace.truncated ||
      isBusy()
    ) {
      return;
    }

    setDiagnostic(trace.error);

    if (
      Number.isInteger(trace.errorLine)
    ) {
      setDebugLocation({
        line: trace.errorLine,

        confirmed:
          language === "python" ||
          trace.errorLineConfirmed === true,
      });
    }

    openResults("debug");
  }

  // ======================================
  // AI EXPLANATION
  // ======================================

  async function explainCode() {
    if (
      isBusy() ||
      !supportedFile ||
      !workspaceManager.ready ||
      fileLanguage !== language
    ) {
      return;
    }

    setFocusMode(false);

    setRightTab("ai");

    setAiError("");

    if (!code.trim()) {
      setAiError(
        "Please enter some source code."
      );

      return;
    }

    if (code.length > 5000) {
      setAiError(
        "AI explanations support up to 5000 characters."
      );

      return;
    }

    busyRef.current = true;

    setExplainLoading(true);

    setExplanation(null);

    setAiTab("summary");

    try {
      const result =
        await requestExplanation(
          language,
          code
        );

      setExplanation(result);

    } catch (error) {
      setAiError(error.message);

    } finally {
      busyRef.current = false;

      setExplainLoading(false);
    }
  }

  // ======================================
  // APPLY DEBUG FIX
  // ======================================

  function applyDebugFix(correctedCode) {
    if (
      isBusy() ||
      typeof correctedCode !== "string" ||
      !correctedCode.trim() ||
      correctedCode.length > 20000
    ) {
      return;
    }

    const editor = editorRef.current;

    const model = editor?.getModel();

    if (editor && model) {
      editor.pushUndoStop();

      const applied = editor.executeEdits(
        "smartcompiler-debug-fix",
        [
          {
            range:
              model.getFullModelRange(),

            text: correctedCode,

            forceMoveMarkers: true,
          },
        ]
      );

      editor.pushUndoStop();

      if (!applied) {
        setNotice(
          "Unable to apply correction."
        );

        return;
      }

      editor.focus();
    }

    updateCode(correctedCode);

    resetDiagnostic();
    resetTrace();
    resetExecutionResult();

    setRightTab("terminal");

    setNotice(
      "Suggested correction applied. Run the program to verify it."
    );
  }

  // ======================================
  // SETTINGS
  // ======================================

  function updateSetting(key, value) {
    setSettings((previous) => ({
      ...previous,

      [key]: value,
    }));
  }

  function resetSettings() {
    setSettings({
      ...DEFAULT_SETTINGS,
    });

    setSplit(60);

    setNotice(
      "Editor settings restored"
    );
  }

  // ======================================
  // FULLSCREEN
  // ======================================

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();

      } else if (
        appRef.current?.requestFullscreen
      ) {
        await appRef.current.requestFullscreen();

      } else {
        setNotice(
          "Fullscreen is unavailable."
        );
      }

    } catch {
      setNotice(
        "Unable to change fullscreen mode."
      );
    }
  }

  useEffect(() => {
    function onFullscreenChange() {
      setIsFullscreen(
        Boolean(document.fullscreenElement)
      );
    }

    document.addEventListener(
      "fullscreenchange",
      onFullscreenChange
    );

    return () => {
      document.removeEventListener(
        "fullscreenchange",
        onFullscreenChange
      );
    };
  }, []);

  // ======================================
  // PANEL RESIZING
  // ======================================

  function beginResize(event) {
    if (event.button !== 0) return;

    event.preventDefault();

    event.currentTarget.setPointerCapture(
      event.pointerId
    );

    setDragging(true);
  }

  function resizeWorkspace(event) {
    if (
      !event.currentTarget.hasPointerCapture(
        event.pointerId
      )
    ) {
      return;
    }

    const workspace = workspaceRef.current;

    if (!workspace) return;

    const bounds =
      workspace.getBoundingClientRect();

    if (!bounds.width) return;

    const percentage =
      (event.clientX - bounds.left) /
      bounds.width * 100;

    setSplit(
      Math.max(
        35,
        Math.min(75, percentage)
      )
    );
  }

  function endResize(event) {
    if (
      event.currentTarget.hasPointerCapture(
        event.pointerId
      )
    ) {
      event.currentTarget.releasePointerCapture(
        event.pointerId
      );
    }

    setDragging(false);
  }

  function resizeWithKeyboard(event) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight"
    ) {
      return;
    }

    event.preventDefault();

    const increment =
      event.key === "ArrowLeft"
        ? -5
        : 5;

    setSplit((previous) =>
      Math.max(
        35,
        Math.min(
          75,
          previous + increment
        )
      )
    );
  }

  // ======================================
  // NAVIGATION
  // ======================================

  function openResults(tab) {
    if (
      debugBusyRef.current &&
      tab !== "debug"
    ) {
      setNotice(
        "Finish or cancel the debug analysis first."
      );

      return;
    }

    setFocusMode(false);

    setRightTab(tab);
  }

  function toggleFocusMode() {
    if (isBusy()) {
      setNotice(
        "Finish or cancel the current operation first."
      );

      return;
    }

    setFocusMode(
      (value) => !value
    );
  }

  // ======================================
  // KEYBOARD SHORTCUTS
  // ======================================

  useEffect(() => {
    function onShortcut(event) {
      const modifier =
        event.ctrlKey ||
        event.metaKey;

      const key =
        event.key.toLowerCase();

      if (
        modifier &&
        event.key === "Enter"
      ) {
        event.preventDefault();
        event.stopPropagation();

        if (!event.repeat) {
          if (event.shiftKey) {
            runVisualization();
          } else {
            runCode();
          }
        }

        return;
      }

      if (modifier && key === "s") {
        event.preventDefault();
        event.stopPropagation();

        saveWorkspace();

        return;
      }

      if (modifier && key === ",") {
        event.preventDefault();
        event.stopPropagation();

        setShortcutsOpen(false);

        setSettingsOpen(
          (value) => !value
        );

        return;
      }

      if (
        modifier &&
        event.shiftKey &&
        key === "d"
      ) {
        event.preventDefault();
        event.stopPropagation();

        openResults("debug");

        return;
      }

      if (event.key === "Escape") {
        setSettingsOpen(false);
        setShortcutsOpen(false);
        setFocusMode(false);
      }
    }

    window.addEventListener(
      "keydown",
      onShortcut,
      true
    );

    return () => {
      window.removeEventListener(
        "keydown",
        onShortcut,
        true
      );
    };
  });

  // ======================================
  // NOTIFICATIONS
  // ======================================

  useEffect(() => {
    if (!notice) return;

    const timer = setTimeout(() => {
      setNotice("");
    }, 3000);

    return () => clearTimeout(timer);
  }, [notice]);

  // ======================================
  // COPY / RESET / DOWNLOAD
  // ======================================

  async function copyText(text, message) {
    try {
      await navigator.clipboard.writeText(
        text
      );

      setNotice(message);

    } catch {
      setNotice(
        "Clipboard unavailable. Copy manually."
      );
    }
  }

  function resetCode() {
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
  }

  function downloadCode() {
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
  }

  function clearOutput() {
    if (isBusy()) return;

    resetExecutionResult();

    resetDiagnostic();
  }

  // ======================================
  // RESULT NAVIGATION CONFIGURATION
  // ======================================

  const resultTabs = [
    {
      id: "terminal",
      label: "Terminal",
      icon: Terminal,
      running: loading,
    },
    {
      id: "visualizer",
      label: "Visualizer",
      icon: Workflow,
      running: traceLoading,
    },
    {
      id: "ai",
      label: "AI Assistant",
      icon: Sparkles,
      running: explainLoading,
    },
    {
      id: "mentor",
      label: "Coding Mentor",
      icon: Sparkles,
      running: false,
    },
    {
      id: "debug",
      label: "Debug",
      icon: Bug,
      running: debugLoading,
    },
  ];

  function panelStyle(tab) {
    return rightTab === tab
      ? {
          display: "flex",
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          overflow: "hidden",
        }
      : {
          display: "none",
        };
  }

  // ======================================
  // MAIN USER INTERFACE
  // ======================================

  return (
    <div
      ref={appRef}
      className={
        `sc-app ${theme}
        ${focusMode ? "focus-mode" : ""}
        ${dragging ? "is-resizing" : ""}`
      }
    >

      {/* TOP HEADER */}

      <header className="sc-header">
        <div className="header-left">
          <IconButton
            icon={
              sidebarOpen
                ? PanelLeftClose
                : PanelLeftOpen
            }
            label="Toggle sidebar"
            onClick={() =>
              setSidebarOpen(
                (value) => !value
              )
            }
          />

          <div className="brand-divider" />

          <div className="sc-brand">
            <div className="brand-logo">
              <Terminal size={21} />
            </div>

            <div className="brand-copy">
              <h1>SmartCompiler</h1>

              <span>
                AI-powered coding and learning IDE
              </span>
            </div>
          </div>
        </div>

        <div className="header-center">
          <span className="workspace-path">
            Workspace
          </span>

          <ChevronRight size={13} />

          <span>{activeFilename}</span>
        </div>

        <div className="header-actions">
          <IconButton
            icon={Keyboard}
            label="Keyboard shortcuts"
            active={shortcutsOpen}
            onClick={() => {
              setSettingsOpen(false);

              setShortcutsOpen(
                (value) => !value
              );
            }}
          />

          <IconButton
            icon={Settings}
            label="Editor settings"
            active={settingsOpen}
            onClick={() => {
              setShortcutsOpen(false);

              setSettingsOpen(
                (value) => !value
              );
            }}
          />

          <IconButton
            icon={darkMode ? Sun : Moon}
            label={
              darkMode
                ? "Switch to light theme"
                : "Switch to dark theme"
            }
            onClick={() =>
              setTheme(
                darkMode ? "light" : "dark"
              )
            }
          />

          <IconButton
            icon={
              isFullscreen
                ? Minimize
                : Maximize
            }
            label="Toggle fullscreen"
            onClick={toggleFullscreen}
          />
        </div>
      </header>

      {/* APPLICATION SHELL */}

      <div className="sc-shell">

        {/* ACTIVITY BAR */}

        <nav
          className="activity-bar"
          aria-label="Workspace navigation"
        >
          <div className="activity-top">
            <IconButton
              icon={Code2}
              label="Language explorer"
              active={
                sidebarOpen && !focusMode
              }
              onClick={() => {
                setFocusMode(false);

                setSidebarOpen(
                  (value) => !value
                );
              }}
            />

            {resultTabs.map(
              ({
                id,
                icon,
                label,
              }) => (
                <IconButton
                  key={id}
                  icon={icon}
                  label={`Open ${label}`}
                  active={
                    rightTab === id &&
                    !focusMode
                  }
                  onClick={() =>
                    openResults(id)
                  }
                />
              )
            )}

            <IconButton
              icon={Focus}
              label="Toggle focus mode"
              active={focusMode}
              onClick={toggleFocusMode}
            />
          </div>

          <div className="activity-bottom">
            <IconButton
              icon={Settings}
              label="Editor settings"
              onClick={() => {
                setShortcutsOpen(false);

                setSettingsOpen(
                  (value) => !value
                );
              }}
            />
          </div>
        </nav>

        {/* LANGUAGE EXPLORER */}

        {sidebarOpen && !focusMode && (
          <aside className="explorer">
            <div className="explorer-heading">
              <span>EXPLORER</span>

              <IconButton
                icon={PanelLeftClose}
                label="Collapse explorer"
                onClick={() =>
                  setSidebarOpen(false)
                }
              />
            </div>

            <div className="explorer-section">
              <div className="explorer-label">
                <ChevronDown size={13} />

                LANGUAGES
              </div>

              {Object.entries(LANGUAGES).map(
                ([key, item]) => (
                  <button
                    type="button"
                    key={key}
                    className={
                      `language-item ${
                        language === key
                          ? "selected"
                          : ""
                      }`
                    }
                    disabled={busy}
                    aria-pressed={
                      language === key
                    }
                    onClick={() =>
                      changeLanguage(key)
                    }
                  >
                    <LanguageIcon
                      language={key}
                    />

                    <span>{item.name}</span>

                    {language === key && (
                      <ChevronRight size={13} />
                    )}
                  </button>
                )
              )}
            </div>

            <div className="explorer-section">
              <div className="explorer-label">
                <ChevronDown size={13} />

                CURRENT FILE
              </div>

              <div className="current-file">
                <FileCode size={15} />

                <span>{activeFilename}</span>
              </div>
            </div>

            <WorkspaceExplorer
              manager={workspaceManager}
              busy={busy}
            />

            <div className="explorer-footer">
              <div className="runtime-card">
                <div className="runtime-title">
                  <span
                    className={
                      `status-dot ${
                        executable
                          ? "green"
                          : "amber"
                      }`
                    }
                  />

                  Execution engine
                </div>

                <strong>
                  {config.runtime}
                </strong>

                <p>
                  {isJava
                    ? "Cloud execution"
                    : "Local browser runtime"}
                </p>

                {visualizable && (
                  <small>
                    {language === "node"
                      ? "AST execution visualization available."
                      : language === "c"
                        ? "C runtime visualization available."
                        : language === "cpp"
                          ? "C++ runtime visualization available."
                          : language === "java"
                            ? "Remote Java visualization available."
                            : "Python runtime visualization available."}
                  </small>
                )}

                {isJava && (
                  <small>
                    Java uses shared JDoodle
                    API credits.
                  </small>
                )}
              </div>

              <span className="app-version">
                SmartCompiler 4.1
              </span>
            </div>
          </aside>
        )}

        {/* WORKBENCH */}

        <main className="workbench">

          {/* COMMAND BAR */}

          <div className="command-bar">
            <div className="command-left">
              <LanguageIcon
                language={language}
              />

              <select
                className="language-select"
                aria-label="Programming language"
                value={language}
                disabled={busy}
                onChange={(event) =>
                  changeLanguage(
                    event.target.value
                  )
                }
              >
                {Object.entries(LANGUAGES).map(
                  ([key, item]) => (
                    <option
                      value={key}
                      key={key}
                    >
                      {item.name}
                    </option>
                  )
                )}
              </select>

              <span className="toolbar-divider" />

              <span className="runtime-name">
                {config.runtime}
              </span>
            </div>

            <div className="command-actions">
              <IconButton
                icon={Save}
                label="Save workspace (Ctrl+S)"
                onClick={saveWorkspace}
              />

              <IconButton
                icon={RotateCcw}
                label="Reset code"
                disabled={busy}
                onClick={resetCode}
              />

              <IconButton
                icon={Copy}
                label="Copy source code"
                onClick={() =>
                  copyText(
                    code,
                    "Source code copied"
                  )
                }
              />

              <IconButton
                icon={Download}
                label="Download source file"
                onClick={downloadCode}
              />

              <span className="toolbar-divider" />

              {/* VISUALIZE */}

              <button
                type="button"
                className={
                  `primary-button ${
                    traceLoading
                      ? "stop-button"
                      : "ai-button"
                  }`
                }
                disabled={
                  (busy && !traceLoading) ||
                  !visualizable
                }
                onClick={
                  traceLoading
                    ? stopVisualization
                    : runVisualization
                }
                title={
                  visualizable
                    ? `Visualize ${config.name} (Ctrl+Shift+Enter)`
                    : "Visualization supports all five languages"
                }
              >
                {traceLoading ? (
                  <Square size={14} />
                ) : (
                  <Workflow size={15} />
                )}

                <span>
                  {traceLoading
                    ? "Stop trace"
                    : "Visualize code"}
                </span>
              </button>

              {/* DEBUG */}

              <button
                type="button"
                className="primary-button ai-button"
                disabled={
                  loading ||
                  explainLoading ||
                  traceLoading
                }
                onClick={() =>
                  openResults("debug")
                }
              >
                {debugLoading ? (
                  <Loader2
                    size={15}
                    className="spin"
                  />
                ) : (
                  <Bug size={15} />
                )}

                <span>Debug</span>
              </button>

              {/* EXPLAIN */}

              <button
                type="button"
                className="primary-button ai-button"
                disabled={busy}
                onClick={explainCode}
              >
                {explainLoading ? (
                  <Loader2
                    size={15}
                    className="spin"
                  />
                ) : (
                  <Sparkles size={15} />
                )}

                <span>Explain</span>
              </button>

              {/* RUN / STOP */}

              {loading ? (
                <button
                  type="button"
                  className="primary-button stop-button"
                  onClick={stopExecution}
                  title={
                    isJava
                      ? "Cancel waiting for remote result"
                      : "Terminate local execution"
                  }
                >
                  <Square size={13} />

                  {isJava
                    ? "Cancel"
                    : "Stop"}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-button run-button"
                  disabled={
                    busy || !executable
                  }
                  onClick={runCode}
                  title="Run code (Ctrl+Enter)"
                >
                  <Play
                    size={15}
                    fill="currentColor"
                  />

                  <span>Run code</span>
                </button>
              )}
            </div>
          </div>

          {/* RESIZABLE WORKSPACE */}

          <div
            ref={workspaceRef}
            className="workspace-grid"
            style={{
              "--editor-width": `${split}%`,
            }}
          >

            {/* EDITOR COLUMN */}

            <section
              className="editor-column"
              aria-label="Code editor"
            >
              <div className="editor-tabs">
                <WorkspaceTabs
                  manager={workspaceManager}
                  busy={busy}
                />

                <div className="editor-tab-actions">
                  <IconButton
                    icon={Focus}
                    label={
                      focusMode
                        ? "Exit focus mode"
                        : "Enter focus mode"
                    }
                    active={focusMode}
                    onClick={toggleFocusMode}
                  />
                </div>
              </div>

              <div className="editor-breadcrumb">
                <span>workspace</span>

                <ChevronRight size={12} />

                <span title={activePath}>
                  {activePath}
                </span>

                {rightTab === "visualizer" &&
                  trace?.steps?.[stepIndex] && (
                    <>
                      <ChevronRight size={12} />

                      <span
                        style={{
                          color: "var(--accent)",
                        }}
                      >
                        Step {stepIndex + 1}
                      </span>
                    </>
                  )}
              </div>

              <div className="monaco-container">
                <Suspense
                  fallback={<EditorLoading />}
                >
                  <Editor
                    height="100%"
                    width="100%"
                    key={activeFileId || "empty-workspace"}
                    path={activeFileId
                      ? "workspace/" +
                        activeFileId +
                        "/" +
                        activeFilename
                      : "workspace/empty.txt"}
                    language={config.monaco}
                    value={code}
                    theme={
                      darkMode
                        ? "vs-dark"
                        : "light"
                    }
                    onChange={updateCode}
                    onMount={handleEditorMount}
                    loading={<EditorLoading />}
                    options={editorOptions}
                  />
                </Suspense>
              </div>

              {/* STANDARD INPUT */}

              <div
                className={
                  `stdin-panel ${
                    inputOpen
                      ? "expanded"
                      : "collapsed"
                  }`
                }
              >
                <button
                  type="button"
                  className="stdin-header"
                  aria-expanded={inputOpen}
                  aria-controls="stdin-content"
                  onClick={() =>
                    setInputOpen(
                      (value) => !value
                    )
                  }
                >
                  <span>
                    {inputOpen ? (
                      <ChevronDown size={14} />
                    ) : (
                      <ChevronRight size={14} />
                    )}

                    <Terminal size={15} />

                    STANDARD INPUT
                  </span>

                  <small>Optional</small>
                </button>

                {inputOpen && (
                  <div
                    className="stdin-content"
                    id="stdin-content"
                  >
                    <textarea
                      value={stdin}
                      aria-label="Standard input"
                      disabled={
                        busy || !executable
                      }
                      maxLength={5000}
                      spellCheck={false}
                      placeholder="Enter input values, one per line or space-separated as required."
                      onChange={(event) =>
                        changeInput(
                          event.target.value
                        )
                      }
                    />

                    <div className="stdin-footer">
                      <span>
                        Input is supplied when
                        the program executes.
                      </span>

                      <span>
                        {stdin.length}/5000
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* PANEL RESIZER */}

            {!focusMode && (
              <div
                className="resize-handle"
                role="separator"
                tabIndex={0}
                aria-label="Resize editor and results panels"
                aria-orientation="vertical"
                aria-valuemin={35}
                aria-valuemax={75}
                aria-valuenow={
                  Math.round(split)
                }
                onPointerDown={beginResize}
                onPointerMove={resizeWorkspace}
                onPointerUp={endResize}
                onPointerCancel={endResize}
                onLostPointerCapture={() =>
                  setDragging(false)
                }
                onKeyDown={resizeWithKeyboard}
                onDoubleClick={() =>
                  setSplit(60)
                }
              >
                <GripVertical size={13} />
              </div>
            )}

            {/* RESULTS PANEL */}

            {!focusMode && (
              <section
                className="results-panel"
                aria-label="Execution results and learning tools"
              >

                {/* RESULTS TABS */}

                <div
                  className="results-tabs"
                  role="group"
                  aria-label="Result views"
                >
                  {resultTabs.map(
                    ({
                      id,
                      label,
                      icon: Icon,
                      running,
                    }) => (
                      <button
                        type="button"
                        key={id}
                        className={
                          `result-tab ${
                            rightTab === id
                              ? "selected"
                              : ""
                          }`
                        }
                        aria-pressed={
                          rightTab === id
                        }
                        onClick={() =>
                          openResults(id)
                        }
                      >
                        <Icon size={15} />

                        {label}

                        {running && (
                          <span className="running-dot" />
                        )}

                        {id === "debug" &&
                          diagnostic && (
                            <span
                              className="status-dot"
                              style={{
                                background:
                                  "var(--red)",
                              }}
                            />
                          )}
                      </button>
                    )
                  )}
                </div>

                {/* TERMINAL */}

                {rightTab === "terminal" && (
                  <div className="terminal-panel">
                    <div className="result-toolbar">
                      <span>Program output</span>

                      <div className="inline-actions">
                        <IconButton
                          icon={Copy}
                          label="Copy output"
                          disabled={!output}
                          onClick={() =>
                            copyText(
                              output,
                              "Output copied"
                            )
                          }
                        />

                        <IconButton
                          icon={Trash2}
                          label="Clear terminal"
                          disabled={busy}
                          onClick={clearOutput}
                        />
                      </div>
                    </div>

                    <div
                      className={
                        `execution-state ${executionStatus}`
                      }
                      role="status"
                    >
                      {executionStatus === "running" ? (
                        <Loader2
                          size={15}
                          className="spin"
                        />
                      ) : executionStatus === "success" ? (
                        <CheckCircle2 size={15} />
                      ) : executionStatus === "error" ? (
                        <AlertCircle size={15} />
                      ) : (
                        <span className="status-dot" />
                      )}

                      {
                        STATUS_TEXT[
                          executionStatus
                        ]
                      }
                    </div>

                    {executionStatus === "error" &&
                      diagnostic && (
                        <div
                          style={{
                            padding: "10px 14px 0",
                          }}
                        >
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={busy}
                            style={{
                              width: "100%",
                              color: "var(--amber)",
                            }}
                            onClick={() =>
                              openResults("debug")
                            }
                          >
                            <Bug size={15} />

                            Debug this error
                          </button>
                        </div>
                      )}

                    <div className="terminal-content">
                      {output ? (
                        <pre
                          className="terminal-output"
                          aria-live="polite"
                        >
                          {output}
                        </pre>
                      ) : (
                        <EmptyState
                          icon={Terminal}
                          title="Ready to execute"
                          description="Run your program to view its output and execution diagnostics here."
                        />
                      )}
                    </div>

                    <div className="execution-metrics">
                      <div className="metric-item">
                        <Clock size={15} />

                        <div>
                          <span>
                            {isJava
                              ? "CPU time"
                              : "Execution time"}
                          </span>

                          <strong>
                            {executionTime !== null
                              ? `${executionTime} ms`
                              : "—"}
                          </strong>
                        </div>
                      </div>

                      <div className="metric-item">
                        <Cpu size={15} />

                        <div>
                          <span>
                            Compilation time
                          </span>

                          <strong>
                            {compileTime !== null
                              ? `${compileTime} ms`
                              : "—"}
                          </strong>
                        </div>
                      </div>
                    </div>

                    <div className="runtime-note">
                      <Info size={14} />

                      <span>
                        {isJava
                          ? "Java source and input are sent to JDoodle. Cancelling may not stop remote execution."
                          : "Code runs in your browser. Only execute programs you trust."}
                      </span>
                    </div>
                  </div>
                )}

                {/* EXECUTION VISUALIZER */}

                <div
                  hidden={
                    rightTab !== "visualizer"
                  }
                  style={
                    panelStyle("visualizer")
                  }
                >
                  <ExecutionVisualizer
                    language={language}
                    trace={trace}
                    loading={traceLoading}
                    status={traceStatus}
                    error={traceError}
                    busy={busy}
                    stepIndex={stepIndex}
                    onStepChange={
                      handleStepChange
                    }
                    onVisualize={
                      runVisualization
                    }
                    onStop={
                      stopVisualization
                    }
                    onDebug={
                      debugTraceError
                    }
                    active={
                      rightTab === "visualizer"
                    }
                  />
                </div>

                {/* AI ASSISTANT */}

                {rightTab === "ai" && (
                  <div className="ai-panel">
                    <div className="ai-panel-heading">
                      <div className="ai-heading-icon">
                        <Sparkles size={22} />
                      </div>

                      <div>
                        <h2>
                          AI Code Assistant
                        </h2>

                        <p>Powered by Groq</p>
                      </div>
                    </div>

                    <div className="ai-action-area">
                      <button
                        type="button"
                        className="primary-button explain-button"
                        disabled={busy}
                        onClick={explainCode}
                      >
                        {explainLoading ? (
                          <Loader2
                            size={16}
                            className="spin"
                          />
                        ) : (
                          <Sparkles size={16} />
                        )}

                        {explainLoading
                          ? "Analyzing code..."
                          : "Explain current code"}
                      </button>
                    </div>

                    <div
                      className="ai-tabs"
                      role="group"
                      aria-label="Explanation views"
                    >
                      {AI_TABS.map(
                        ({
                          id,
                          label,
                          icon: Icon,
                        }) => (
                          <button
                            type="button"
                            key={id}
                            className={
                              `ai-tab ${
                                aiTab === id
                                  ? "selected"
                                  : ""
                              }`
                            }
                            aria-pressed={
                              aiTab === id
                            }
                            onClick={() =>
                              setAiTab(id)
                            }
                          >
                            <Icon size={14} />

                            {label}
                          </button>
                        )
                      )}
                    </div>

                    <div className="ai-content">
                      {explainLoading ? (
                        <div
                          className="ai-loading"
                          role="status"
                        >
                          <Loader2
                            size={28}
                            className="spin"
                          />

                          <h3>
                            Analyzing your program
                          </h3>

                          <p>
                            Generating explanations
                            and complexity analysis.
                          </p>
                        </div>
                      ) : aiError ? (
                        <div
                          className="error-message"
                          role="alert"
                        >
                          <AlertCircle size={18} />

                          <span>{aiError}</span>
                        </div>
                      ) : explanation ? (
                        <AIResults
                          explanation={explanation}
                          tab={aiTab}
                        />
                      ) : (
                        <EmptyState
                          icon={Sparkles}
                          title="Understand your code"
                          description="Generate a program summary, line-by-line explanation, complexity analysis and illustrative dry run."
                        />
                      )}
                    </div>

                    <div className="runtime-note">
                      <Info size={14} />

                      <span>
                        Source code is sent to Groq.
                        AI explanations may be inaccurate.
                      </span>
                    </div>
                  </div>
                )}

                {/* CODING MENTOR */}

                <div
                  hidden={rightTab !== "mentor"}
                  style={panelStyle("mentor")}
                >
                 <CodingMentor
                  apiUrl={API_URL}
                  language={language}
                  getSelectedCode={() => {
                    const editor = editorRef.current;
                    const model = editor?.getModel();
                    const selection = editor?.getSelection();

                    if (!model || !selection || selection.isEmpty()) {
                      return "";
                    }

                    return model.getValueInRange(selection);
                  }}
                />
                </div>

                {/* DEBUG ASSISTANT */}

                <div
                  hidden={rightTab !== "debug"}
                  style={panelStyle("debug")}
                >
                  <DebugAssistant
                    key={
                      `${language}-${debugRevision}`
                    }
                    language={language}
                    code={code}
                    diagnostic={diagnostic}
                    busy={
                      loading ||
                      explainLoading ||
                      traceLoading
                    }
                    onApplyFix={
                      applyDebugFix
                    }
                    onHighlightLine={
                      handleDebugHighlight
                    }
                    onBusyChange={
                      handleDebugBusy
                    }
                  />
                </div>
              </section>
            )}
          </div>
        </main>
      </div>

      {/* STATUS BAR */}

      <footer className="sc-statusbar">
        <div className="status-left">
          <span className="status-runtime">
            <span
              className={
                `status-dot ${
                  executable
                    ? "green"
                    : "amber"
                }`
              }
            />

            {config.runtime}
          </span>

          <span className="status-separator" />

          <span className="save-indicator">
            {saveStatus === "Saving..." ? (
              <Loader2
                size={12}
                className="spin"
              />
            ) : saveStatus === "Saved locally" ? (
              <Check size={12} />
            ) : (
              <Save size={12} />
            )}

            {workspaceManager.status}
          </span>

          {traceLoading && (
            <span className="status-runtime">
              <Loader2
                size={12}
                className="spin"
              />

              Recording trace
            </span>
          )}

          {trace && !traceLoading && (
            <button
              type="button"
              className="status-button"
              onClick={() =>
                openResults("visualizer")
              }
            >
              <Workflow size={12} />

              {trace.steps.length} snapshots
            </button>
          )}

          {diagnostic && (
            <button
              type="button"
              className="status-button"
              style={{
                color: "var(--red)",
              }}
              onClick={() =>
                openResults("debug")
              }
            >
              <AlertCircle size={12} />

              Error detected
            </button>
          )}
        </div>

        <div className="status-right">
          <span>
            Ln {cursor.line}, Col {cursor.column}
          </span>

          <span>
            Spaces: {settings.tabSize}
          </span>

          <span>UTF-8</span>

          <span>{config.name}</span>

          <button
            type="button"
            className="status-button"
            onClick={() => {
              setSettingsOpen(false);

              setShortcutsOpen(
                (value) => !value
              );
            }}
          >
            <Keyboard size={13} />

            Ctrl + Enter
          </button>
        </div>
      </footer>

      {/* EDITOR SETTINGS */}

      {settingsOpen && (
        <section
          className="floating-panel settings-panel"
          aria-label="Editor settings"
        >
          <div className="floating-heading">
            <div>
              <Settings size={19} />

              <h2>Editor settings</h2>
            </div>

            <IconButton
              icon={X}
              label="Close settings"
              onClick={() =>
                setSettingsOpen(false)
              }
            />
          </div>

          <div className="settings-body">
            <label className="setting-row">
              <div>
                <strong>Font size</strong>

                <small>Editor text size</small>
              </div>

              <input
                type="number"
                min={12}
                max={24}
                value={settings.fontSize}
                onChange={(event) => {
                  const value = Number(
                    event.target.value
                  );

                  if (
                    Number.isFinite(value) &&
                    value >= 12 &&
                    value <= 24
                  ) {
                    updateSetting(
                      "fontSize",
                      value
                    );
                  }
                }}
              />
            </label>

            <label className="setting-row">
              <div>
                <strong>Tab size</strong>

                <small>Indentation width</small>
              </div>

              <select
                value={settings.tabSize}
                onChange={(event) =>
                  updateSetting(
                    "tabSize",
                    Number(event.target.value)
                  )
                }
              >
                <option value={2}>
                  2 spaces
                </option>

                <option value={4}>
                  4 spaces
                </option>
              </select>
            </label>

            {[
              {
                key: "wordWrap",
                title: "Word wrap",
                description:
                  "Wrap long source lines",
              },
              {
                key: "minimap",
                title: "Minimap",
                description:
                  "Show a source overview",
              },
              {
                key: "lineNumbers",
                title: "Line numbers",
                description:
                  "Display editor line numbers",
              },
              {
                key: "autoSave",
                title: "Auto-save",
                description:
                  "Save workspace in this browser",
              },
            ].map((item) => (
              <label
                className="setting-row"
                key={item.key}
              >
                <div>
                  <strong>
                    {item.title}
                  </strong>

                  <small>
                    {item.description}
                  </small>
                </div>

                <input
                  className="setting-checkbox"
                  type="checkbox"
                  checked={
                    settings[item.key]
                  }
                  onChange={(event) =>
                    updateSetting(
                      item.key,
                      event.target.checked
                    )
                  }
                />
              </label>
            ))}

            <div className="settings-privacy">
              <Info size={15} />

              <span>
                Workspace files stay in IndexedDB in
                this browser. Export a ZIP backup
                before clearing browser storage. Disable auto-save
                and use Ctrl+S to persist that
                preference.
              </span>
            </div>

            <button
              type="button"
              className="secondary-button"
              onClick={resetSettings}
            >
              <RotateCcw size={15} />

              Restore default settings
            </button>
          </div>
        </section>
      )}

      {/* KEYBOARD SHORTCUTS */}

      {shortcutsOpen && (
        <section
          className="floating-panel shortcuts-panel"
          aria-label="Keyboard shortcuts"
        >
          <div className="floating-heading">
            <div>
              <Keyboard size={19} />

              <h2>Keyboard shortcuts</h2>
            </div>

            <IconButton
              icon={X}
              label="Close shortcuts"
              onClick={() =>
                setShortcutsOpen(false)
              }
            />
          </div>

          <div className="settings-body">
            {[
              [
                "Run current program",
                "Ctrl",
                "Enter",
              ],
              [
                "Visualize current program",
                "Ctrl",
                "Shift",
                "Enter",
              ],
              [
                "Save workspace",
                "Ctrl",
                "S",
              ],
              [
                "Editor settings",
                "Ctrl",
                ",",
              ],
              [
                "Open Debug Assistant",
                "Ctrl",
                "Shift",
                "D",
              ],
              [
                "Undo source edit",
                "Ctrl",
                "Z",
              ],
              [
                "Close panels / focus mode",
                "Esc",
              ],
            ].map(
              ([label, ...keys]) => (
                <div
                  className="shortcut-row"
                  key={label}
                >
                  <span>{label}</span>

                  <div>
                    {keys.map((key) => (
                      <kbd key={key}>
                        {key}
                      </kbd>
                    ))}
                  </div>
                </div>
              )
            )}

            <p className="muted-text">
              On macOS, use Command instead
              of Ctrl.
            </p>
          </div>
        </section>
      )}

      {/* NOTIFICATION */}

      {notice && (
        <div
          className="toast"
          role="status"
        >
          <Info size={17} />

          <span>{notice}</span>

          <IconButton
            icon={X}
            label="Dismiss notification"
            onClick={() =>
              setNotice("")
            }
          />
        </div>
      )}

    </div>
  );
}

export default App;
