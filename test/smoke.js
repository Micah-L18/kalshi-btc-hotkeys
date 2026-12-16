// Smoke test: starts the real app twice against a throwaway data folder and checks that it stays up,
// that a saved private key is repaired, encrypted with the OS key store and read back on the next start.
// Uses a freshly generated key and Kalshi's demo host; no real account is involved. Run with: npm test
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const electron = require('electron'); // path to the Electron binary
const root = path.join(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kalshi-hotkeys-smoke-'));
const cfgFile = path.join(dir, 'config.json');
const RUN_MS = 15000;

function fail(msg) { console.error('FAIL: ' + msg); process.exitCode = 1; }

function run(label) {
  return new Promise(resolve => {
    // SMOKE_EXE=path tests a packaged build (the .exe) instead of the source folder.
    const exe = process.env.SMOKE_EXE;
    const args = (exe ? [] : ['.']).concat('--user-data-dir=' + dir);
    if (process.platform === 'linux' && process.env.CI) args.push('--no-sandbox');
    const child = spawn(exe || electron, args, { cwd: root, env: Object.assign({}, process.env, { ELECTRON_ENABLE_LOGGING: '1' }) });
    let out = '', exited = null;
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    child.on('exit', code => { exited = code; });
    setTimeout(() => {
      const early = exited !== null;
      if (!early) {
        if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
        else child.kill('SIGKILL');
      }
      console.log('--- ' + label + ' output ---\n' + out.trim() + '\n---');
      if (early) fail(label + ': the app exited on its own with code ' + exited + ' before ' + RUN_MS / 1000 + 's');
      if (/Uncaught|SyntaxError|ReferenceError|Cannot find module/.test(out)) fail(label + ': error in the output above');
      setTimeout(() => resolve(out), 1500);
    }, RUN_MS);
  });
}

(async () => {
  const pem = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs1', format: 'pem' });
  // Saved the way a bad paste leaves it: Windows line endings turned into literal \r\n, not encrypted.
  const mangled = pem.trim().replace(/\n/g, '\\r\\n');
  fs.writeFileSync(cfgFile, JSON.stringify({ keyId: 'smoke-test', privateKey: mangled, env: 'demo', enc: false }));

  const first = await run('first start');
  if (!first.includes('[key] loaded rsa key, formatting repaired and re-saved')) fail('first start: the mangled key was not repaired');
  const saved = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  console.log('config after first start: enc=' + saved.enc + ', env=' + saved.env);
  if (process.platform === 'win32' || process.platform === 'darwin') {
    if (saved.enc !== true) fail('the private key was not encrypted with the OS key store');
    if (/PRIVATE KEY/.test(saved.privateKey)) fail('the private key is still readable in config.json');
  }

  const second = await run('second start');
  if (!second.includes('[key] loaded rsa key, already fine')) fail('second start: the saved key did not load back');

  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* files still held; temp folder, left behind */ }
  console.log(process.exitCode ? 'SMOKE TEST FAILED' : 'SMOKE TEST PASSED on ' + process.platform);
  process.exit(process.exitCode || 0);
})();
