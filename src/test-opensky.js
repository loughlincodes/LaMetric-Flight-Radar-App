/**
 * Test OpenSky API connectivity
 * Run: npm run test-opensky
 *
 * Uses the same credentials as the tracker (OAuth2 client from .env when set),
 * so a pass here means the tracker can reach OpenSky too. Without credentials
 * it falls back to the anonymous tier, which has a very small daily allowance
 * and is often rate limited.
 */

const { execSync } = require('child_process');
const config = require('./config');
const OpenSkyClient = require('./opensky-client');

async function main() {
  const client = new OpenSkyClient();
  const curlCmd = client.getCurlCmd();

  console.log('\n🧪 Testing OpenSky API');
  console.log('======================\n');
  console.log(`Home: ${config.home.latitude}, ${config.home.longitude}`);
  console.log(`Radius: ${config.tracking.radiusMiles} miles`);
  console.log(`Auth: ${client.hasAuth ? `OAuth2 client (${client.clientId})` : 'anonymous (limited credits)'}\n`);

  const bbox = client.calculateBoundingBox(
    config.home.latitude,
    config.home.longitude,
    config.tracking.radiusMiles
  );
  console.log('Bounding box:');
  console.log(`  Lat: ${bbox.lamin.toFixed(4)} to ${bbox.lamax.toFixed(4)}`);
  console.log(`  Lon: ${bbox.lomin.toFixed(4)} to ${bbox.lomax.toFixed(4)}\n`);

  // Same login the tracker uses
  let authHeader = '';
  if (client.hasAuth) {
    const token = await client.getAccessToken();
    if (!token) {
      console.log('❌ Could not get an OAuth2 token.');
      console.log('   Check OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET in .env.');
      return;
    }
    authHeader = ` -H "Authorization: Bearer ${token}"`;
  }

  const url = `${client.baseUrl}/states/all?lamin=${bbox.lamin}&lamax=${bbox.lamax}&lomin=${bbox.lomin}&lomax=${bbox.lomax}`;
  console.log('📡 Making request...\n');

  try {
    // -i includes the response headers so we can show the remaining credits
    const cmd = `${curlCmd} -s -i${authHeader} "${url}"`;
    const raw = execSync(cmd, { timeout: 30000, encoding: 'utf8', shell: true, windowsHide: true });

    const split = raw.search(/\r?\n\r?\n/);
    const head = split === -1 ? raw : raw.slice(0, split);
    const body = split === -1 ? '' : raw.slice(split).trim();
    const httpCode = (head.match(/^HTTP\/[\d.]+\s+(\d{3})/m) || [])[1] || 'unknown';
    const remaining = (head.match(/^x-rate-limit-remaining:\s*(\S+)/im) || [])[1];

    console.log(`HTTP Status: ${httpCode}`);
    if (remaining !== undefined) console.log(`API credits remaining: ${remaining}`);
    console.log(`Response length: ${body.length} bytes\n`);

    if (httpCode === '200') {
      try {
        const data = JSON.parse(body);
        console.log(`✅ Success! Time: ${data.time}`);
        console.log(`   Aircraft in bounding box: ${data.states ? data.states.length : 0}`);

        if (data.states && data.states.length > 0) {
          console.log('\n   First 5 aircraft:');
          data.states.slice(0, 5).forEach((s, i) => {
            const callsign = (s[1] || '').trim() || s[0];
            const alt = s[7] ? Math.round(s[7] * 3.28084) : 'ground';
            console.log(`   ${i + 1}. ${callsign} - ${alt} ft`);
          });
        }
      } catch (parseError) {
        console.log('❌ Failed to parse JSON:');
        console.log(`   ${body.substring(0, 200)}`);
      }
    } else if (httpCode === '429') {
      console.log('❌ Rate limited (429 Too Many Requests)');
      if (client.hasAuth) {
        console.log('   Your OAuth2 credits may be used up for today. Wait and try again.');
      } else {
        console.log('   Anonymous access has a very small allowance. Add OPENSKY_CLIENT_ID and');
        console.log('   OPENSKY_CLIENT_SECRET to .env for a much larger one.');
      }
      console.log(`   Response: ${body.substring(0, 100)}`);
    } else if (httpCode === '401' || httpCode === '403') {
      console.log(`❌ Not authorised (${httpCode}). Check your OpenSky client ID and secret.`);
      console.log(`   Response: ${body.substring(0, 200)}`);
    } else {
      console.log('❌ Unexpected response:');
      console.log(`   ${body.substring(0, 200)}`);
    }
  } catch (error) {
    console.log('❌ Request failed:');
    console.log(`   ${error.message}`);
  }
}

main();
