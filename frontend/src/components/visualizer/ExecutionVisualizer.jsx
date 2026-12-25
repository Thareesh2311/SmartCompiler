
import {
  useState,
  useEffect,
  useMemo,
} from "react";

import {
  Workflow,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  Loader2,
  Square,
  Boxes,
  Layers,
  Terminal,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Bug,
  Info,
  Clock,
} from "lucide-react";

import {
  canVisualize,
} from "../../services/visualizer";

import "./Visualizer.css";

// ========================================
// VALUE FORMATTER
// ========================================

function formatValue(data, depth = 0) {
  if (!data) return "—";

  if (depth > 3) return "…";

  switch (data.type) {
    case "NoneType":
      return "None";

    case "null":
      return "null";

    case "undefined":
      return "undefined";

    case "bool":
      return data.value
        ? "True"
        : "False";

    case "boolean":
      return data.value
        ? "true"
        : "false";

    case "str":
    case "string":
      return (
        JSON.stringify(data.value) +
        (data.truncated ? "…" : "")
      );
  }

  if (
    ["dict", "object"].includes(
      data.type
    ) &&
    Array.isArray(data.items)
  ) {
    const items = data.items.map(
      (item) =>
        `${formatValue(item.key, depth + 1)}: ${formatValue(item.value, depth + 1)}`
    );

    if (data.truncated) {
      items.push("…");
    }

    return `{${items.join(", ")}}`;
  }

  if (Array.isArray(data.items)) {
    const items = data.items.map(
      (item) =>
        formatValue(
          item,
          depth + 1
        )
    );

    if (data.truncated) {
      items.push("…");
    }

    if (data.type === "tuple") {
      return `(${items.join(", ")}${items.length === 1 ? "," : ""})`;
    }

    if (data.type === "set") {
      return items.length
        ? `{${items.join(", ")}}`
        : "set()";
    }

    if (data.type === "frozenset") {
      return `frozenset([${items.join(", ")}])`;
    }

    return `[${items.join(", ")}]`;
  }

  return (
    String(data.value ?? "—") +
    (data.truncated ? "…" : "")
  );
}

// ========================================
// ARRAY VISUALIZER
// ========================================

function ArrayVisualization({
  variable,
  previousData,
}) {
  const data = variable.data;

  const items = data.items || [];

  const [showBars, setShowBars] =
    useState(true);

  const numeric =
    items.length > 0 &&
    items.every(
      (item) =>
        typeof item.value === "number" &&
        Number.isFinite(item.value)
    );

  const numbers = numeric
    ? items.map((item) => item.value)
    : [];

  const maxValue = numeric
    ? Math.max(
        1,
        ...numbers.map(Math.abs)
      )
    : 1;

  const hasNegative =
    numeric &&
    numbers.some((number) => number < 0);

  function hasChanged(index) {
    if (!previousData) return false;

    return (
      JSON.stringify(
        previousData.items?.[index]
      ) !==
      JSON.stringify(items[index])
    );
  }

  return (
    <div className="viz-array">
      <div className="viz-array-heading">
        <div>
          <strong>{variable.name}</strong>

          <small>
            {data.container || data.type} · {data.length} items
          </small>
        </div>

        {numeric && (
          <button
            type="button"
            className="viz-button"
            onClick={() =>
              setShowBars((value) => !value)
            }
          >
            {showBars
              ? "Hide bars"
              : "Show bars"}
          </button>
        )}
      </div>

      <div className="viz-array-cells">
        {items.map((item, index) => (
          <div
            className="viz-array-cell-wrap"
            key={index}
          >
            <div
              className={
                `viz-array-cell ${
                  hasChanged(index)
                    ? "changed"
                    : ""
                }`
              }
              title={formatValue(item)}
            >
              {formatValue(item)}
            </div>

            <small>
              {index === 0 && (data.container?.startsWith("std::stack") ||
                data.container?.startsWith("Java Stack"))
                ? "TOP"
                : index === 0 && (data.container?.startsWith("std::queue") ||
                  data.container?.includes("front first"))
                  ? "FRONT"
                  : `[${index}]`}
            </small>
          </div>
        ))}

        {!items.length && (
          <span className="viz-muted">
            Empty collection
          </span>
        )}
      </div>

      {numeric && showBars && (
        <div className="viz-chart-scroll">
          <div
            className="viz-bar-chart"
            style={{
              minWidth: Math.max(
                220,
                items.length * 42
              ),
            }}
          >
            {numbers.map(
              (number, index) => {
                const height =
                  Math.abs(number) /
                  maxValue * 100;

                return (
                  <div
                    className="viz-bar-column"
                    key={index}
                  >
                    <div className="viz-bar-positive">
                      {number >= 0 && (
                        <div
                          className={
                            `viz-bar ${
                              hasChanged(index)
                                ? "changed"
                                : ""
                            }`
                          }
                          style={{
                            height: `${height}%`,
                          }}
                          title={
                            `[${index}] = ${number}`
                          }
                        />
                      )}
                    </div>

                    <div className="viz-bar-baseline" />

                    {hasNegative && (
                      <div className="viz-bar-negative">
                        {number < 0 && (
                          <div
                            className={
                              `viz-bar negative ${
                                hasChanged(index)
                                  ? "changed"
                                  : ""
                              }`
                            }
                            style={{
                              height: `${height}%`,
                            }}
                            title={
                              `[${index}] = ${number}`
                            }
                          />
                        )}
                      </div>
                    )}

                    <strong>{number}</strong>

                    <small>
              {index === 0 && (data.container?.startsWith("std::stack") ||
                data.container?.startsWith("Java Stack"))
                ? "TOP"
                : index === 0 && (data.container?.startsWith("std::queue") ||
                  data.container?.includes("front first"))
                  ? "FRONT"
                  : `[${index}]`}
            </small>
                  </div>
                );
              }
            )}
          </div>
        </div>
      )}

      {data.truncated && (
        <p className="viz-muted">
          Showing a limited collection snapshot.
        </p>
      )}
    </div>
  );
}

