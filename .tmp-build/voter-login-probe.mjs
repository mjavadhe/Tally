import { openPage, sleep } from './cdp_lib.mjs';
const page = await openPage('http://localhost/voter/');
await sleep(1200);
const r = await page.eval(`(() => {
  const els = [...document.querySelectorAll('a,button')].filter(e => (e.innerText||'').includes('انتخاب تست رابط کاربری 629504'));
  if (!els.length) return 'NOT_FOUND';
  els[0].click(); return 'CLICKED:' + els[0].tagName;
})()`);
console.log('select election:', r);
await sleep(1800);
console.log('URL:', await page.url());
const body = await page.text('body');
console.log('BODY:', body.slice(0, 900).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('input,button,select,textarea')].map(e => ({tag:e.tagName,type:e.type,id:e.id,placeholder:e.placeholder,text:(e.innerText||'').trim().slice(0,28),aria:e.getAttribute('aria-label')}))`);
console.log(JSON.stringify(ctrls, null, 1));
await page.close();
