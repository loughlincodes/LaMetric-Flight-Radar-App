/**
 * Flight Tracker Dashboard
 *
 * Small local web app: shows whether the tracker is running, its latest
 * status, and the rolling log. Has Start / Stop / Restart buttons.
 *
 * Usage: npm run dashboard   ->   http://localhost:3939
 *
 * Bound to 127.0.0.1 only (not reachable from other machines).
 */

const path = require('path');
const { spawn } = require('child_process');
const express = require('express');
const config = require('./config');
const logger = require('./logger');

const PORT = config.dashboard.port;
const HOST = '127.0.0.1';
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const app = express();
app.disable('x-powered-by');

// Reject requests whose Host header isn't local (blocks DNS-rebinding)
app.use((req, res, next) => {
  if (!ALLOWED_HOSTS.has(req.headers.host)) {
    return res.status(403).send('Forbidden');
  }
  next();
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

app.get('/api/state', (req, res) => {
  const { running, status, heartbeatAgeMs } = logger.readStatus();
  res.set('Cache-Control', 'no-store');
  res.json({
    running,
    status,
    heartbeatAgeMs: Number.isFinite(heartbeatAgeMs) ? heartbeatAgeMs : null,
    maxEntries: config.logging.maxEntries,
    entries: logger.readEntries(),
    now: new Date().toISOString(),
  });
});

function startTracker() {
  const child = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    cwd: path.resolve(__dirname, '..'),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

function stopTracker() {
  const { running, status } = logger.readStatus();
  if (running && status && status.pid) {
    process.kill(status.pid);
    return true;
  }
  return false;
}

// Control actions. Require a custom header so a random web page can't trigger them.
app.post('/api/control/:action', (req, res) => {
  if (req.headers['x-dashboard'] !== '1') {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }

  const { running } = logger.readStatus();
  const action = req.params.action;

  try {
    if (action === 'start') {
      if (running) return res.json({ ok: true, message: 'Already running' });
      startTracker();
      return res.json({ ok: true, message: 'Starting…' });
    }
    if (action === 'stop') {
      const stopped = stopTracker();
      return res.json({ ok: true, message: stopped ? 'Stopped' : 'Not running' });
    }
    if (action === 'restart') {
      stopTracker();
      setTimeout(startTracker, 1500);
      return res.json({ ok: true, message: 'Restarting…' });
    }
    return res.status(404).json({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Test buttons -------------------------------------------------------
// Each runs one of the existing test scripts and returns its output.
const TESTS = {
  push: ['test-push.js'],                      // npm run test-push
  flight: ['test-push.js', '--flight-data'],   // npm run test-flight
  opensky: ['test-opensky.js'],                // npm run test-opensky
};
const TEST_TIMEOUT_MS = 30000;
const MAX_OUTPUT = 20000;
const runningTests = new Set();

// Scripts may print secrets (test-push prints part of the API key): mask them.
function redact(text) {
  const secrets = [config.lametric.apiKey, config.opensky.clientSecret]
    .filter((s) => s && s.length >= 8);
  for (const s of secrets) {
    text = text.split(s).join('••••');
    text = text.split(s.substring(0, 20)).join('••••');
  }
  return text;
}

app.post('/api/test/:name', (req, res) => {
  if (req.headers['x-dashboard'] !== '1') {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }
  const args = TESTS[req.params.name];
  if (!args) return res.status(404).json({ ok: false, error: 'Unknown test' });
  if (runningTests.has(req.params.name)) {
    return res.status(409).json({ ok: false, error: 'That test is already running' });
  }

  runningTests.add(req.params.name);
  let output = '';
  let timedOut = false;
  const child = spawn(process.execPath, args.map((a, i) => (i === 0 ? path.join(__dirname, a) : a)), {
    cwd: path.resolve(__dirname, '..'),
    windowsHide: true,
  });
  const append = (d) => { if (output.length < MAX_OUTPUT) output += d.toString('utf8'); };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const timer = setTimeout(() => { timedOut = true; child.kill(); }, TEST_TIMEOUT_MS);

  child.on('close', (code) => {
    clearTimeout(timer);
    runningTests.delete(req.params.name);
    if (timedOut) output += '\n⏱️ Timed out after 30s';
    // The scripts often exit 0 even on failure, so also treat a ❌ line as failure
    const ok = code === 0 && !timedOut && !output.includes('❌');
    res.json({ ok, exitCode: code, output: redact(output) });
  });
  child.on('error', (err) => {
    clearTimeout(timer);
    runningTests.delete(req.params.name);
    res.status(500).json({ ok: false, error: err.message });
  });
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Dashboard running at http://localhost:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Dashboard already running on port ${PORT} - exiting.`);
    process.exit(0);
  }
  throw err;
});
