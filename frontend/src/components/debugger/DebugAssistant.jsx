
import {
  useState,
  useEffect,
  useRef,
  useMemo,
} from "react";

import {
  Bug,
  Sparkles,
  AlertCircle,
  Lightbulb,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Code2,
  Wrench,
  Info,
  Copy,
  ArrowRight,
} from "lucide-react";

import {
  analyzeDiagnostic,
} from "../../services/diagnostics";

import {
  requestDebugAnalysis,
} from "../../services/debugger";

import "./Debugger.css";

export default function DebugAssistant({
  language,
  code,
  diagnostic,
  busy,
  onApplyFix,
  onHighlightLine,
  onBusyChange,
}) {
  const [analysis, setAnalysis] =
    useState(null);

  const [loading, setLoading] =
    useState(false);

  const [requestError, setRequestError] =
    useState("");

  const [hintCount, setHintCount] =
    useState(0);

  const [showFix, setShowFix] =
    useState(false);

  const controllerRef = useRef(null);

  const requestIdRef = useRef(0);

  const analysisSourceRef = useRef(null);

  const localDiagnosis = useMemo(() => {
    if (!diagnostic) return null;

    return analyzeDiagnostic({
      language,
      code,
      error: diagnostic,
    });
  }, [
    language,
    code,
    diagnostic,
  ]);

  // Reset stale debugging results when source changes.
  useEffect(() => {
    requestIdRef.current++;

    controllerRef.current?.abort();

    controllerRef.current = null;

    analysisSourceRef.current = null;

    setAnalysis(null);
    setLoading(false);
    setRequestError("");
    setHintCount(0);
    setShowFix(false);

  }, [
    language,
    code,
    diagnostic,
  ]);

  // Cancel pending requests on unmount.
  useEffect(() => {
    return () => {
      requestIdRef.current++;

      controllerRef.current?.abort();

      onBusyChange(false);
    };
  }, [onBusyChange]);

  const hints =
    analysis?.hints?.length
      ? analysis.hints
      : localDiagnosis?.hints || [];

  const errorLine =
    analysis?.line ??
    localDiagnosis?.line ??
    null;

  const errorType =
    analysis?.errorType ||
    localDiagnosis?.type ||
    "Code review";

  const explanation =
    analysis?.explanation ||
    localDiagnosis?.explanation ||
    "";

  async function analyzeCode() {
    if (
      busy ||
      controllerRef.current
    ) {
      return;
    }

    if (!code.trim()) {
      setRequestError(
        "Please enter source code."
      );

      return;
    }

    const controller =
      new AbortController();

    controllerRef.current = controller;

    const requestId =
      ++requestIdRef.current;

    const sourceSnapshot = code;

    setLoading(true);
    onBusyChange(true);

    setAnalysis(null);
    setRequestError("");
    setHintCount(0);
    setShowFix(false);

    try {
      const result =
        await requestDebugAnalysis(
          language,
          sourceSnapshot,
          diagnostic || "",
          controller.signal
        );

      if (
        requestId !== requestIdRef.current
      ) {
        return;
      }

      analysisSourceRef.current = {
        language,
        code: sourceSnapshot,
      };

      setAnalysis(result);

      if (
        Number.isInteger(result.line) &&
        result.line > 0
      ) {
        onHighlightLine(
          result.line,
          Boolean(diagnostic)
        );
      }

    } catch (error) {
      if (
        requestId === requestIdRef.current
      ) {
        setRequestError(error.message);
      }

    } finally {
      if (
        controllerRef.current === controller
      ) {
        controllerRef.current = null;

        setLoading(false);

        onBusyChange(false);
      }
    }
  }

  function revealHint() {
    setHintCount((previous) =>
      Math.min(
        hints.length,
        previous + 1
      )
    );
  }

  function applyFix() {
    const corrected =
      analysis?.correctedCode;

    if (!corrected?.trim()) return;

    const original =
      analysisSourceRef.current;

    if (
      original?.code !== code ||
      original?.language !== language
    ) {
      setRequestError(
        "The source code has changed. Analyze it again before applying a fix."
      );

      return;
    }

    const approved = window.confirm(
      "Replace the current program with the AI-suggested correction? The correction has not been tested."
    );

    if (!approved) return;

    onApplyFix(corrected);
  }

  async function copyFix() {
    try {
      await navigator.clipboard.writeText(
        analysis.correctedCode
      );
    } catch {
      setRequestError(
        "Unable to access clipboard."
      );
    }
  }

  return (
    <div className="debug-assistant">

      {/* Header */}

      <div className="debug-heading">
        <div className="debug-heading-icon">
          <Bug size={22} />
        </div>

        <div>
          <h2>Debug Assistant</h2>

          <p>
            Understand and resolve coding mistakes
          </p>
        </div>
      </div>

      {/* Local diagnostic */}

      {localDiagnosis && (
        <section className="debug-error-card">

          <div className="debug-error-title">
            <AlertCircle size={18} />

            <strong>{errorType}</strong>
          </div>

          {errorLine !== null && (
            <button
              type="button"
              className="debug-line-link"
              onClick={() =>
                onHighlightLine(
                  errorLine,
                  true
                )
              }
            >
              Go to line {errorLine}

              <ArrowRight size={13} />
            </button>
          )}

          <pre>
            {localDiagnosis.message}
          </pre>

          <small>
            Based on the execution diagnostic
          </small>

        </section>
      )}

      {/* AI action */}

      <button
        type="button"
        className="debug-analyze-button"
        disabled={busy || loading}
        onClick={analyzeCode}
      >
        {loading ? (
          <Loader2
            size={16}
            className="spin"
          />
        ) : (
          <Sparkles size={16} />
        )}

        {loading
          ? "Analyzing your program..."
          : diagnostic
            ? "Analyze error with AI"
            : "Review code for mistakes"}
      </button>

      {loading && (
        <button
          type="button"
          className="debug-secondary-button"
          onClick={() =>
            controllerRef.current?.abort()
          }
        >
          Cancel analysis
        </button>
      )}

      {requestError && (
        <div
          className="debug-request-error"
          role="alert"
        >
          <AlertCircle size={16} />

          {requestError}
        </div>
      )}

      {/* Empty state */}

      {!localDiagnosis &&
        !analysis &&
        !loading && (
          <div className="debug-empty">
            <Bug size={32} />

            <h3>Find and fix mistakes</h3>

            <p>
              Run your program to inspect execution
              errors, or review your code for possible
              logical mistakes.
            </p>
          </div>
        )}

      {/* Explanation */}

      {explanation && (
        <section className="debug-section">

          <h3>
            <Info size={17} />

            What went wrong?
          </h3>

          <p>{explanation}</p>

          <small className="debug-muted">
            {analysis
              ? "AI-generated analysis"
              : "Local diagnostic classification"}
          </small>

        </section>
      )}

      {/* Root cause */}

      {analysis?.rootCause && (
        <section className="debug-section">

          <h3>
            <Bug size={17} />

            Root cause
          </h3>

          <p>{analysis.rootCause}</p>

        </section>
      )}

      {/* Progressive hints */}

      {hints.length > 0 && (
        <section className="debug-section">

          <h3>
            <Lightbulb size={17} />

            Progressive hints
          </h3>

          <p className="debug-muted">
            Try solving the problem yourself
            before revealing the solution.
          </p>

          {hints
            .slice(0, hintCount)
            .map((hint, index) => (
              <div
                className="debug-hint"
                key={index}
              >
                <span>
                  Hint {index + 1}
                </span>

                <p>{hint}</p>
              </div>
            ))}

          <button
            type="button"
            className="debug-hint-button"
            disabled={
              hintCount >= hints.length
            }
            onClick={revealHint}
          >
            <Lightbulb size={15} />

            {hintCount === 0
              ? "Give me a hint"
              : hintCount >= hints.length
                ? "All hints revealed"
                : "Reveal next hint"}

          </button>

        </section>
      )}

      {/* Suggested solution */}

      {analysis &&
        (
          analysis.solution ||
          analysis.correctedCode
        ) && (
          <section className="debug-section">

            <button
              type="button"
              className="debug-solution-toggle"
              aria-expanded={showFix}
              onClick={() =>
                setShowFix(
                  (previous) => !previous
                )
              }
            >
              <span>
                <Wrench size={17} />

                Suggested solution
              </span>

              {showFix ? (
                <ChevronUp size={16} />
              ) : (
                <ChevronDown size={16} />
              )}
            </button>

            {showFix && (
              <div className="debug-solution">

                {analysis.solution && (
                  <p>{analysis.solution}</p>
                )}

                {analysis.correctedCode?.trim() && (
                  <>
                    <div className="debug-code-heading original">
                      <Code2 size={15} />

                      Original code
                    </div>

                    <pre className="debug-code original">
                      {code}
                    </pre>

                    <div className="debug-code-heading corrected">
                      <CheckCircle2 size={15} />

                      Suggested correction
                    </div>

                    <pre className="debug-code corrected">
                      {analysis.correctedCode}
                    </pre>

                    <div className="debug-fix-actions">

                      <button
                        type="button"
                        className="debug-secondary-button"
                        onClick={copyFix}
                      >
                        <Copy size={15} />

                        Copy
                      </button>

                      <button
                        type="button"
                        className="debug-apply-button"
                        disabled={busy}
                        onClick={applyFix}
                      >
                        <CheckCircle2 size={15} />

                        Apply fix
                      </button>

                    </div>

                    <p className="debug-muted">
                      AI-suggested code has not been
                      tested. Review it before applying
                      and run it afterward.
                    </p>

                  </>
                )}

              </div>
            )}

          </section>
        )}

      {/* Suggestions */}

      {analysis?.suggestions?.length > 0 && (
        <section className="debug-section">

          <h3>
            <Lightbulb size={17} />

            Suggestions to improve
          </h3>

          {analysis.suggestions.map(
            (suggestion, index) => (
              <div
                className="debug-suggestion"
                key={index}
              >
                <CheckCircle2 size={15} />

                <p>{suggestion}</p>
              </div>
            )
          )}

        </section>
      )}

      <div className="debug-disclaimer">
        <Info size={14} />

        <span>
          AI analysis is advisory and may be inaccurate.
          Source code and diagnostics are sent to Groq.
          Never submit confidential information.
        </span>
      </div>

    </div>
  );
}
