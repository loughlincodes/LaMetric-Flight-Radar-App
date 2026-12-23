/**
 * LaMetric Flight Tracker
 *
 * Monitors for aircraft flying overhead and sends notifications
 * to your LaMetric Time clock.
 *
 * Usage: npm start
 */

const logger = require('./logger');

// Only one tracker at a time (scheduled task, dashboard and manual runs could clash)
if (logger.anotherInstanceRunning()) {
  console.log('Flight tracker is already running - exiting.');
  process.exit(0);
}

// Keep a rolling log (last N entries) and a status file for the dashboard
logger.install();

const FlightMonitor = require('./flight-monitor');

// Create and start the monitor
const monitor = new FlightMonitor();

// Handle graceful shutdown
process.on('SIGINT', () => {
  monitor.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  monitor.stop();
  process.exit(0);
});

// Start monitoring
monitor.start();
