
# SmartCompiler AI

### AI-Powered Multi-Language Browser IDE with Interactive Execution Visualization

![Version](https://img.shields.io/badge/Version-4.1-blue)
![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?logo=nodedotjs&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-Build-646CFF?logo=vite&logoColor=white)
![WebAssembly](https://img.shields.io/badge/WebAssembly-Execution-654FF0?logo=webassembly)
![AI](https://img.shields.io/badge/AI-Groq-orange)
![Languages](https://img.shields.io/badge/Languages-5-success)
![Tests](https://img.shields.io/badge/Manual%20Regression-49%20Passed-success)

SmartCompiler AI is a browser-based integrated development
environment that combines multi-language code execution,
interactive program visualization, AI-powered code analysis,
intelligent debugging, and persistent workspace management
within a unified development platform.

The platform is designed to help students, developers, and
programming enthusiasts understand not only what their code
produces, but also how it executes internally.

---

## Live Demo

**Frontend:** [Launch SmartCompiler](https://smart-compiler-alpha.vercel.app/)

**Backend:** [API Health Status](YOUR_RENDER_URL/api/health)

**Repository:** https://github.com/Thareesh2311/SmartCompiler

---

## Overview

Traditional online compilers primarily focus on displaying
program output.

SmartCompiler extends this experience by providing:

- Multi-language code execution.
- Interactive execution recording and playback.
- Variable and memory-state inspection.
- Data structure visualization.
- Function call stack tracking.
- AI-generated code explanations.
- Intelligent error diagnosis.
- Persistent project and file organization.

The application integrates browser-native execution engines
with remote execution and AI services to provide an
educational and developer-friendly programming environment.

---

## Key Features

### Multi-Language Code Execution

SmartCompiler supports five programming languages:

| Language | Execution Engine | Execution Location |
|---|---|---|
| Python | Pyodide | Browser |
| JavaScript | JavaScript Web Worker | Browser |
| C | Clang WebAssembly | Browser |
| C++ | Clang WebAssembly | Browser |
| Java | JDoodle API | Remote |

Execution capabilities include:

- Standard input and output.
- Compilation and runtime error reporting.
- Execution time reporting.
- Execution cancellation.
- Execution time limits.
- Independent source files.

Four languages execute within the browser, reducing
the need for remote compilation requests.

### Interactive Execution Visualization

SmartCompiler provides execution visualization for
supported programs across all five languages.

- Step-by-step execution playback.
- Active source line highlighting.
- Variable state inspection.
- Function call stack visualization.
- Loop iteration tracking.
- Execution timeline.
- Array and collection visualization.
- Numeric bar chart representation.
- Output history.
- Return value inspection.
- Adjustable playback speed.
- Previous and next execution steps.
- Runtime error visualization.

Unlike purely illustrative animations, SmartCompiler
records runtime information from supported instrumented
programs and presents it through an interactive visual
interface.

### Visualization Architecture

| Language | Visualization Technique |
|---|---|
| Python | Runtime tracing with sys.settrace |
| JavaScript | Babel AST-based instrumentation |
| C | Tree-sitter parsing and source instrumentation |
| C++ | Tree-sitter parsing and runtime instrumentation |
| Java | Tree-sitter parsing and runtime instrumentation |

Visualization is designed for supported language constructs
and educational programs. Complete language semantics and
arbitrary third-party libraries are not guaranteed.

### Data Structure Visualization

Supported visualization capabilities include selected
representations of:

- Arrays
- Lists
- Tuples
- Dictionaries
- Vectors
- Stacks
- Queues
- Maps
- Objects
- Primitive variables
- C and C++ pointer addresses
- Function call frames
- Recursive function calls

Support varies depending on the programming language
and instrumentation capabilities.

### AI Code Assistant

The AI Code Assistant integrates with Groq to provide:

- Source code summaries.
- Line-by-line explanations.
- Time complexity analysis.
- Space complexity analysis.
- Algorithm dry runs.
- Programming concept explanations.

AI-generated explanations and complexity estimates
should be reviewed for accuracy.

### Intelligent Debug Assistant

SmartCompiler combines rule-based diagnostics with
AI-powered debugging assistance.

Features include:

- Error type identification.
- Source line highlighting when available.
- Root cause analysis.
- Progressive debugging hints.
- Suggested solutions.
- Corrected code previews.
- One-click application of suggested fixes.
- Code review assistance.

Suggested fixes remain under user control and should
be reviewed before application.

### Professional Code Editor

Powered by Monaco Editor, the editor provides:

- Syntax highlighting.
- Code editing assistance.
- Automatic indentation.
- Multiple editor tabs.
- Configurable font size.
- Word wrapping.
- Line numbering.
- Minimap configuration.
- Keyboard shortcuts.
- Resizable editor and results panels.
- Fullscreen mode.
- Focus mode.
- Dark and light themes.

### Persistent Workspace Management

SmartCompiler includes a VS Code-inspired file explorer.

Workspace capabilities include:

- Create files and folders.
- Create nested directories.
- Rename files and folders.
- Move files between directories.
- Delete files and folders.
- Duplicate-name protection.
- Search source files.
- Import existing source files.
- Download individual files.
- Export workspace as a ZIP archive.
- Automatic language detection.
- Automatic saving.
- Manual workspace saving.
- Restore workspace after browser restart.
- Restore previously opened editor tabs.

Workspace data is stored locally using IndexedDB.

The application supports up to 500 workspace entries,
including files and folders, subject to application and
browser storage limits.

---

## Screenshots

### SmartCompiler IDE

![SmartCompiler IDE](docs/screenshots/ide.png)

### Interactive Execution Visualization

![Execution Visualization](docs/screenshots/visualizer.png)

### AI Code Assistant

![AI Code Assistant](docs/screenshots/ai-assistant.png)

### Intelligent Debug Assistant

![Debug Assistant](docs/screenshots/debugger.png)

### Persistent Workspace

![Workspace Explorer](docs/screenshots/workspace.png)

---

## System Architecture

```mermaid
flowchart TD

    USER[User] --> IDE[React and Monaco IDE]

    IDE --> WORKSPACE[Workspace Manager]
    WORKSPACE --> IDB[(IndexedDB)]
    WORKSPACE --> ZIP[JSZip Export]

    IDE --> EXEC[Execution Manager]

    EXEC --> PY[Python Worker]
    EXEC --> JS[JavaScript Worker]
    EXEC --> WASM[Clang WebAssembly]
    EXEC --> API[Express REST API]

    PY --> PYODIDE[Pyodide Runtime]

    WASM --> C[C Compiler]
    WASM --> CPP[C++ Compiler]

    IDE --> VIZ[Execution Visualizer]

    VIZ --> TRACE[Python Runtime Tracing]
    VIZ --> BABEL[Babel AST Instrumentation]
    VIZ --> TS[Tree-sitter Instrumentation]

    TRACE --> SNAPSHOTS[Execution Snapshots]
    BABEL --> SNAPSHOTS
    TS --> SNAPSHOTS

    SNAPSHOTS --> INSPECTOR[Variables and Call Stack]
    SNAPSHOTS --> PLAYBACK[Interactive Playback]

    IDE --> AI[AI and Debug Assistant]
    AI --> API

    API --> GROQ[Groq API]
    API --> JDOODLE[JDoodle API]
```

---

## Execution Visualization Pipeline

```mermaid
flowchart LR

    A[Source Code] --> B[Parse and Instrument]
    B --> C[Execute Program]
    C --> D[Collect Runtime Events]
    D --> E[Build Execution Snapshots]
    E --> F[Interactive Timeline]
    F --> G[Variables]
    F --> H[Call Stack]
    F --> I[Data Structures]
    F --> J[Source Highlighting]
```

The visualization process converts recorded execution
events into structured snapshots that can be inspected
and replayed without repeatedly executing the program.

---

## Technology Stack

### Frontend

| Technology | Purpose |
|---|---|
| React | User interface |
| Vite | Development and production builds |
| Monaco Editor | Browser-based source editor |
| Lucide React | Interface icons |
| CSS | Responsive styling and themes |
| IndexedDB | Persistent workspace storage |
| idb | IndexedDB transaction management |
| JSZip | Workspace archive generation |

### Backend

| Technology | Purpose |
|---|---|
| Node.js | Server runtime |
| Express.js | REST API |
| Helmet | HTTP security headers |
| CORS | Browser origin restrictions |
| dotenv | Environment configuration |
| Rate limiting | API abuse mitigation |

### Execution and Visualization

| Technology | Purpose |
|---|---|
| Pyodide | Python execution |
| Web Workers | Background execution |
| WebAssembly | Browser-based native code execution |
| Clang | C and C++ compilation |
| WASI | WebAssembly runtime interfaces |
| Babel | JavaScript AST instrumentation |
| Tree-sitter | Source code parsing |
| JDoodle | Remote Java execution |

### Artificial Intelligence

| Technology | Purpose |
|---|---|
| Groq API | AI inference |
| Rule-based diagnostics | Local error identification |
| Structured AI responses | Code analysis and debugging |

### Deployment

| Platform | Purpose |
|---|---|
| GitHub | Source code management |
| Vercel | Frontend hosting |
| Render | Backend hosting |

---

## Project Structure

```text
SmartCompiler/
|
|-- backend/
|   |-- routes/
|   |   |-- debug.js
|   |   |-- java.js
|   |
|   |-- services/
|   |   |-- ai.js
|   |   |-- jdoodle.js
|   |
|   |-- server.js
|   |-- package.json
|   |-- package-lock.json
|   |-- .env.example
|
|-- frontend/
|   |-- public/
|   |   |-- workers/
|   |   |   |-- python.worker.js
|   |   |   |-- javascript.worker.js
|   |   |   |-- pythonVisualizer.worker.js
|   |   |
|   |   |-- favicon.svg
|   |
|   |-- scripts/
|   |   |-- copy-compiler.mjs
|   |   |-- copy-parsers.mjs
|   |
|   |-- src/
|   |   |-- components/
|   |   |   |-- debugger/
|   |   |   |-- visualizer/
|   |   |   |-- workspace/
|   |   |
|   |   |-- hooks/
|   |   |   |-- useWorkspace.js
|   |   |
|   |   |-- services/
|   |   |   |-- browserCompiler.js
|   |   |   |-- javaCompiler.js
|   |   |   |-- visualizer.js
|   |   |   |-- diagnostics.js
|   |   |   |-- debugger.js
|   |   |   |-- cInstrumentation.js
|   |   |   |-- cVisualizer.js
|   |   |   |-- cppInstrumentation.js
|   |   |   |-- cppVisualizer.js
|   |   |   |-- javaInstrumentation.js
|   |   |   |-- javaVisualizer.js
|   |   |   |-- workspaceStorage.js
|   |   |
|   |   |-- workers/
|   |   |   |-- cpp.worker.js
|   |   |   |-- javascriptVisualizer.worker.js
|   |   |
|   |   |-- App.jsx
|   |   |-- App.css
|   |   |-- index.css
|   |   |-- main.jsx
|   |
|   |-- index.html
|   |-- vite.config.js
|   |-- package.json
|   |-- package-lock.json
|   |-- .env.example
|
|-- docs/
|   |-- screenshots/
|
|-- audit-project.ps1
|-- .gitignore
|-- README.md
```

Generated compiler and parser assets are prepared through
the frontend asset-copying scripts.

---

## Local Installation

### Prerequisites

- Git
- Node.js compatible with the project dependencies
- npm
- Modern web browser
- Groq API credentials for AI functionality
- JDoodle credentials for remote Java execution

### 1. Clone the repository

```bash
git clone https://github.com/Thareesh2311/SmartCompiler.git

cd SmartCompiler
```

### 2. Install backend dependencies

```bash
cd backend

npm ci
```

### 3. Configure backend environment

Copy the provided `.env.example` file to `.env`.

Configure the required environment variables.

```env
PORT=5000
NODE_ENV=development
CLIENT_URL=http://localhost:5173

GROQ_API_KEY=your_groq_api_key
JDOODLE_CLIENT_ID=your_jdoodle_client_id
JDOODLE_CLIENT_SECRET=your_jdoodle_client_secret
```

Refer to the backend environment template for the exact
configuration names used by the application.

Never commit real API credentials.

### 4. Start the backend

```bash
npm start
```

The local backend is available at:

```text
http://localhost:5000
```

### 5. Install frontend dependencies

Open another terminal.

```bash
cd SmartCompiler/frontend

npm ci
```

### 6. Configure frontend environment

Create `frontend/.env` using the environment template.

```env
VITE_API_URL=http://localhost:5000
```

### 7. Start the frontend

```bash
npm run dev
```

Open:

```text
http://localhost:5173
```

---

## Production Build

```bash
cd frontend

npm ci

npm run build

npm run preview
```

The frontend production build is generated in:

```text
frontend/dist/
```

Compiler binaries and Tree-sitter grammar assets are
generated automatically through the configured prebuild
scripts.

---

## REST API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /api/health | Backend health status |
| POST | /api/explain | AI code explanation |
| POST | /api/debug | AI-assisted debugging |
| POST | /api/java/execute | Remote Java execution |

### AI Explanation Request

```json
{
  "language": "python",
  "code": "print('Hello World')"
}
```

### Debug Request

```json
{
  "language": "python",
  "code": "arr = [1, 2, 3]\nprint(arr[5])",
  "error": "IndexError: list index out of range"
}
```

### Example Java Program

```java
public class Main {

    public static void main(String[] args) {

        System.out.println("Hello SmartCompiler");

    }

}
```

---

## Deployment Architecture

```mermaid
flowchart TD

    G[GitHub Repository] --> V[Vercel Frontend]
    G --> R[Render Backend]

    U[User Browser] --> V

    V --> B[Browser Execution Engines]
    V --> I[(IndexedDB Workspace)]

    V -->|HTTPS REST API| R

    R --> AI[Groq API]
    R --> J[JDoodle API]
```

### Frontend Deployment

Platform: Vercel

- Root directory: frontend
- Install command: npm ci
- Build command: npm run build
- Output directory: dist
- Environment variable: VITE_API_URL

### Backend Deployment

Platform: Render

- Root directory: backend
- Build command: npm ci
- Start command: npm start
- Environment variables configured server-side

The backend CLIENT_URL configuration must allow the
actual deployed frontend origin.

---

## Security Considerations

SmartCompiler incorporates several security-oriented
design decisions:

- Server-side storage of private API credentials.
- Environment variable exclusion from Git.
- HTTP security headers.
- CORS configuration.
- Request validation.
- Source code and input size limits.
- API request timeouts.
- Rate limiting.
- Execution cancellation.
- Bounded visualization traces.
- Browser-based workspace storage.

Browser execution workers are not a complete security
sandbox. Users should execute only source code they trust.

Remote execution and AI requests may transmit source
code, standard input, or error information to external
service providers.

Do not include confidential information or private
credentials in submitted programs.

Public API abuse protection and execution isolation
remain important areas for further hardening.

---

## Performance Considerations

- Browser-side execution for four programming languages.
- Background execution through Web Workers.
- Lazy loading of selected execution dependencies.
- On-demand loading of ZIP export functionality.
- Bounded runtime visualization events.
- Local replay of recorded execution snapshots.
- Automatic generation of required compiler assets.

Runtime performance depends on the selected language,
program complexity, browser resources, network conditions,
and external service availability.

---

## Testing and Validation

SmartCompiler was manually regression-tested across
49 reported functional and production checks.

| Testing Category | Reported Passed |
|---|---:|
| Compiler Execution | 8/8 |
| Execution Visualization | 13/13 |
| Workspace Management | 14/14 |
| AI and User Interface | 7/7 |
| Security and Production Checks | 7/7 |
| Total | 49/49 |

Testing included:

- Normal program execution.
- Standard input handling.
- Compilation and runtime errors.
- Execution cancellation and timeouts.
- Execution snapshot visualization.
- Variable and call stack inspection.
- Workspace persistence.
- File and folder operations.
- AI code explanation.
- Intelligent debugging.
- Responsive interface behavior.
- Production build and preview.

These results represent developer-reported manual
regression checks, not an independent security
certification or exhaustive automated test suite.

A PowerShell baseline audit script is included
for project inspection.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\audit-project.ps1
```

---

## Current Limitations

- Execution currently focuses on individual source files.
- Visualization supports selected language constructs.
- Workspace folders do not provide multi-file compilation.
- Java execution depends on JDoodle service availability.
- AI features depend on Groq API availability and quotas.
- AI-generated suggestions may contain inaccuracies.
- IndexedDB workspaces are browser and origin-specific.
- Clearing browser storage may remove saved workspaces.
- Concurrent workspace editing across tabs is not conflict-safe.
- Free hosting instances may introduce cold-start delays.

---

## Future Enhancements

Potential future development includes:

- Cloud workspace synchronization.
- User authentication.
- Multi-file project execution.
- Isolated-origin execution environments.
- Collaborative programming.
- Expanded language instrumentation coverage.
- GitHub workspace integration.
- Automated regression test suites.
- Advanced memory visualization.
- Additional programming languages.

---

## Development Roadmap

- [x] Project architecture and initialization
- [x] Python and JavaScript execution
- [x] C and C++ WebAssembly compilation
- [x] Java remote execution
- [x] Professional Monaco IDE
- [x] AI Code Assistant
- [x] Intelligent Debug Assistant
- [x] Python execution visualization
- [x] JavaScript execution visualization
- [x] C execution visualization
- [x] C++ execution visualization
- [x] Java execution visualization
- [x] Persistent workspace management
- [x] File and folder explorer
- [x] Multiple editor tabs
- [x] Workspace ZIP export
- [x] Manual regression testing
- [x] GitHub deployment
- [x] Render backend deployment
- [x] Vercel frontend deployment
- [x] Project documentation

---

## Author

**Gatti Thareesh Kumar**

GitHub: https://github.com/Thareesh2311

---

## Acknowledgements

SmartCompiler integrates technologies and services from:

- React
- Monaco Editor
- Vite
- Pyodide
- LLVM and Clang
- WebAssembly
- Babel
- Tree-sitter
- Groq
- JDoodle
- IndexedDB
- JSZip
- Lucide
- Vercel
- Render

Third-party components remain subject to their respective
licenses and service terms.

---

## Support

If you find SmartCompiler useful, consider starring
the repository.

Feedback, bug reports, and improvement suggestions
are welcome through GitHub Issues.

---

**SmartCompiler AI — Write. Execute. Visualize. Understand.**
