/**
 * Rolling logger + status file
 *
 * - Mirrors console output into a small rolling log that keeps only the last
 *   N "entries" (one entry = one poll cycle, plus an initial startup entry).
 * - Writes logs/status.json (heartbeat, last poll, counters) so the dashboard
 *   can tell whether the tracker is alive.
 *
 * Files are written to <repo>/logs/ (gitignored).
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');

const DIR = path.resolve(__dirname, '../logs');
const LOG_FILE = path.join(DIR, 'flight-tracker.log');
const ENTRIES_FILE = path.join(DIR, 'entries.json');
const STATUS_FILE = path.join(DIR, 'status.json');

const MAX_ENTRIES = config.logging.maxEntries;
const HEARTBEAT_MS = 15000;
const STALE_MS = 3 * 60 * 1000; // heartbeat older than this = not running

let entries = [];
let current = null;
let status = { pid: process.pid, running: true };
let installed = false;
let writeTimer = null;
let heartbeatTimer = null;

function ensureDir() {
  fs.mkdirSync(DIR, { recursive: true });
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function newEntry(label) {
  current = { time: new Date().toISOString(), label, lines: [] };
  entries.push(current);
  if (entries.length > MAX_ENTRIES) {
    entries = entries.slice(entries.length - MAX_ENTRIES);
  }
  return current;
}

function renderText() {
  return entries
    .map((e) => {
      const head = `[${stamp(new Date(e.time))}] ${e.label}`;
      const body = e.lines.map((l) => `    ${l}`).join('\n');
      return body ? `${head}\n${body}` : head;
    })
    .join('\n\n') + '\n';
}

function flushNow() {
  writeTimer = null;
  try {
    ensureDir();
    fs.writeFileSync(ENTRIES_FILE, JSON.stringify(entries));
    fs.writeFileSync(LOG_FILE, renderText(), 'utf8');
  } catch (err) {
    // Never let logging crash the tracker
  }
}

function scheduleFlush() {
  if (!writeTimer) writeTimer = setTimeout(flushNow, 200);
}

function writeStatus() {
  try {
    ensureDir();
    status.heartbeat = new Date().toISOString();
    fs.writeFileSync(STATUS_FILE, JSON.stringify(status));
  } catch (err) {
    // ignore
  }
}

function addLine(args) {
  const text = args
    .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : JSON.stringify(a)))
    .join(' ');
  if (!current) newEntry('Startup');
  for (const line of text.split('\n')) {
    if (line.trim() !== '') current.lines.push(line);
  }
  scheduleFlush();
}

/** Start a new log entry (call at the start of each poll). */
function beginEntry(label = 'Poll') {
  newEntry(label);
  scheduleFlush();
}

/** Attach structured results (e.g. { found, count }) to the current entry. */
function setEntryResult(patch) {
  if (!current) newEntry('Startup');
  Object.assign(current, patch);
  scheduleFlush();
}

/** Merge fields into status.json. */
function setStatus(patch) {
  Object.assign(status, patch);
  writeStatus();
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

/** Read status.json and decide whether a tracker is genuinely running. */
function readStatus() {
  let s = null;
  try {
    s = JSON.parse(fs.readFileSync(STATUS_FILE, 'utf8'));
  } catch (err) {
    return { running: false, status: null };
  }
  const age = s.heartbeat ? Date.now() - new Date(s.heartbeat).getTime() : Infinity;
  const running = s.running !== false && isPidAlive(s.pid) && age < STALE_MS;
  return { running, status: s, heartbeatAgeMs: age };
}

/** Returns true if another tracker instance is already running. */
function anotherInstanceRunning() {
  const { running, status: s } = readStatus();
  return running && s && s.pid !== process.pid;
}

function readEntries() {
  try {
    return JSON.parse(fs.readFileSync(ENTRIES_FILE, 'utf8'));
  } catch (err) {
    return [];
  }
}

/** Patch console.log/error/warn and start the heartbeat. */
function install() {
  if (installed) return;
  installed = true;
  ensureDir();

  for (const method of ['log', 'error', 'warn']) {
    const original = console[method].bind(console);
    console[method] = (...args) => {
      addLine(args);
      try { original(...args); } catch (err) { /* stdout may be closed */ }
    };
  }

  status = {
    pid: process.pid,
    running: true,
    startedAt: new Date().toISOString(),
    radiusMiles: config.tracking.radiusMiles,
    pollIntervalSeconds: config.tracking.pollIntervalSeconds,
    notificationsSent: 0,
  };
  // Keep history across restarts
  entries = readEntries().slice(-MAX_ENTRIES);
  newEntry('Startup');
  writeStatus();
  flushNow();

  heartbeatTimer = setInterval(writeStatus, HEARTBEAT_MS);

  const shutdown = () => {
    clearInterval(heartbeatTimer);
    status.running = false;
    status.stoppedAt = new Date().toISOString();
    writeStatus();
    flushNow();
  };
  process.on('exit', shutdown);
  process.on('uncaughtException', (err) => {
    addLine([`💥 Uncaught exception: ${err.stack || err.message}`]);
    flushNow();
    process.exit(1);
  });
  process.on('unhandledRejection', (err) => {
    addLine([`💥 Unhandled rejection: ${err && err.stack ? err.stack : err}`]);
  });
}

module.exports = {
  install,
  beginEntry,
  setEntryResult,
  setStatus,
  readStatus,
  readEntries,
  anotherInstanceRunning,
  getStatus: () => status,
  paths: { DIR, LOG_FILE, ENTRIES_FILE, STATUS_FILE },
};
