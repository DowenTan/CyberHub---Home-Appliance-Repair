import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectDir = path.resolve(__dirname, '..');

// Find valid Python binary (handle Miniconda and system PATH)
function getPythonCommand() {
  const projectPython = path.join(projectDir, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (existsSync(projectPython)) return projectPython;
  const minicondaWin = path.join(process.env.USERPROFILE || 'C:\\Users\\User', 'miniconda3', 'python.exe');
  if (process.platform === 'win32' && existsSync(minicondaWin)) {
    return minicondaWin;
  }
  return 'python';
}

function isPortOpen(host, port, endpoint = '/') {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: endpoint, timeout: 1500 }, (res) => {
      resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startOllama() {
  const isRunning = await isPortOpen('127.0.0.1', 11434, '/api/tags');
  if (isRunning) {
    console.log('\x1b[32m%s\x1b[0m', '✔ [Ollama] Already active on http://localhost:11434');
    return null;
  }

  console.log('\x1b[36m%s\x1b[0m', '⚡ [Ollama] Starting Ollama server (ollama serve)...');
  const proc = spawn('ollama', ['serve'], {
    shell: true,
    stdio: 'ignore',
    detached: true,
  });
  proc.unref();

  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isPortOpen('127.0.0.1', 11434, '/api/tags')) {
      console.log('\x1b[32m%s\x1b[0m', '✔ [Ollama] Started successfully on http://localhost:11434');
      break;
    }
  }
  return proc;
}

async function startUvicorn() {
  const isRunning = await isPortOpen('127.0.0.1', 8000, '/docs');
  if (isRunning) {
    console.log('\x1b[32m%s\x1b[0m', '✔ [Uvicorn] FastAPI backend is already active on http://localhost:8000');
    return null;
  }

  const bindHost = process.env.DEV_HOST || '127.0.0.1';
  console.log('\x1b[36m%s\x1b[0m', `⚡ [Uvicorn] Starting FastAPI backend on http://${bindHost}:8000 (bind: ${bindHost})...`);
  const pythonBin = getPythonCommand();
  const proc = spawn(pythonBin, ['-m', 'uvicorn', 'main:app', '--host', bindHost, '--port', '8000', '--reload'], {
    cwd: projectDir,
    windowsHide: true,
    stdio: 'inherit',
  });
  return proc;
}

async function main() {
  console.log('\x1b[35m%s\x1b[0m', '🚀 CyberHub Dev Environment Initializing (Ollama + FastAPI + Vite)...');

  try {
    await startOllama();
  } catch {
    console.warn('\x1b[33m%s\x1b[0m', '⚠ [Ollama] Notice: Could not start Ollama. Copilot will run with built-in client engine.');
  }

  let uvicornProc = null;
  try {
    uvicornProc = await startUvicorn();
  } catch {
    console.warn('\x1b[33m%s\x1b[0m', '⚠ [Uvicorn] Notice: Could not auto-launch uvicorn in current shell.');
  }

  console.log('\x1b[36m%s\x1b[0m', '⚡ [Vite] Starting Client Dev Server...');
  const viteProc = spawn('npx', ['vite'], {
    cwd: __dirname,
    shell: true,
    stdio: 'inherit',
  });

  const cleanup = () => {
    if (uvicornProc && !uvicornProc.killed) {
      try { process.kill(uvicornProc.pid); } catch {}
    }
    if (viteProc && !viteProc.killed) {
      try { process.kill(viteProc.pid); } catch {}
    }
    process.exit();
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
  process.on('exit', cleanup);
}

main();
