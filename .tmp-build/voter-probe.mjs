import { openPage, sleep } from './cdp_lib.mjs';
const page = await openPage('http://localhost/voter/');
await sleep(1500);
console.log('URL:', await page.url());
const body = await page.text('body');
console.log('BODY:', body.slice(0, 800).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('input,button,select,textarea')].map(e => ({tag:e.tagName,type:e.type,id:e.id,placeholder:e.placeholder,text:(e.innerText||'').trim().slice(0,28),aria:e.getAttribute('aria-label')}))`);
console.log(JSON.stringify(ctrls, null, 1));
await page.close();
