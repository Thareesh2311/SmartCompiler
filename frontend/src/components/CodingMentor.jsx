import { useEffect, useRef, useState } from "react";
import "./CodingMentor.css";

const MAX_QUESTION_LENGTH = 4000;
const MAX_HISTORY_MESSAGES = 10;

function MentorCodeBlock({ language, code }) {
  const [copyStatus, setCopyStatus] = useState("");

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyStatus("Copied to clipboard.");
    } catch {
      setCopyStatus("Select the code and copy it manually.");
    }
  }

  return (
    <div className="mentor-code">
      <div className="mentor-code-toolbar">
        <span>{language || "Code"}</span>

        <button type="button" onClick={copyCode}>
          Copy code
        </button>
      </div>

      <pre tabIndex={0}>
        <code>{code}</code>
      </pre>

      <div className="mentor-copy-status" role="status">
        {copyStatus}
      </div>
    </div>
  );
}

function MentorAnswer({ text }) {
  const parts = [];
  const lines = text.split(/\r?\n/);
  let prose = [];
  let code = [];
  let fence = "";
  let language = "";

  function addProse() {
    const paragraph = prose.join("\n").trim();

    if (paragraph) {
      parts.push(
        <div className="mentor-prose" key={parts.length}>
          {paragraph}
        </div>
      );
    }

    prose = [];
  }

  function addCode() {
    parts.push(
      <MentorCodeBlock
        key={parts.length}
        language={language}
        code={code.join("\n")}
      />
    );

    code = [];
    fence = "";
    language = "";
  }

  for (const line of lines) {
    if (fence) {
      const closing = line.match(/^\s*(`{3,})\s*$/);

      if (closing && closing[1].length >= fence.length) {
        addCode();
      } else {
        code.push(line);
      }

      continue;
    }

    const opening = line.match(/^\s*(`{3,})([^`]*)$/);

    if (opening) {
      addProse();
      fence = opening[1];
      language = opening[2].trim();
    } else {
      prose.push(line);
    }
  }

  if (fence) {
    addCode();
  } else {
    addProse();
  }

  return <>{parts}</>;
}

export default function CodingMentor({
  apiUrl,
  language,
  getSelectedCode,
}) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const historyRef = useRef(null);
  const textareaRef = useRef(null);
  const requestRef = useRef(null);

  useEffect(() => {
    return () => requestRef.current?.abort();
  }, []);

  useEffect(() => {
    const history = historyRef.current;

    if (history) {
      history.scrollTop = history.scrollHeight;
    }
  }, [messages, sending]);

  function addSelectedCode() {
    const selectedCode = getSelectedCode?.();

    if (!selectedCode?.trim()) {
      setError(
        "Highlight some code in the editor, then click Add selected code."
      );
      return;
    }

    const languageLabel = language === "node" ? "javascript" : language;

    // A longer fence keeps backticks inside the selected code intact.
    const backtickRuns = selectedCode.match(/`+/g) || [];
    const fenceLength = backtickRuns.reduce(
      (length, run) => Math.max(length, run.length + 1),
      3
    );
    const fence = "`".repeat(fenceLength);

    const snippet = `${fence}${languageLabel}\n${selectedCode}\n${fence}`;
    const nextDraft = draft.trim()
      ? `${draft}\n\n${snippet}\n\n`
      : `${snippet}\n\n`;

    if (nextDraft.length > MAX_QUESTION_LENGTH) {
      setError(
        "The question and selected code exceed 4,000 characters. Select fewer lines."
      );
      return;
    }

    setDraft(nextDraft);
    setError("");

    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(nextDraft.length, nextDraft.length);
      }
    });
  }

  async function sendMessage(event) {
    event.preventDefault();

    const question = draft.trim();
    if (!question || requestRef.current) return;

    const userMessage = { role: "user", content: question };
    const controller = new AbortController();

    requestRef.current = controller;
    setSending(true);
    setError("");

    try {
      const response = await fetch(`${apiUrl}/api/ai/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        signal: controller.signal,
        body: JSON.stringify({
          language,
          messages: [
            ...messages.slice(-MAX_HISTORY_MESSAGES),
            userMessage,
          ],
        }),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.error || `The mentor could not answer (${response.status}).`
        );
      }

      if (
        !data?.success ||
        typeof data.answer !== "string" ||
        !data.answer.trim()
      ) {
        throw new Error("The mentor returned an empty or invalid answer.");
      }

      setMessages((previous) => [
        ...previous,
        userMessage,
        { role: "assistant", content: data.answer.trim() },
      ]);

      setDraft("");
    } catch (err) {
      if (controller.signal.aborted) return;

      setError(
        err instanceof TypeError
          ? "Could not reach the backend. Check that it is running and try again."
          : err.message
      );
    } finally {
      requestRef.current = null;

      if (!controller.signal.aborted) {
        setSending(false);
      }
    }
  }

  return (
    <section className="coding-mentor" aria-label="Coding Mentor">
      <div
        className="mentor-history"
        ref={historyRef}
        role="log"
        aria-label="Conversation"
      >
        {messages.length === 0 && !sending && (
          <p>Ask a programming question, request a hint, or add selected code.</p>
        )}

        {messages.map((message, index) => (
          <article className="mentor-message" key={index}>
            <strong>
              {message.role === "user" ? "You" : "Coding Mentor"}
            </strong>

            {message.role === "assistant" ? (
              <MentorAnswer text={message.content} />
            ) : (
              <div className="mentor-prose">{message.content}</div>
            )}
          </article>
        ))}

        {sending && (
          <article className="mentor-message">
            <strong>You</strong>
            <div className="mentor-prose">{draft.trim()}</div>
            <p role="status">Working on your question…</p>
          </article>
        )}
      </div>

      <form className="mentor-form" onSubmit={sendMessage}>
        {error && <p role="alert">{error}</p>}

        <label htmlFor="mentor-question">Your programming question</label>

        <textarea
          ref={textareaRef}
          id="mentor-question"
          rows={3}
          maxLength={MAX_QUESTION_LENGTH}
          value={draft}
          readOnly={sending}
          placeholder="Give me a small hint for Two Sum."
          onChange={(event) => {
            setDraft(event.target.value);
            if (error) setError("");
          }}
        />

        <div className="mentor-actions">
          <button
            type="button"
            className="mentor-selection-button"
            disabled={sending}
            onClick={addSelectedCode}
          >
            Add selected code
          </button>

          <button
            className="primary-button ai-button"
            type="submit"
            disabled={sending || !draft.trim()}
          >
            {sending ? "Sending…" : "Send question"}
          </button>
        </div>
      </form>
    </section>
  );
}