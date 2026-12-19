import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage('http://localhost/admin/elections');
await sleep(1200);
await page.eval(`(() => { const card = document.querySelector('[data-testid="election-card-${id}"]'); [...card.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'توکن نمایش').click(); })()`);
await sleep(800);
// open confirm
await page.eval(`(() => { const d = document.querySelector('[role="dialog"]'); const b = [...d.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'تولید توکن نمایش'); if (b) b.click(); })()`);
await sleep(900);
// confirm "تولید توکن"
await page.eval(`(() => { const d = document.querySelector('[role="dialog"]'); const b = [...d.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'تولید توکن'); if (b) b.click(); })()`);
await sleep(1800);
const dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
console.log('DIALOG:', (dlg||'').slice(0, 2000).replace(/\n+/g, ' | '));
const inputs = await page.eval(`[...document.querySelectorAll('[role="dialog"] input, [role="dialog"] textarea')].map(e => ({value:e.value,readonly:e.readOnly,placeholder:e.placeholder}))`);
console.log('INPUTS:', JSON.stringify(inputs));
await page.close();
