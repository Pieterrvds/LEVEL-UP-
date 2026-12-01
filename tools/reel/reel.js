// The showcase reel of the app: one take of a 1080 x 1920 "stage" (caption on top, the real app in a phone below),
// recorded with the browser's own screen recording, then put together by ffmpeg (see maak.sh).
// node reel.js <scratch> -> frames/*.jpg and frames.txt
const { chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright');
const { execSync } = require('child_process');
const fs = require('fs'); const S = process.argv[2]; const SUPA = 'https://zdwlihbsmqiggpyensxc.supabase.co';
const FONTS = fs.readFileSync(S + '/gf/fonts-inline.css', 'utf8');
const OUT = S + '/reel/frames'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const sql = (q) => execSync(`psql -h /tmp -p 5433 -U postgres -d lu -Atc "${q.replace(/"/g, '\\"')}"`).toString().trim();
const L = sql(`select id from public.profiles where name='Lien'`);
// the same start for every take: 20 XP under level 7 and one place under Jonas, no check-in this week, no new bookings
sql(`delete from public.checkins where user_id='${L}' and created_at >= '2026-12-01'`);
sql(`delete from public.xp_log where user_id='${L}' and created_at >= '2026-12-01'`);
sql(`delete from public.celebrations where user_id='${L}'`);
sql(`delete from public.bookings where user_id='${L}' and created_at >= '2026-12-01'`);
sql(`update public.profiles set xp=2080, rank_place=2 where id='${L}'`);
sql(`update public.profiles set xp=2090, rank_place=1 where name='Jonas'`);

const PX = 180, PY = 492, K = 720 / 390, FW = 390, FH = 724; // the phone on the stage
const STAGE = `<!doctype html><html lang="nl"><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
  html, body { margin: 0; width: 1080px; height: 1920px; overflow: hidden; background: #0d0f1a; font-family: Inter, system-ui, sans-serif; color: #eef0fa; }
  #bg { position: absolute; inset: 0; background:
    radial-gradient(900px 700px at 12% 6%, rgba(142, 155, 255, 0.30), transparent 62%),
    radial-gradient(900px 800px at 96% 34%, rgba(79, 216, 245, 0.20), transparent 60%),
    radial-gradient(1000px 800px at 40% 104%, rgba(142, 155, 255, 0.22), transparent 62%), #0d0f1a; }
  #cap { position: absolute; left: 70px; right: 70px; top: 196px; height: 270px; text-align: center; display: flex; flex-direction: column; justify-content: center; }
  #cap > div { transition: opacity 0.35s ease, transform 0.35s ease; }
  #cap.out > div { opacity: 0; transform: translateY(14px); }
  #kick { margin: 0 0 14px; font-size: 30px; font-weight: 700; letter-spacing: 0.16em; color: #a3a9c6; }
  #line { margin: 0; font-size: 76px; line-height: 1.08; font-weight: 800; letter-spacing: -0.02em; }
  #line b { font-weight: 800; background: linear-gradient(90deg, #8e9bff, #4fd8f5); -webkit-background-clip: text; background-clip: text; color: transparent; }
  #phone { position: absolute; left: ${PX}px; top: ${PY}px; width: 720px; height: ${Math.round(FH * K)}px; border-radius: 58px; overflow: hidden; background: #0d0f1a;
    box-shadow: 0 0 0 5px rgba(142, 155, 255, 0.38), 0 0 0 14px rgba(13, 15, 26, 0.9), 0 0 0 16px rgba(142, 155, 255, 0.16), 0 50px 120px rgba(0, 0, 0, 0.6), 0 0 160px rgba(110, 130, 255, 0.22);
    transition: opacity 0.4s ease, transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1); }
  #phone.out { opacity: 0; transform: translateY(70px) scale(0.96); }
  #phone iframe { position: absolute; left: 0; top: 0; width: ${FW}px; height: ${FH}px; border: 0; transform: scale(${K}); transform-origin: 0 0; background: #0d0f1a; visibility: hidden; }
  #phone iframe.on { visibility: visible; }
  #phone iframe.off { display: none; }
  #veil { position: absolute; inset: 0; background: #0d0f1a; opacity: 0; pointer-events: none; transition: opacity 0.2s ease; z-index: 2; }
  #phone.dip #veil { opacity: 1; }
  #tap { position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px; border-radius: 50%; background: rgba(255, 255, 255, 0.30); box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.75); opacity: 0; transform: scale(0.3); pointer-events: none; }
  #tap.go { animation: tap 0.62s ease-out; }
  @keyframes tap { 0% { opacity: 0; transform: scale(0.3); } 22% { opacity: 1; transform: scale(0.62); } 55% { opacity: 0.95; transform: scale(0.5); } 100% { opacity: 0; transform: scale(1.15); } }
  .plate { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 80px; opacity: 0; pointer-events: none; transition: opacity 0.45s ease; }
  .plate.on { opacity: 1; }
  .plate > * { opacity: 0; transform: translateY(26px); transition: opacity 0.5s ease, transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .plate.on > * { opacity: 1; transform: none; }
  .plate.on > :nth-child(2) { transition-delay: 0.18s; } .plate.on > :nth-child(3) { transition-delay: 0.36s; } .plate.on > :nth-child(4) { transition-delay: 0.54s; } .plate.on > :nth-child(5) { transition-delay: 0.72s; }
  .logo { width: 250px; height: 250px; border-radius: 56px; box-shadow: 0 0 0 4px rgba(142, 155, 255, 0.4), 0 30px 90px rgba(0, 0, 0, 0.6), 0 0 140px rgba(110, 130, 255, 0.35); background: #000; }
  .word { margin: 54px 0 0; font-size: 128px; font-weight: 800; letter-spacing: -0.03em; line-height: 1; }
  .tag { margin: 34px 0 0; font-size: 62px; font-weight: 700; line-height: 1.18; letter-spacing: -0.01em; }
  .tag b, .big b { background: linear-gradient(90deg, #8e9bff, #4fd8f5); -webkit-background-clip: text; background-clip: text; color: transparent; }
  .where { margin: 40px 0 0; font-size: 36px; font-weight: 600; color: #a3a9c6; letter-spacing: 0.04em; }
  .big { margin: 60px 0 0; font-size: 118px; font-weight: 800; line-height: 1.04; letter-spacing: -0.03em; }
  .pill { margin: 60px 0 0; padding: 30px 58px; border-radius: 999px; font-size: 50px; font-weight: 700; color: #0d0f1a; background: linear-gradient(90deg, #8e9bff, #4fd8f5); box-shadow: 0 20px 60px rgba(90, 120, 255, 0.4); }
  .handle { margin: 44px 0 0; font-size: 48px; font-weight: 700; color: #eef0fa; }
</style></head><body>
  <div id="bg"></div>
  <div id="cap" class="out"><div><p id="kick"></p><h1 id="line"></h1></div></div>
  <div id="phone" class="out">
    <iframe id="fA" src="index.html#foryou"></iframe>
    <iframe id="fB" src="index.html#schedule"></iframe>
    <iframe id="fC" src="index.html#scores"></iframe>
    <div id="veil"></div>
  </div>
  <div id="tap"></div>
  <div class="plate" id="intro">
    <img class="logo" src="img/app/icon-512.png" alt="">
    <p class="word">LEVEL-UP</p>
    <p class="tag">Train. Verdien <b>XP</b>.<br>Level up.</p>
    <p class="where">Personal training · Aalst</p>
  </div>
  <div class="plate" id="outro">
    <img class="logo" src="img/app/icon-512.png" alt="" style="width:190px;height:190px;border-radius:44px">
    <p class="big">Eerste sessie<br><b>gratis</b></p>
    <p class="pill">Boek via de link in bio</p>
    <p class="handle">@levelup.movement</p>
  </div>
</body></html>`;

(async () => {
  const b = await chromium.launch({ args: ['--force-device-scale-factor=1'] });
  const ctx = await b.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, serviceWorkers: 'block', locale: 'nl-BE', timezoneId: 'Europe/Brussels' });
  await ctx.route(/fonts\.googleapis\.com/, r => r.fulfill({ contentType: 'text/css', body: FONTS }));
  await ctx.route(/supabase-js@/, r => r.fulfill({ path: S + '/supabase.min.js', contentType: 'application/javascript' }));
  await ctx.route(/ical\.js@|paypal\.com|formsubmit|google\.com\/maps/, r => r.fulfill({ status: 200, body: '' }));
  await ctx.route(SUPA + '/**', async (route) => { try { const resp = await route.fetch({ url: route.request().url().replace(SUPA, 'http://localhost:9999') }); await route.fulfill({ response: resp }); } catch { } });
  await ctx.addInitScript(() => { try { localStorage.setItem('levelup.lang', 'nl'); localStorage.setItem('levelup.theme', 'midnight'); } catch {} });
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(900);
  await p.evaluate(() => LevelUp.logIn({ email: 'lien@test.be', password: 'test1234' })); await p.waitForTimeout(1500);
  await p.route('**/__stage.html', r => r.fulfill({ contentType: 'text/html', body: STAGE }));
  await p.goto('http://localhost:8765/__stage.html'); await p.waitForTimeout(6000);
  const A = p.frameLocator('#fA'), B = p.frameLocator('#fB'), C = p.frameLocator('#fC');
  const fr = (id) => p.frames().find((f) => f.name() === id || (f.frameElement && false)) ;
  const frames = {}; for (const id of ['fA', 'fB', 'fC']) frames[id] = await (await p.$('#' + id)).contentFrame();
  const wait = (ms) => p.waitForTimeout(ms);
  // change the screen in the phone behind a short dip to dark; the screens that are not in view are not drawn at all
  const show = async (id, before = null) => {
    await p.evaluate(() => document.getElementById('phone').classList.add('dip')); await wait(210);
    await p.evaluate((i) => { document.querySelectorAll('#phone iframe').forEach((f) => { f.classList.toggle('on', f.id === i); f.classList.toggle('off', f.id !== i); }); }, id);
    await wait(120); if (before) await before(); await wait(130);
    await p.evaluate(() => document.getElementById('phone').classList.remove('dip'));
  };
  const caption = async (kick, line) => { await p.evaluate(() => document.getElementById('cap').classList.add('out')); await wait(330); await p.evaluate(([k, l]) => { document.getElementById('kick').textContent = k; document.getElementById('line').innerHTML = l; document.getElementById('cap').classList.remove('out'); }, [kick, line]); };
  const scroll = (id, to, ms, sel = null) => frames[id].evaluate(([to, ms, sel]) => new Promise((res) => { const el = sel ? document.querySelector(sel) : null; const get = () => (el ? el.scrollTop : window.scrollY); const set = (y) => (el ? (el.scrollTop = y) : window.scrollTo({ top: y, behavior: 'instant' })); const from = get(), t0 = performance.now(); const step = (t) => { const k = Math.min(1, (t - t0) / ms); const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; set(from + (to - from) * e); if (k < 1) requestAnimationFrame(step); else res(); }; requestAnimationFrame(step); }), [to, ms, sel]);
  const tap = async (loc, after = 260) => { const box = await loc.boundingBox(); await p.evaluate(([x, y]) => { const t = document.getElementById('tap'); t.style.left = x + 'px'; t.style.top = y + 'px'; t.classList.remove('go'); void t.offsetWidth; t.classList.add('go'); }, [box.x + box.width / 2, box.y + box.height / 2]); await wait(after); await loc.click(); };

  // ---- record
  const cdp = await ctx.newCDPSession(p); const list = []; let n = 0;
  cdp.on('Page.screencastFrame', (f) => { const name = `f${String(n++).padStart(5, '0')}.jpg`; fs.writeFileSync(`${OUT}/${name}`, Buffer.from(f.data, 'base64')); list.push([name, f.metadata.timestamp]); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}); });
  const mark = {}; const at = (name) => { mark[name] = Date.now() / 1000; };
  // before the take: every screen at its start, only the first one drawn
  await p.evaluate(() => document.querySelectorAll('#phone iframe').forEach((f) => { f.classList.toggle('on', f.id === 'fA'); f.classList.toggle('off', f.id !== 'fA'); }));
  await frames.fA.evaluate(() => LevelUp.holdCelebrations('reel', true));
  await wait(800);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
  await wait(250);

  // 0. the opening
  at('intro'); await p.evaluate(() => document.getElementById('intro').classList.add('on')); await wait(2450);
  await p.evaluate(() => document.getElementById('intro').classList.remove('on')); await wait(360);

  // 1. For you
  at('voorjou'); await p.evaluate(() => document.getElementById('phone').classList.remove('out')); await caption('VOOR JOU', 'Jouw training,<br>in <b>één app</b>');
  await wait(1350); await scroll('fA', 470, 1500); await wait(1150);

  // 2. Book: a day, an hour, send
  at('boeken'); await show('fB', () => frames.fB.evaluate(() => window.scrollTo({ top: 150, behavior: 'instant' }))); await caption('BOEKEN', 'Boek je trainer<br>in <b>3 tikken</b>');
  await wait(650);
  await tap(B.locator('.day-pill').nth(5)); await wait(800);
  await tap(B.locator('.time-chip.free').nth(1)); await wait(1150);
  const sh = await frames.fB.evaluate(() => { const d = document.querySelector('dialog[open]'); return d ? d.scrollHeight - d.clientHeight : 0; });
  await scroll('fB', sh, 950, 'dialog[open]'); await wait(250);
  await tap(B.locator('dialog[open] button[type="submit"], dialog[open] .btn-primary').last()); await wait(2000);

  // 3. XP: the weekly check-in takes Lien over level 7 and past Jonas on the high scores
  at('xp'); await show('fA', () => frames.fA.evaluate(() => window.scrollTo({ top: 96, behavior: 'instant' }))); await caption('XP', 'Verdien <b>XP</b> en<br>stijg in level');
  await wait(1000);
  await tap(A.locator('button', { hasText: 'Check in' }).first());
  await wait(2100); // the level and the +25 XP stay in view for a moment; the celebration is held until here
  await frames.fA.evaluate(() => { LevelUp.holdCelebrations('reel', false); LevelUp.celebrateNow(); });
  await frames.fA.waitForSelector('.lu-cel', { state: 'attached', timeout: 8000 }).catch(() => console.log('no celebration'));
  at('feest');
  await frames.fA.waitForSelector('.lu-cel', { state: 'detached', timeout: 14000 }).catch(() => {});
  at('feestEnd');
  await wait(350);

  // 4. High scores (loaded again behind the dip, so Lien's new place is on it)
  at('klassement');
  await p.evaluate(() => document.getElementById('phone').classList.add('dip')); await wait(210);
  await p.evaluate(() => document.querySelectorAll('#phone iframe').forEach((f) => { f.classList.toggle('on', f.id === 'fC'); f.classList.toggle('off', f.id !== 'fC'); }));
  await wait(100); at('laadStart');
  await frames.fC.evaluate(() => location.reload()).catch(() => {}); await wait(600);
  frames.fC = await (await p.$('#fC')).contentFrame();
  await frames.fC.waitForSelector('#hsPodium .hs-pod', { timeout: 10000 }).catch(() => console.log('no podium'));
  await wait(700); at('laadEnd');
  await caption('KLASSEMENT', 'Strijd mee in het<br><b>klassement</b>');
  await p.evaluate(() => document.getElementById('phone').classList.remove('dip'));
  await wait(2000); await scroll('fC', 215, 1200); await wait(1100);

  // 5. the close
  at('outro'); await p.evaluate(() => { document.getElementById('phone').classList.add('out'); document.getElementById('cap').classList.add('out'); }); await wait(350);
  await p.evaluate(() => document.getElementById('outro').classList.add('on')); await wait(3400);
  at('end');
  await cdp.send('Page.stopScreencast'); await wait(200);
  fs.writeFileSync(S + '/reel/take.json', JSON.stringify({ mark, list }));
  const order = Object.entries(mark).sort((a, b) => a[1] - b[1]);
  order.forEach(([name, t], i) => { const to = i + 1 < order.length ? order[i + 1][1] : t; const k = list.filter(([, x]) => x >= t && x < to).length; if (to > t) console.log(name.padEnd(12), (to - t).toFixed(2) + ' s', k + ' frames', (k / (to - t)).toFixed(1) + ' fps'); });
  await b.close();
})();
