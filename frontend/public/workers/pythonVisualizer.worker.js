
/* global importScripts, loadPyodide */

const PYODIDE_URL =
  "https://cdn.jsdelivr.net/pyodide/v0.27.7/full/";

const TRACE_ENGINE = String.raw`
import sys
import io
import json
import math
import types
import traceback
import linecache
import itertools

MAX_STEPS = 500
MAX_VARIABLES = 20
MAX_ITEMS = 24
MAX_DEPTH = 3
MAX_STACK = 10
MAX_OUTPUT = 4000

FILENAME = "main.py"


class TraceLimitReached(BaseException):
    pass


class LimitedOutput(io.TextIOBase):
    def __init__(self):
        self.content = ""
        self.truncated = False

    def writable(self):
        return True

    def write(self, value):
        value = str(value)
        remaining = MAX_OUTPUT - len(self.content)

        if remaining > 0:
            self.content += value[:remaining]

        if len(value) > remaining:
            self.truncated = True

        return len(value)

    def flush(self):
        pass

    def getvalue(self):
        return self.content


def serialize_value(value, depth=0):
    value_type = type(value)
    type_name = value_type.__name__

    if value is None:
        return {
            "type": "NoneType",
            "value": None
        }

    if value_type is bool:
        return {
            "type": "bool",
            "value": value
        }

    if value_type is int:
        if value.bit_length() > 53:
            return {
                "type": "int",
                "value": (
                    str(value)
                    if value.bit_length() < 1000
                    else "<large integer>"
                )
            }

        return {
            "type": "int",
            "value": value
        }

    if value_type is float:
        return {
            "type": "float",
            "value": (
                value
                if math.isfinite(value)
                else str(value)
            )
        }

    if value_type is str:
        return {
            "type": "str",
            "value": value[:180],
            "truncated": len(value) > 180
        }

    if value_type in (list, tuple, dict, set, frozenset):
        length = len(value)

        if depth >= MAX_DEPTH:
            return {
                "type": type_name,
                "value": "<nested collection>",
                "length": length,
                "truncated": True
            }

        if value_type is dict:
            items = [
                {
                    "key": serialize_value(key, depth + 1),
                    "value": serialize_value(item, depth + 1)
                }
                for key, item in itertools.islice(
                    value.items(), MAX_ITEMS
                )
            ]

            return {
                "type": "dict",
                "items": items,
                "length": length,
                "truncated": length > MAX_ITEMS
            }

        items = [
            serialize_value(item, depth + 1)
            for item in itertools.islice(
                value, MAX_ITEMS
            )
        ]

        return {
            "type": type_name,
            "items": items,
            "length": length,
            "truncated": length > MAX_ITEMS
        }

    if value_type is range:
        return {
            "type": "range",
            "value": repr(value)
        }

    if isinstance(value, types.FunctionType):
        return {
            "type": "function",
            "value": "<function " + value.__name__ + ">"
        }

    if isinstance(value, types.ModuleType):
        return {
            "type": "module",
            "value": "<module>"
        }

    # Avoid executing arbitrary object repr methods.
    return {
        "type": type_name,
        "value": "<" + type_name + " object>"
    }


def snapshot_variables(mapping):
    variables = []

    for name, value in mapping.items():
        if name.startswith("__"):
            continue

        if isinstance(value, types.ModuleType):
            continue

        if isinstance(value, types.FunctionType):
            continue

        variables.append({
            "name": name,
            "data": serialize_value(value)
        })

        if len(variables) >= MAX_VARIABLES:
            break

    return variables


def snapshot_stack(frame):
    stack = []
    current = frame

    while current is not None:
        if current.f_code.co_filename == FILENAME:
            stack.append({
                "function": current.f_code.co_name,
                "line": current.f_lineno,
                "variables": snapshot_variables(
                    current.f_locals
                )
            })

            if len(stack) >= MAX_STACK:
                break

        current = current.f_back

    return stack


def visualize_program(source, stdin):
    steps = []
    line_counts = {}

    output = LimitedOutput()
    errors = LimitedOutput()

    namespace = {
        "__name__": "__main__",
        "__file__": FILENAME
    }

    result = {
        "success": False,
        "truncated": False,
        "error": "",
        "errorLine": None
    }

    old_stdout = sys.stdout
    old_stderr = sys.stderr
    old_stdin = sys.stdin
    old_trace = sys.gettrace()

    source_lines = source.splitlines(True)

    linecache.cache[FILENAME] = (
        len(source),
        None,
        source_lines,
        FILENAME
    )

    def tracer(frame, event, arg):
        if frame.f_code.co_filename != FILENAME:
            return None

        if event not in (
            "call",
            "line",
            "return",
            "exception"
        ):
            return tracer

        if len(steps) >= MAX_STEPS:
            raise TraceLimitReached(
                "Visualization step limit reached."
            )

        line = frame.f_lineno

        if event == "line":
            line_counts[line] = (
                line_counts.get(line, 0) + 1
            )

        step = {
            "index": len(steps),
            "event": event,
            "line": line,
            "function": frame.f_code.co_name,
            "variables": snapshot_variables(
                frame.f_locals
            ),
            "globals": snapshot_variables(
                namespace
            ) if frame.f_locals is not namespace else [],
            "stack": snapshot_stack(frame),
            "stdout": output.getvalue(),
            "stderr": errors.getvalue(),
            "visits": line_counts.get(line, 0)
        }

        if event == "return":
            step["returnValue"] = serialize_value(arg)

        if event == "exception":
            exception_type, exception_value, _ = arg

            step["exception"] = {
                "type": exception_type.__name__,
                "message": str(exception_value)[:500]
            }

        steps.append(step)

        return tracer

    try:
        sys.stdout = output
        sys.stderr = errors
        sys.stdin = io.StringIO(stdin)

        compiled = compile(
            source,
            FILENAME,
            "exec"
        )

        sys.settrace(tracer)

        exec(compiled, namespace, namespace)

        sys.settrace(None)

        result["success"] = True

    except TraceLimitReached:
        sys.settrace(None)

        result["truncated"] = True

        result["error"] = (
            "Stopped after 500 recorded events. "
            "Use a smaller input or fewer iterations."
        )

    except BaseException as exc:
        sys.settrace(None)

        result["error"] = "".join(
            traceback.format_exception(
                type(exc),
                exc,
                exc.__traceback__
            )
        )[-8000:]

        if isinstance(exc, SyntaxError):
            result["errorLine"] = exc.lineno

        else:
            tb = exc.__traceback__

            while tb is not None:
                if (
                    tb.tb_frame.f_code.co_filename
                    == FILENAME
                ):
                    result["errorLine"] = tb.tb_lineno

                tb = tb.tb_next

    finally:
        sys.settrace(old_trace)

        sys.stdout = old_stdout
        sys.stderr = old_stderr
        sys.stdin = old_stdin

    if result["success"]:
        final_event = "completed"

    elif result["truncated"]:
        final_event = "limit"

    else:
        final_event = "error"

    # Preserve the last observable state on failure.
    previous = steps[-1] if steps else {}

    final_variables = (
        snapshot_variables(namespace)
        if result["success"]
        else previous.get(
            "variables",
            snapshot_variables(namespace)
        )
    )

    steps.append({
        "index": len(steps),
        "event": final_event,
        "line": (
            result["errorLine"]
            or previous.get("line")
            or 1
        ),
        "function": (
            "<module>"
            if result["success"]
            else previous.get("function", "<module>")
        ),
        "variables": final_variables,
        "globals": (
            []
            if result["success"]
            else previous.get("globals", [])
        ),
        "stack": (
            []
            if result["success"]
            else previous.get("stack", [])
        ),
        "stdout": output.getvalue(),
        "stderr": errors.getvalue(),
        "visits": previous.get("visits", 0),
        "error": result["error"]
    })

    result["steps"] = steps
    result["stdout"] = output.getvalue()
    result["stderr"] = errors.getvalue()

    result["outputTruncated"] = (
        output.truncated or errors.truncated
    )

    result["lineCounts"] = line_counts

    return json.dumps(
        result,
        ensure_ascii=True,
        allow_nan=False
    )


visualize_program(
    __sc_source__,
    __sc_stdin__
)
`;

self.onmessage = async (event) => {
  const { code, stdin = "" } =
    event.data || {};

  try {
    self.postMessage({
      type: "status",
      message: "Loading Python visualization runtime...",
    });

    importScripts(
      `${PYODIDE_URL}pyodide.js`
    );

    const pyodide = await loadPyodide({
      indexURL: PYODIDE_URL,
    });

    self.postMessage({
      type: "running",
      message: "Recording Python execution...",
    });

    pyodide.globals.set(
      "__sc_source__",
      code
    );

    pyodide.globals.set(
      "__sc_stdin__",
      stdin
    );

    const rawResult =
      await pyodide.runPythonAsync(
        TRACE_ENGINE
      );

    const result = JSON.parse(rawResult);

    self.postMessage({
      type: "result",
      result,
    });

  } catch (error) {
    self.postMessage({
      type: "failure",
      error:
        error?.message ||
        "Python visualization failed.",
    });

  } finally {
    self.close();
  }
};
