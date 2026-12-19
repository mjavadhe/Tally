import { openPage, sleep } from './cdp_lib.mjs';
const page = await openPage('http://localhost/voter/ui-e2e-629504/success');
await sleep(1000);
console.log('URL at open:', await page.url());
const body0 = await page.text('body');
console.log('success state has code?', body0.includes('8ZN-8GJ-AE7'));
if (!body0.includes('8ZN-8GJ-AE7')) {
  // direct reload lost router state; go to receipt page manually
  await page.navigate('http://localhost/voter/receipt');
  await sleep(1200);
} else {
  console.log('receipt click:', await page.clickText('button', 'بررسی کد پیگیری'));
  await sleep(1500);
}
console.log('URL after receipt click:', await page.url());
const body = await page.text('body');
console.log('RECEIPT BODY:', body.slice(0, 1200).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('input,button,select,textarea,a')].map(e => ({tag:e.tagName,type:e.type,id:e.id,href:e.getAttribute('href'),placeholder:e.placeholder,text:(e.innerText||'').trim().slice(0,40),aria:e.getAttribute('aria-label')})).filter(x=>x.text||x.aria||x.href||x.placeholder)`);
console.log(JSON.stringify(ctrls, null, 1));
await page.close();
