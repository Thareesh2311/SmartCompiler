
const ERROR_RULES = [
  {
    pattern: /SyntaxError|expected.*[;)]|';' expected/i,
    type: "Syntax error",
    explanation:
      "The program contains syntax that the language parser or compiler cannot understand.",
    hints: [
      "Check the indicated line and the line immediately before it.",
      "Look for missing brackets, quotes, colons or semicolons.",
      "Compare the statement with the language's syntax rules.",
    ],
  },
  {
    pattern: /IndentationError|TabError/i,
    type: "Indentation error",
    explanation:
      "Python requires consistent indentation to define blocks of code.",
    hints: [
      "Check whether the statement belongs inside a function, loop or condition.",
      "Use consistent spaces instead of mixing tabs and spaces.",
      "Align statements that belong to the same block.",
    ],
  },
  {
    pattern: /IndexError|ArrayIndexOutOfBoundsException|StringIndexOutOfBoundsException/i,
    type: "Index out of bounds",
    explanation:
      "The program attempted to access an index outside the available elements.",
    hints: [
      "Check the collection length.",
      "Remember that array and list indexes usually start at zero.",
      "Review your loop limits before accessing an element.",
    ],
  },
  {
    pattern: /ZeroDivisionError|ArithmeticException.*zero|division by zero/i,
    type: "Division by zero",
    explanation:
      "The program attempted to divide a number by zero.",
    hints: [
      "Inspect the value of the denominator.",
      "Check whether user input can be zero.",
      "Validate the denominator before division.",
    ],
  },
  {
    pattern: /NameError|ReferenceError|undeclared identifier|was not declared|cannot find symbol/i,
    type: "Undefined identifier",
    explanation:
      "The program is referencing a variable, function or symbol that cannot be resolved.",
    hints: [
      "Check the spelling and capitalization.",
      "Make sure the identifier is declared before use.",
      "Check whether it is accessible in the current scope.",
    ],
  },
  {
    pattern: /TypeError|incompatible types|invalid conversion/i,
    type: "Type error",
    explanation:
      "An operation received a value of an incompatible data type.",
    hints: [
      "Inspect the types of the values involved.",
      "Check the expected function arguments.",
      "Convert values to compatible types when appropriate.",
    ],
  },
  {
    pattern: /NullPointerException|Cannot read properties of null|Cannot read properties of undefined/i,
    type: "Null reference",
    explanation:
      "The program attempted to access a missing or uninitialized object.",
    hints: [
      "Inspect the object before accessing its properties.",
      "Check whether the object was initialized.",
      "Handle null or undefined values explicitly.",
    ],
  },
  {
    pattern: /ValueError|NumberFormatException|InputMismatchException/i,
    type: "Invalid value or input",
    explanation:
      "A value or input could not be processed in the expected format.",
    hints: [
      "Check the supplied input.",
      "Verify the required data type and format.",
      "Validate input before converting it.",
    ],
  },
  {
    pattern: /RecursionError|StackOverflowError|Maximum call stack size exceeded/i,
    type: "Recursion or stack error",
    explanation:
      "The program exceeded the available call stack.",
    hints: [
      "Inspect recursive function calls.",
      "Verify that a reachable base case exists.",
      "Make sure each call progresses toward termination.",
    ],
  },
  {
    pattern: /timed out|time limit|timeout/i,
    type: "Timeout",
    explanation:
      "Execution or runtime initialization exceeded its allowed duration.",
    hints: [
      "Check for loops that never terminate.",
      "Review expensive operations and recursion.",
      "If the code is simple, check runtime downloads or provider connectivity.",
    ],
  },
  {
    pattern: /segmentation fault|memory access out of bounds|AccessViolation/i,
    type: "Memory access error",
    explanation:
      "The program may have attempted to access an invalid memory location.",
    hints: [
      "Check pointer initialization.",
      "Review array boundaries.",
      "Check the lifetime of allocated memory.",
    ],
  },
];

function findErrorLine(message, language) {
  let match;

  if (language === "python") {
    const syntax = message.match(
      /File ["'](?:<string>|<exec>|<user_code>|<smartcompiler>|main\.py)["'], line (\d+)/g
    );

    if (syntax?.length) {
      match = syntax.at(-1).match(/line (\d+)/);
    }
  }

  if (language === "c" || language === "cpp") {
    match = message.match(
      /[^ \n:]+\.(?:c|cpp|cc|cxx):(\d+):\d+:\s*(?:fatal )?error:/
    );
  }

  if (language === "java") {
    match =
      message.match(/[\w$]+\.java:(\d+):\s*error:/) ||
      message.match(/\([\w$]+\.java:(\d+)\)/);
  }

  if (language === "node") {
    match = message.match(
      /(?:main\.js|user-code\.js):(\d+):\d+/
    );
  }

  if (!match) return null;

  const line = Number(match[1]);

  return Number.isInteger(line) && line > 0
    ? line
    : null;
}

export function analyzeDiagnostic({
  language,
  code = "",
  error = "",
}) {
  const message = String(error).slice(0, 64000);

  if (!message.trim()) return null;

  const rule = ERROR_RULES.find(
    (item) => item.pattern.test(message)
  );

  const lines = code.split("\n");

  const detectedLine = findErrorLine(
    message,
    language
  );

  const line =
    detectedLine && detectedLine <= lines.length
      ? detectedLine
      : null;

  return {
    language,

    type: rule?.type || "Execution or compiler error",

    message,

    line,

    sourceLine:
      line !== null
        ? lines[line - 1]
        : null,

    explanation:
      rule?.explanation ||
      "The execution engine reported a failure. Review the original diagnostic to determine the cause.",

    hints:
      rule?.hints || [
        "Read the original error message carefully.",
        "Check the relevant statements and supplied input.",
        "Try isolating the smallest part of the program that reproduces the problem.",
      ],
  };
}
