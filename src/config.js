const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

module.exports = {
  // LaMetric Device Configuration
  lametric: {
    deviceIp: process.env.LAMETRIC_DEVICE_IP || '192.168.178.157',
    apiKey: process.env.LAMETRIC_API_KEY,
    // info = hidden while the clock's screensaver is active; warning/critical show through it
    priority: ['info', 'warning', 'critical'].includes(process.env.LAMETRIC_PRIORITY)
      ? process.env.LAMETRIC_PRIORITY
      : 'warning',
  },

  // Home location for flight tracking
  home: {
    latitude: parseFloat(process.env.HOME_LATITUDE) || 53.313912009645804,
    longitude: parseFloat(process.env.HOME_LONGITUDE) || -6.287110040207438,
  },

  // Tracking configuration
  tracking: {
    radiusMiles: parseFloat(process.env.RADIUS_MILES) || 10,
    pollIntervalSeconds: parseInt(process.env.POLL_INTERVAL_SECONDS) || 60,
    notificationCooldownMinutes: parseInt(process.env.COOLDOWN_MINUTES) || 5,
    // Fetch aircraft type/model (uses extra API credits per aircraft)
    fetchMetadata: process.env.FETCH_AIRCRAFT_METADATA === 'true',
  },

  // Rolling log: how many entries (poll cycles) to keep
  logging: {
    maxEntries: parseInt(process.env.LOG_MAX_ENTRIES) || 250,
  },

  // Local status dashboard
  dashboard: {
    port: parseInt(process.env.DASHBOARD_PORT) || 3939,
  },

  // OpenSky API Configuration
  opensky: {
    baseUrl: 'https://opensky-network.org/api',
    tokenUrl: 'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
    // OAuth2 client credentials (10x more API credits)
    clientId: process.env.OPENSKY_CLIENT_ID || null,
    clientSecret: process.env.OPENSKY_CLIENT_SECRET || null,
  },
};
