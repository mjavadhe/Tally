import { openPage, sleep } from './cdp_lib.mjs';
const page = await openPage('http://localhost/voter/ui-e2e-629504/otp');
await sleep(1200);
let body = await page.text('body');
let m = body.match(/کد تایید آزمایشی\s*([0-9\u06F0-\u06F9]{6})/);
if (!m) {
  // no dev code after reload: go back to login and request a fresh one
  await page.navigate('http://localhost/voter/ui-e2e-629504/login');
  await sleep(800);
  const phoneSel = await page.eval(`(() => { const i = [...document.querySelectorAll('input')].find(x => x.type === 'tel' || x.id.includes('موبایل')); return i ? '#' + CSS.escape(i.id) : null; })()`);
  await page.setInput(phoneSel, '09991000001');
  await page.clickText('button', 'ورود با کد یک‌بار مصرف');
  await page.waitFor('location.pathname.includes("/otp")', 10000, 'otp page');
  await sleep(800);
  body = await page.text('body');
  m = body.match(/کد تایید آزمایشی\s*([0-9\u06F0-\u06F9]{6})/);
}
const code = m[1].replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
console.log('dev code:', code);
const pasted = await page.eval(`(() => {
  const el = document.querySelector('input[aria-label^="کد تایید رقم"]');
  if (!el) return 'NO_INPUT';
  el.focus();
  const dt = new DataTransfer();
  dt.setData('text/plain', ${JSON.stringify(code)});
  const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  el.dispatchEvent(ev);
  return 'PASTED';
})()`);
console.log('paste:', pasted);
await sleep(3000);
console.log('URL after OTP:', await page.url());
const body2 = await page.text('body');
console.log('BODY:', body2.slice(0, 1600).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('input,button,select,textarea,[role=checkbox]')].map(e => ({tag:e.tagName,type:e.type,id:e.id,placeholder:e.placeholder,text:(e.innerText||'').trim().slice(0,28),aria:e.getAttribute('aria-label'),disabled:e.disabled,role:e.getAttribute('role')}))`);
console.log(JSON.stringify(ctrls, null, 1));
const exc = page.events.filter(e => e.method === 'Runtime.exceptionThrown');
console.log('exceptions:', exc.length);
for (const e of exc.slice(0,3)) console.log('EXC:', e.params.exceptionDetails?.exception?.description?.slice(0,200));
await page.close();
