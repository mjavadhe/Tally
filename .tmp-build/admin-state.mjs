import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage('http://localhost/admin/elections');
await sleep(1200);
const norms = s => (s||'').replace(/\s+/g,' ').trim();
async function clickCard(text) {
  const r = await page.eval(`(() => {
    const norm = s => (s||'').replace(/\\s+/g,' ').trim();
    const card = document.querySelector('[data-testid="election-card-${id}"]');
    if (!card) return 'NO_CARD';
    const b = [...card.querySelectorAll('button')].find(x => norm(x.innerText) === ${JSON.stringify(text)});
    if (!b) return 'NO_BTN:' + [...card.querySelectorAll('button')].map(x=>norm(x.innerText)).join('/');
    if (b.disabled) return 'DISABLED';
    b.click(); return 'CLICKED';
  })()`);
  return r;
}
async function confirmDialog(text) {
  const r = await page.eval(`(() => {
    const norm = s => (s||'').replace(/\\s+/g,' ').trim();
    const d = document.querySelector('[role="dialog"]');
    if (!d) return 'NO_DIALOG';
    const b = [...d.querySelectorAll('button')].find(x => norm(x.innerText) === ${JSON.stringify(text)});
    if (!b) return 'NO_BTN:' + [...d.querySelectorAll('button')].map(x=>norm(x.innerText)).join('/');
    b.click(); return 'CONFIRMED';
  })()`);
  return r;
}
async function state() {
  return await page.eval(`(async()=>{const r=await fetch('/api/v1/admin/elections/${id}',{credentials:'include'}); const e=await r.json(); return e.state;})()`);
}
console.log('initial state:', await state());
console.log('configure click:', await clickCard('پیکربندی'));
await sleep(600);
console.log('dialog:', (await page.eval(`document.querySelector('[role="dialog"]')?.innerText?.slice(0,160)`)));
console.log('confirm:', await confirmDialog('پیکربندی'));
await sleep(1800);
console.log('state after configure:', await state());
console.log('open click:', await clickCard('باز کردن'));
await sleep(600);
console.log('dialog:', (await page.eval(`document.querySelector('[role="dialog"]')?.innerText?.slice(0,180)`)));
console.log('confirm:', await confirmDialog('باز کردن'));
await sleep(1800);
console.log('state after open:', await state());
const body = await page.text('body');
const cardText = await page.eval(`document.querySelector('[data-testid="election-card-${id}"]')?.innerText`);
console.log('CARD:', (cardText||'').replace(/\n+/g,' | ').slice(0,500));
console.log('exceptions:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
