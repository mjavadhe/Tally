import { openPage, sleep } from './cdp_lib.mjs';
const page = await openPage('http://localhost/voter/ui-e2e-629504/review');
await sleep(1200);
console.log('submit click:', await page.clickText('button', 'ارسال نهایی رای'));
await sleep(600);
const dialog = await page.eval(`document.querySelector('[role="dialog"]')?.innerText?.slice(0,500)`);
console.log('dialog:', dialog);
if (dialog) {
  const r = await page.eval(`(() => {
    const norm = s => (s||'').replace(/\\s+/g,' ').trim();
    const d = document.querySelector('[role="dialog"]');
    const b = [...d.querySelectorAll('button')].find(x => norm(x.innerText) === 'ارسال نهایی رای' || norm(x.innerText) === 'تأیید و ارسال' || norm(x.innerText) === 'تایید');
    if (!b) return 'NO_BTN:' + [...d.querySelectorAll('button')].map(x=>norm(x.innerText)).join('/');
    b.click(); return 'CONFIRMED:' + norm(b.innerText);
  })()`);
  console.log('confirm:', r);
}
await sleep(2500);
console.log('URL after submit:', await page.url());
const body = await page.text('body');
console.log('SUCCESS BODY:', body.slice(0, 1600).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('input,button,select,textarea,a')].map(e => ({tag:e.tagName,type:e.type,href:e.getAttribute('href'),text:(e.innerText||'').trim().slice(0,50),aria:e.getAttribute('aria-label')})).filter(x=>x.text||x.aria||x.href)`);
console.log(JSON.stringify(ctrls, null, 1));
const ls = await page.eval(`Object.fromEntries(Object.keys(sessionStorage).map(k => [k, sessionStorage.getItem(k)]))`);
console.log('sessionStorage:', JSON.stringify(ls).slice(0, 800));
console.log('exceptions:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
