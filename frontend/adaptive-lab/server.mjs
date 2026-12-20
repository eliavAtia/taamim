import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const STATIC_DIR = path.join(__dirname, 'static');
const SRC_DIR = path.join(__dirname, 'src');
const ENGINE_DIR = path.join(REPO_ROOT, 'frontend', 'mobile', 'src', 'utils');

const ALLOWED_ENGINE_FILES = new Set([
  'adaptiveEngine.ts',
  'lessonBuilder.ts',
  'gameSession.ts',
]);

const require = createRequire(import.meta.url);
const ts = require(path.join(REPO_ROOT, 'node_modules', 'typescript', 'lib', 'typescript.js'));

function parsePort(argv) {
  const portFlagIndex = argv.indexOf('--port');
  if (portFlagIndex !== -1 && argv[portFlagIndex + 1]) {
    const parsed = Number(argv[portFlagIndex + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
      return parsed;
    }
  }
  const envPort = Number(process.env.PORT);
  if (Number.isInteger(envPort) && envPort > 0 && envPort < 65536) {
    return envPort;
  }
  return 8766;
}

function transpileTypeScriptToEsm(sourceText, fileName, rewriteFn) {
  const transpiled = ts.transpileModule(sourceText, {
    fileName,
    reportDiagnostics: false,
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ES2020,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      isolatedModules: false,
      verbatimModuleSyntax: false,
      esModuleInterop: true,
      strict: true,
    },
  });

  return rewriteFn(transpiled.outputText);
}

function rewriteLabImports(jsCode) {
  return jsCode
    .replace(
      /from\s+(['"])\.\.\/\.\.\/mobile\/src\/utils\/adaptiveEngine(?:\.ts)?\1/g,
      "from '/engine/adaptiveEngine.ts'",
    )
    .replace(
      /from\s+(['"])\.\/([A-Za-z0-9_-]+)(?:\.ts)?\1/g,
      "from '/src/$2.ts'",
    );
}

function rewriteEngineImports(jsCode) {
  return jsCode.replace(
    /from\s+(['"])\.\/(lessonBuilder|gameSession)(?:\.ts)?\1/g,
    "from '/engine/$2.ts'",
  );
}

function sendResponse(res, statusCode, contentType, body) {
  res.writeHead(statusCode, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const PORT = parsePort(process.argv.slice(2));

const server = http.createServer((req, res) => {
  if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
    sendResponse(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed');
    return;
  }

  const requestUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const pathname = requestUrl.pathname;

  try {
    if (pathname === '/' || pathname === '/index.html') {
      const html = fs.readFileSync(path.join(STATIC_DIR, 'index.html'), 'utf8');
      sendResponse(res, 200, 'text/html; charset=utf-8', html);
      return;
    }

    if (pathname === '/static/lab.css') {
      const css = fs.readFileSync(path.join(STATIC_DIR, 'lab.css'), 'utf8');
      sendResponse(res, 200, 'text/css; charset=utf-8', css);
      return;
    }

    if (pathname === '/api/health') {
      sendResponse(
        res,
        200,
        'application/json; charset=utf-8',
        JSON.stringify({
          ok: true,
          port: PORT,
          engineSource: 'frontend/mobile/src/utils/adaptiveEngine.ts',
        }),
      );
      return;
    }

    if (pathname === '/src/app.ts') {
      const tsCode = fs.readFileSync(path.join(SRC_DIR, 'app.ts'), 'utf8');
      const jsCode = transpileTypeScriptToEsm(tsCode, 'app.ts', rewriteLabImports);
      sendResponse(res, 200, 'application/javascript; charset=utf-8', jsCode);
      return;
    }

    if (pathname.startsWith('/engine/')) {
      const fileName = pathname.slice('/engine/'.length);
      if (!ALLOWED_ENGINE_FILES.has(fileName)) {
        sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
        return;
      }
      const tsCode = fs.readFileSync(path.join(ENGINE_DIR, fileName), 'utf8');
      const jsCode = transpileTypeScriptToEsm(tsCode, fileName, rewriteEngineImports);
      sendResponse(res, 200, 'application/javascript; charset=utf-8', jsCode);
      return;
    }

    sendResponse(res, 404, 'text/plain; charset=utf-8', 'Not Found');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    sendResponse(res, 500, 'text/plain; charset=utf-8', message);
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Taamim Adaptive Learning Lab running at http://127.0.0.1:${PORT}`);
});
