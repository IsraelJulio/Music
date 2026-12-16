// Drives the debug APK on an emulator and checks what a browser cannot: the real
// library, background playback, the lock screen and the native video.
// Runs in .github/workflows/smoke.yml. Screenshots go to smoke-output/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const APP = 'com.israeljulio.music.dev';
const OUT = 'smoke-output';
mkdirSync(OUT, { recursive: true });

const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const shell = command => adb('shell', command);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const failures = [];

function check(name, passed, detail = '') {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name} ${detail}`);
  if (!passed) failures.push(name);
}

function screenshot(name) {
  writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 }));
}

/** What Android's lock screen and headset buttons see. */
function session() {
  const dump = shell('dumpsys media_session');
  const own = dump.slice(dump.indexOf(`package=${APP}`));
  const state = own.match(/state=PlaybackState \{state=(?:([A-Z_]+)\()?(\d+)/);
  return { playing: dump.includes(`package=${APP}`) && state?.[2] === '3', title: own.match(/description=([^,\n]*)/)?.[1] ?? '' };
}

class Page {
  static async connect() {
    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const pid = shell(`pidof ${APP}`).trim();
        adb('forward', 'tcp:9222', `localabstract:webview_devtools_remote_${pid}`);
        const [target] = await (await fetch('http://127.0.0.1:9222/json')).json();
        const socket = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
        return new Page(socket);
      } catch { await sleep(1000); }
    }
    throw new Error('The WebView never answered.');
  }

  constructor(socket) {
    this.socket = socket;
    this.id = 0;
    this.pending = new Map();
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      this.pending.get(message.id)?.(message.result);
      this.pending.delete(message.id);
    };
  }

  async eval(expression) {
    const id = ++this.id;
    const result = await new Promise(resolve => {
      this.pending.set(id, resolve);
      this.socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
    });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }

  async until(expression, ms = 20_000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
      // The page may still be loading, and then the expression throws.
      const value = await this.eval(expression).catch(() => null);
      if (value) return value;
    }
    return null;
  }

  async click(selector, text = '') {
    const find = `[...document.querySelectorAll(${JSON.stringify(selector)})].filter(e => e.offsetParent && e.textContent.includes(${JSON.stringify(text)})).at(-1)`;
    if (!await this.until(`!!${find}`)) throw new Error(`Not on screen: ${selector} ${text}`);
    await this.eval(`${find}.click()`);
    await sleep(700);
  }

  state() { return this.eval('Capacitor.Plugins.Music.getState()'); }
}

async function open() {
  shell(`am start -n ${APP}/com.israeljulio.music.MainActivity`);
  return Page.connect();
}

async function run() {
  shell('settings put system screen_off_timeout 1800000');
  shell('locksettings set-disabled false');
  // Android's one-time "Viewing full screen" notice would take the back button.
  shell('settings put secure immersive_mode_confirmations confirmed');
  shell('logcat -c');
  let page = await open();

  await page.until('document.querySelector("app-welcome button")');
  await sleep(10_000);
  screenshot('00-welcome');
  await page.eval('document.querySelector("app-welcome button").click()');
  await sleep(8000);
  screenshot('00-permission');
  for (const name of ['READ_MEDIA_AUDIO', 'READ_MEDIA_VIDEO']) shell(`pm grant ${APP} android.permission.${name}`);
  shell('input keyevent KEYCODE_BACK');
  check('access opens the app', !!await page.until('document.querySelector("app-home .hero")'));

  const library = await page.until('Capacitor.Plugins.Music.getLibrary().then(r => r.tracks.length >= 7 ? r.tracks : null)');
  check('library finds songs and videos', library?.some(t => t.kind === 'audio') && library.some(t => t.kind === 'video'), JSON.stringify(library?.map(t => [t.id, t.title, t.artist, t.album, t.width, t.height])));
  const rotated = library?.find(t => t.title === 'Clip rotated');
  check('rotated video is portrait', rotated?.width < rotated?.height, JSON.stringify(rotated));
  const art = await page.eval(`fetch('/_art_/${library.find(t => t.kind === 'video').id}?s=200').then(r => r.status + ' ' + r.headers.get('content-type'))`);
  check('video artwork', art === '200 image/jpeg', art);
  await sleep(1500);
  screenshot('01-home');

  await page.click('app-tab-bar button', 'Library');
  await page.click('app-library .row', 'My Favorites');
  await sleep(1500);
  shell('input keyevent KEYCODE_BACK');
  await sleep(2000);
  const path = await page.eval('location.pathname');
  check('back returns to the previous page', path === '/library', path);
  await page.click('.chips button', 'Songs');
  await sleep(1500);
  screenshot('02-songs');
  await page.click('app-track-list .main', 'Song 1');
  await sleep(2500);
  let now = session();
  check('song plays and reaches the system', now.playing && now.title.includes('Song 1'), JSON.stringify(now));
  await page.click('app-mini-player .open');
  await sleep(2500);
  screenshot('03-now-playing');

  const before = (await page.state()).positionMs;
  shell('input keyevent KEYCODE_HOME');
  await sleep(6000);
  now = session();
  check('keeps playing in the background', now.playing, JSON.stringify(now));
  shell('cmd statusbar expand-notifications');
  await sleep(2000);
  screenshot('04-notification');
  shell('cmd statusbar collapse');

  shell('input keyevent KEYCODE_SLEEP');
  await sleep(6000);
  now = session();
  check('keeps playing with the screen off', now.playing, JSON.stringify(now));
  shell('input keyevent KEYCODE_WAKEUP');
  await sleep(2500);
  screenshot('05-lock-screen');
  shell('cmd media_session dispatch next');
  await sleep(2500);
  now = session();
  check('changes song from the lock screen', now.playing && !now.title.includes('Song 1'), JSON.stringify(now));
  screenshot('06-lock-screen-next');
  shell('cmd media_session dispatch pause');
  await sleep(1500);
  check('pauses from the lock screen', !session().playing);
  shell('cmd media_session dispatch play');
  await sleep(1500);
  check('resumes from the lock screen', session().playing);
  shell('wm dismiss-keyguard');
  await sleep(1500);

  page = await open();
  check('position moved while away', before > 0);
  await page.click('app-now-playing button[aria-label="Close"]');
  await page.click('.chips button', 'Videos');
  await page.click('app-track-list .main', 'Clip wide');
  await sleep(3500);
  screenshot('07-video');
  now = await page.state();
  check('video plays', now.playing && now.id.startsWith('v'), JSON.stringify(now));
  await page.click('app-now-playing .extras .pill', 'Audio only');
  await sleep(1500);
  screenshot('08-audio-only');
  const audioOnly = await page.state();
  check('audio only keeps the sound', audioOnly.playing && !audioOnly.videoEnabled && audioOnly.positionMs > now.positionMs, JSON.stringify(audioOnly));
  await page.click('app-now-playing .extras .pill', 'Show video');
  await sleep(2000);
  screenshot('09-video-again');
  await page.click('app-now-playing button[aria-label="Options"]');
  const covered = (await page.state()).positionMs;
  await sleep(6000);
  screenshot('10-menu-over-video');
  const uncovered = (await page.state()).positionMs;
  check('video keeps its pace under a menu', Math.abs(uncovered - covered - 6000) < 1500, `${uncovered - covered} ms in 6 s`);
  shell('input keyevent KEYCODE_BACK');
  await sleep(1200);
  screenshot('10b-menu-closed');
  shell('input swipe 540 900 540 1080 300');
  await sleep(2000);
  screenshot('10c-after-short-drag');
  await page.click('app-now-playing button[aria-label="Full screen"]');
  await sleep(3500);
  screenshot('11-fullscreen');
  const landscape = await page.eval('innerWidth > innerHeight');
  shell('input keyevent KEYCODE_BACK');
  await sleep(3000);
  screenshot('12-after-fullscreen');
  check('full screen turns and back leaves only it', landscape && await page.eval('innerWidth < innerHeight && !!document.querySelector("app-now-playing.open")'));

  shell('input keyevent KEYCODE_SLEEP');
  await sleep(5000);
  now = session();
  check('video continues as audio with the screen off', now.playing && now.title.includes('Clip'), JSON.stringify(now));
  shell('input keyevent KEYCODE_WAKEUP');
  shell('wm dismiss-keyguard');
  await sleep(1500);
  page = await open();
  await sleep(2500);
  screenshot('13-video-after-unlock');

  await page.click('app-now-playing button[aria-label="Favorite"]');
  await page.click('app-now-playing button[aria-label="Close"]');
  shell('input keyevent KEYCODE_HOME');
  await sleep(1000);
  const task = shell('dumpsys activity activities').match(new RegExp(`#(\\d+)[^\\n]*${APP.replaceAll('.', '\\.')}`))?.[1];
  shell(`am stack remove ${task}`);
  await sleep(3000);
  now = session();
  check('keeps playing after the app is swiped away', now.playing, `task ${task} ${JSON.stringify(now)}`);
  page = await open();
  now = await page.until('Capacitor.Plugins.Music.getState().then(s => s.id && s.playing ? s : null)');
  check('reopens on what is playing', !!now);

  await page.eval('Capacitor.Plugins.Music.pause()');
  await sleep(1500);
  const saved = await page.state();
  shell(`am force-stop ${APP}`);
  page = await open();
  const restored = await page.until('Capacitor.Plugins.Music.getState().then(s => s.id ? s : null)');
  check('restores the last session paused', restored && restored.id === saved.id && !restored.playing && Math.abs(restored.positionMs - saved.positionMs) < 1500, JSON.stringify({ saved, restored }));
  await page.click('app-tab-bar button', 'Library');
  await page.click('.chips button', 'Playlists');
  check('favorite survives a restart', !!await page.until('document.querySelector("app-library .row")?.textContent.includes("1 video")'));
  screenshot('14-restored');
}

try { await run(); }
catch (error) { check('script', false, error.stack); screenshot('99-failure'); }

const log = adb('logcat', '-d');
writeFileSync(`${OUT}/logcat.txt`, log);
// Capacitor sets the safe area once before the page exists, and again when it does.
const errors = (log.match(/E Capacitor\/Console.*/g) ?? []).filter(line => !line.includes('safe area'));
const crash = log.match(/FATAL EXCEPTION[\s\S]{0,1500}/)?.[0];
check('no crash', !crash, crash);
check('no console errors', !errors.length, errors.slice(0, 5).join('\n'));
console.log(failures.length ? `\n${failures.length} FAILED: ${failures.join(', ')}` : '\nAll passed.');
process.exit(failures.length ? 1 : 0);
