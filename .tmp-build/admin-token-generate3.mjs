import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage('http://localhost/admin/elections');
await sleep(1200);
await page.eval(`(() => { const card = document.querySelector('[data-testid="election-card-${id}"]'); [...card.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'توکن نمایش').click(); })()`);
await sleep(800);
let dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
let btns = await page.eval(`[...document.querySelectorAll('[role="dialog"] button')].map(b => (b.innerText||'').trim())`);
console.log('STEP1 DIALOG:', (dlg||'').slice(0, 800).replace(/\n+/g, ' | '));
console.log('STEP1 BTNS:', JSON.stringify(btns));
// click the first "تولید توکن نمایش"
await page.eval(`(() => { const d = document.querySelector('[role="dialog"]'); const b = [...d.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'تولید توکن نمایش'); if (b) b.click(); })()`);
await sleep(1000);
dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
btns = await page.eval(`[...document.querySelectorAll('[role="dialog"] button')].map(b => (b.innerText||'').trim())`);
console.log('STEP2 DIALOG:', (dlg||'').slice(0, 800).replace(/\n+/g, ' | '));
console.log('STEP2 BTNS:', JSON.stringify(btns));
// click "تولید توکن" if present
const idx = btns.findIndex(t => t === 'تولید توکن');
if (idx >= 0) {
  await page.eval(`document.querySelectorAll('[role="dialog"] button')[${idx}].click()`);
  await sleep(1800);
  dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
  console.log('STEP3 DIALOG:', (dlg||'').slice(0, 1200).replace(/\n+/g, ' | '));
  const inputs = await page.eval(`[...document.querySelectorAll('[role="dialog"] input, [role="dialog"] textarea')].map(e => ({value:e.value,readonly:e.readOnly,placeholder:e.placeholder}))`);
  console.log('INPUTS:', JSON.stringify(inputs));
} else {
  console.log('NO CONFIRM BUTTON');
}
await page.close();