// ========================================
// VARIABLES AND SCOPES
// ========================================

function VariableInspector({
  variables = [],
  previousVariables = [],
}) {
  const previousMap = useMemo(
    () =>
      new Map(
        previousVariables.map(
          (item) => [
            item.name,
            item.data,
          ]
        )
      ),
    [previousVariables]
  );

  function changed(variable) {
    return (
      JSON.stringify(
        previousMap.get(variable.name)
      ) !==
      JSON.stringify(variable.data)
    );
  }

  const arrays = variables.filter(
    (variable) =>
      [
        "list",
        "tuple",
        "array",
      ].includes(variable.data.type) &&
      Array.isArray(variable.data.items)
  );

  return (
    <>
      <div className="viz-variable-table-wrap">
        <table className="viz-variable-table">
          <thead>
            <tr>
              <th>Variable</th>
              <th>Type</th>
              <th>Value</th>
            </tr>
          </thead>

          <tbody>
            {variables.map((variable) => (
              <tr
                key={variable.name}
                className={
                  changed(variable)
                    ? "viz-variable-changed"
                    : ""
                }
              >
                <td>
                  <strong>
                    {variable.name}
                  </strong>
                </td>

                <td>
                  <span className="viz-type">
                    {variable.data.declaredType || variable.data.type}
                  </span>
                </td>

                <td>
                  <code>
                    {previousMap.has(variable.name) && changed(variable) && (
                      <>{formatValue(previousMap.get(variable.name))} → </>
                    )}
                    {formatValue(variable.data)}
                  </code>

                  {variable.data.type === "pointer" && (
                    <div className="viz-muted">
                      {variable.data.cType}
                      {" · recorded address"}
                    </div>
                  )}
                </td>
              </tr>
            ))}

            {!variables.length && (
              <tr>
                <td colSpan={3}>
                  <span className="viz-muted">
                    No recorded variables in this
                    scope yet.
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {arrays.map((variable) => (
        <ArrayVisualization
          key={variable.name}
          variable={variable}
          previousData={
            previousMap.get(variable.name)
          }
        />
      ))}
    </>
  );
}

// ========================================
// EVENT FORMATTING
// ========================================

function eventLabel(event) {
  const labels = {
    call: "Entering function",
    line: "This line runs next",
    after: "After executing statement or block",
    caught: "Entered exception handler",
    return: "Return value recorded",
    leave: "Leaving function",
    exception: "Exception observed",
    completed: "Execution completed",
    error: "Execution failed",
    limit: "Trace limit reached",
  };

  return labels[event] ||
    "Execution event";
}

function sameFrame(a, b) {
  if (!a || !b) return false;

  if (
    a.id !== undefined &&
    b.id !== undefined
  ) {
    return a.id === b.id;
  }

  return a.function === b.function;
}

// ========================================
// MAIN COMPONENT
// ========================================

export default function ExecutionVisualizer({
  language,
  trace,
  loading,
  status,
  error,
  busy,
  stepIndex,
  onStepChange,
  onVisualize,
  onStop,
  onDebug,
  active,
}) {
  const [playing, setPlaying] =
    useState(false);

  const [speed, setSpeed] =
    useState(1);

  const [selectedFrame, setSelectedFrame] =
    useState(0);

  const [showGlobals, setShowGlobals] =
    useState(false);

  const [showHistory, setShowHistory] =
    useState(false);

  const supported =
    canVisualize(language);

  const languageName =
    language === "node"
      ? "JavaScript"
      : language === "c"
        ? "C"
        : language === "cpp"
          ? "C++"
          : language === "java"
            ? "Java"
            : "Python";

  const steps = trace?.steps || [];

  const totalSteps = steps.length;

  const current = steps[stepIndex];

  const previous = steps[stepIndex - 1];

  const atEnd =
    stepIndex >= totalSteps - 1;

  useEffect(() => {
    setPlaying(false);
    setSelectedFrame(0);
  }, [trace]);

  useEffect(() => {
    if (
      !active ||
      loading ||
      busy
    ) {
      setPlaying(false);
    }
  }, [
    active,
    loading,
    busy,
  ]);

  useEffect(() => {
    setSelectedFrame(0);
  }, [stepIndex]);

  useEffect(() => {
    if (
      !playing ||
      !active ||
      loading ||
      busy ||
      atEnd ||
      !totalSteps
    ) {
      return;
    }

    const timer = setTimeout(() => {
      onStepChange(stepIndex + 1);
    }, 800 / speed);

    return () => clearTimeout(timer);

  }, [
    playing,
    active,
    loading,
    busy,
    atEnd,
    speed,
    totalSteps,
    stepIndex,
    onStepChange,
  ]);

  useEffect(() => {
    if (atEnd) {
      setPlaying(false);
    }
  }, [atEnd]);

  const lineVisits = useMemo(() => {
    const counts = {};

    for (
      let index = 0;
      index <= stepIndex &&
      index < steps.length;
      index++
    ) {
      const item = steps[index];

      if (item.event === "line") {
        counts[item.line] =
          (counts[item.line] || 0) + 1;
      }
    }

    return Object.entries(counts)
      .map(([line, visits]) => ({
        line: Number(line),
        visits,
      }))
      .sort(
        (a, b) => a.line - b.line
      );

  }, [steps, stepIndex]);

  function goToStep(index) {
    setPlaying(false);

    onStepChange(
      Math.max(
        0,
        Math.min(
          totalSteps - 1,
          index
        )
      )
    );
  }

  function togglePlayback() {
    if (
      !totalSteps ||
      busy
    ) {
      return;
    }

    if (playing) {
      setPlaying(false);
      return;
    }

    if (atEnd) {
      onStepChange(0);
    }

    setPlaying(true);
  }

  const currentFrame =
    current?.stack?.[selectedFrame];

  const previousFrame =
    previous?.stack?.find((frame) =>
      sameFrame(frame, currentFrame)
    );

  const variables =
    selectedFrame === 0
      ? current?.variables || []
      : currentFrame?.variables || [];

  const previousVariables =
    selectedFrame === 0
      ? (
          sameFrame(
            current?.stack?.[0],
            previous?.stack?.[0]
          )
            ? previous?.variables || []
            : []
        )
      : previousFrame?.variables || [];

  return (
    <div className="execution-visualizer">

      {/* HEADER */}

      <div className="viz-heading">
        <div className="viz-heading-icon">
          <Workflow size={22} />
        </div>

        <div>
          <h2>Execution Visualizer</h2>

          <p>
            {supported
              ? language === "node"
                ? "Real JavaScript AST execution snapshots"
                : language === "c"
                  ? "Real C runtime snapshots"
                  : language === "cpp"
                    ? "Real C++ runtime snapshots"
                    : language === "java"
                      ? "Real Java runtime snapshots · JDoodle"
                      : "Real Python runtime snapshots"
              : "Interactive runtime visualization"}
          </p>
        </div>
      </div>

      {!supported ? (
        <div className="viz-empty">
          <Workflow size={32} />

          <h3>
            Five-language execution visualization
          </h3>

          <p>
            Select a supported language to
            record real execution states.
          </p>

          <p>
            Normal compilers retain standard
            execution and AI debugging.
          </p>
        </div>
      ) : (
        <>
          {/* RECORD EXECUTION */}

          <div className="viz-action-area">
            <button
              type="button"
              className="viz-primary"
              onClick={
                loading
                  ? onStop
                  : onVisualize
              }
              disabled={busy && !loading}
            >
              {loading ? (
                <Square size={15} />
              ) : (
                <Workflow size={16} />
              )}

              {loading
                ? "Stop recording"
                : `Record ${languageName} execution`}
            </button>

            {language === "java" && (
              <p className="viz-muted">
                Java source code and standard input are sent
                to JDoodle. Each recording uses a remote
                execution request. Playback is local and free
                of additional execution requests.
              </p>
            )}
          </div>

          {loading && (
            <div
              className="viz-loading"
              role="status"
            >
              <Loader2
                size={28}
                className="spin"
              />

              <strong>
                Recording execution
              </strong>

              <p>{status}</p>
            </div>
          )}

          {error && (
            <div
              className="viz-error"
              role="alert"
            >
              <AlertCircle size={17} />

              <span>{error}</span>
            </div>
          )}

          {!loading &&
            !current &&
            !error && (
              <div className="viz-empty">
                <Workflow size={34} />

                <h3>
                  Watch your code execute
                </h3>

                <p>
                  Record your {languageName} program
                  to inspect actual variable values,
                  arrays, function calls and console
                  output.
                </p>

                {language === "node" && (
                  <p>
                    Supports synchronous JavaScript.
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
                )}

                {language === "cpp" && (
                  <p>
                    Supports initialized primitive variables,
                    arrays, strings, vectors, stacks, queues,
                    ordinary functions, loops, simple pointers,
                    references and basic public-data objects.
                    Use Run code for unsupported C++ constructs.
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
                )}
              </div>
            )}

          {!loading && current && (
            <>
              {/* PLAYBACK */}

              <div className="viz-playback">
                <div className="viz-timeline-label">
                  <strong>
                    Step {stepIndex + 1} of {totalSteps}
                  </strong>

                  <span>
                    {Math.round(
                      (stepIndex + 1) /
                      totalSteps * 100
                    )}%
                  </span>
                </div>

                <input
                  type="range"
                  className="viz-timeline"
                  aria-label="Execution timeline"
                  min={0}
                  max={
                    Math.max(
                      0,
                      totalSteps - 1
                    )
                  }
                  value={stepIndex}
                  disabled={busy}
                  onChange={(event) =>
                    goToStep(
                      Number(event.target.value)
                    )
                  }
                />

                <div className="viz-controls">
                  <button
                    type="button"
                    className="viz-control-button"
                    title="Restart"
                    aria-label="Restart playback"
                    disabled={busy}
                    onClick={() =>
                      goToStep(0)
                    }
                  >
                    <RotateCcw size={16} />
                  </button>

                  <button
                    type="button"
                    className="viz-control-button"
                    title="Previous step"
                    aria-label="Previous step"
                    disabled={
                      busy || stepIndex === 0
                    }
                    onClick={() =>
                      goToStep(stepIndex - 1)
                    }
                  >
                    <SkipBack size={17} /> Previous step
                  </button>

                  <button
                    type="button"
                    className="viz-control-button play"
                    title={
                      playing ? "Pause" : "Play"
                    }
                    aria-label={
                      playing
                        ? "Pause playback"
                        : "Play execution"
                    }
                    disabled={busy}
                    onClick={togglePlayback}
                  >
                    {playing ? (
                      <Pause
                        size={19}
                        fill="currentColor"
                      />
                    ) : (
                      <Play
                        size={19}
                        fill="currentColor"
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    className="viz-control-button"
                    title="Next step"
                    aria-label="Next step"
                    disabled={busy || atEnd}
                    onClick={() =>
                      goToStep(stepIndex + 1)
                    }
                  >
                    <SkipForward size={17} /> Next step
                  </button>

                  <select
                    aria-label="Playback speed"
                    value={speed}
                    onChange={(event) =>
                      setSpeed(
                        Number(event.target.value)
                      )
                    }
                  >
                    <option value={0.25}>
                      0.25×
                    </option>

                    <option value={0.5}>
                      0.5×
                    </option>

                    <option value={1}>
                      1×
                    </option>

                    <option value={2}>
                      2×
                    </option>

                    <option value={4}>
                      4×
                    </option>
                  </select>
                </div>
              </div>

              <div className="viz-content">

                {/* CURRENT EVENT */}

                <div
                  className={
                    `viz-event ${
                      current.event === "completed"
                        ? "success"
                        : current.event === "error"
                          ? "error"
                          : ""
                    }`
                  }
                >
                  <div>
                    <strong>
                      {eventLabel(current.event)}
                    </strong>

                    <span>
                      Line {current.line}
                      {" · "}
                      {current.function === "<module>"
                        ? "Main module"
                        : `${current.function}()`}
                    </span>
                  </div>

                  {current.event === "completed" ? (
                    <CheckCircle2 size={19} />
                  ) : current.event === "error" ? (
                    <AlertCircle size={19} />
                  ) : (
                    <Clock size={19} />
                  )}
                </div>

                {trace.truncated && (
                  <div className="viz-warning">
                    <Info size={16} />

                    <span>
                      Partial trace: {trace.error ||
                        "Recording limit reached."}
                    </span>
                  </div>
                )}

                {/* EXCEPTIONS */}

                {current.exception && (
                  <div className="viz-error">
                    <AlertCircle size={17} />

                    <div>
                      <strong>
                        {current.exception.type}
                      </strong>

                      <p>
                        {current.exception.message}
                      </p>

                      <small>
                        This exception may be handled
                        by the program.
                      </small>
                    </div>
                  </div>
                )}

                {current.event === "return" &&
                  current.returnValue && (
                    <div className="viz-return">
                      <strong>
                        Return value
                      </strong>

                      <code>
                        {formatValue(
                          current.returnValue
                        )}
                      </code>
                    </div>
                  )}

                {/* VARIABLES */}

                <section className="viz-section">
                  <h3>
                    <Boxes size={17} />

                    Variable inspector
                  </h3>

                  <p className="viz-muted">
                    Highlighted values differ from
                    the preceding comparable snapshot.
                  </p>

                  <VariableInspector
                    variables={variables}
                    previousVariables={
                      previousVariables
                    }
                  />
                </section>

                {/* GLOBAL VARIABLES */}

                {current.globals?.length > 0 && (
                  <section className="viz-section">
                    <button
                      type="button"
                      className="viz-section-toggle"
                      aria-expanded={showGlobals}
                      onClick={() =>
                        setShowGlobals(
                          (value) => !value
                        )
                      }
                    >
                      <span>
                        <Boxes size={16} />

                        Global variables
                      </span>

                      <ChevronDown
                        size={16}
                        className={
                          showGlobals
                            ? "viz-rotated"
                            : ""
                        }
                      />
                    </button>

                    {showGlobals && (
                      <VariableInspector
                        variables={
                          current.globals
                        }
                        previousVariables={
                          previous?.globals || []
                        }
                      />
                    )}
                  </section>
                )}

                {/* CALL STACK */}

                <section className="viz-section">
                  <h3>
                    <Layers size={17} />

                    Call stack
                  </h3>

                  {current.stack?.length ? (
                    <div className="viz-stack">
                      {current.stack.map(
                        (frame, index) => (
                          <button
                            type="button"
                            key={
                              frame.id ?? index
                            }
                            className={
                              `viz-stack-frame ${
                                selectedFrame === index
                                  ? "selected"
                                  : ""
                              }`
                            }
                            aria-pressed={
                              selectedFrame === index
                            }
                            onClick={() =>
                              setSelectedFrame(index)
                            }
                          >
                            <span className="viz-frame-number">
                              #{index}
                            </span>

                            <strong>
                              {frame.function === "<module>"
                                ? "Main module"
                                : `${frame.function}()`}
                            </strong>

                            <small>
                              Line {frame.line}
                            </small>
                          </button>
                        )
                      )}
                    </div>
                  ) : (
                    <p className="viz-muted">
                      No active recorded user-code
                      frames.
                    </p>
                  )}

                  {(language === "node" || language === "c" || language === "cpp" || language === "java") && (
                    <p className="viz-muted">
                      Suspended caller frames show
                      their last recorded values.
                    </p>
                  )}
                </section>

                {/* LOOPS */}

                <details className="viz-section">
                  <summary>Line execution counts</summary>

                  <p className="viz-muted">
                    Recorded line visits reveal
                    loops and recursion. Counts are
                    not necessarily exact loop
                    iteration counts.
                  </p>

                  <div className="viz-visits">
                    {lineVisits.map(
                      ({ line, visits }) => (
                        <div
                          className="viz-visit"
                          key={line}
                        >
                          <span>
                            Line {line}
                          </span>

                          <strong>
                            {visits}×
                          </strong>
                        </div>
                      )
                    )}

                    {!lineVisits.length && (
                      <span className="viz-muted">
                        No recorded line events yet.
                      </span>
                    )}
                  </div>
                </details>

                {/* OUTPUT */}

                <section className="viz-section">
                  <h3>
                    <Terminal size={17} />

                    Console output
                  </h3>

                  <pre className="viz-console">
                    {current.stdout ||
                      "No output yet."}
                  </pre>

                  {current.stderr && (
                    <pre className="viz-console stderr">
                      {current.stderr}
                    </pre>
                  )}

                  {trace.outputTruncated && (
                    <p className="viz-muted">
                      Output has been shortened
                      to its recording limit.
                    </p>
                  )}
                </section>

                {/* HISTORY */}

                <section className="viz-section">
                  <button
                    type="button"
                    className="viz-section-toggle"
                    aria-expanded={showHistory}
                    onClick={() =>
                      setShowHistory(
                        (value) => !value
                      )
                    }
                  >
                    <span>
                      <Clock size={17} />

                      Execution history
                    </span>

                    <ChevronDown
                      size={16}
                      className={
                        showHistory
                          ? "viz-rotated"
                          : ""
                      }
                    />
                  </button>

                  {showHistory && (
                    <div className="viz-history">
                      {steps.map(
                        (step, index) => (
                          <button
                            type="button"
                            key={index}
                            disabled={busy}
                            className={
                              `viz-history-item ${
                                stepIndex === index
                                  ? "selected"
                                  : ""
                              }`
                            }
                            onClick={() =>
                              goToStep(index)
                            }
                          >
                            <span>
                              #{index + 1}
                            </span>

                            <strong>
                              Line {step.line}
                            </strong>

                            <small>
                              {step.event}
                            </small>
                          </button>
                        )
                      )}
                    </div>
                  )}
                </section>

                {/* DEBUG INTEGRATION */}

                {trace.error &&
                  !trace.truncated && (
                    <section className="viz-section">
                      <h3>
                        <Bug size={17} />

                        Execution diagnostic
                      </h3>

                      <pre className="viz-console stderr">
                        {trace.error}
                      </pre>

                      {language !== "python" &&
                        trace.errorLine &&
                        !trace.errorLineConfirmed && (
                          <p className="viz-muted">
                            The location is the last
                            recorded source line,
                            not a verified exact
                            exception position.
                          </p>
                        )}

                      <button
                        type="button"
                        className="viz-debug-button"
                        disabled={busy}
                        onClick={onDebug}
                      >
                        <Bug size={16} />

                        Debug this error
                      </button>
                    </section>
                  )}
              </div>
            </>
          )}
        </>
      )}

      <div className="viz-footer">
        <Info size={14} />

        <span>
          Recorded runtime data, not AI predictions.
          Only run trusted code. Rewinding does not
          execute the program again.
        </span>
      </div>
    </div>
  );
}
