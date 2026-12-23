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
