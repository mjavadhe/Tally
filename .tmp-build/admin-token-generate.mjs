import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage('http://localhost/admin/elections');
await sleep(1200);
await page.eval(`(() => { const card = document.querySelector('[data-testid="election-card-${id}"]'); [...card.querySelectorAll('button')].find(x => (x.innerText||'').trim() === 'توکن نمایش').click(); })()`);
await sleep(900);
console.log('click generate:', await page.clickText('[role="dialog"] button', 'تولید توکن نمایش', 0));
await sleep(700);
let dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
console.log('AFTER GENERATE CLICK:', (dlg||'').slice(0, 900).replace(/\n+/g, ' | '));
// If a confirmation dialog with token warning is shown, confirm it.
const confirmButtons = await page.eval(`[...document.querySelectorAll('[role="dialog"] button')].map(b => (b.innerText||'').trim())`);
console.log('dialog buttons:', JSON.stringify(confirmButtons));
// Try clicking the generate button again inside the dialog if the previous click didn't generate
if (!dlg.includes('disp_')) {
  const all = await page.eval(`[...document.querySelectorAll('[role="dialog"] button')].map(b => (b.innerText||'').trim())`);
  const again = all.findIndex(t => t === 'تولید توکن نمایش' || t === 'تولید مجدد' || t === 'تولید توکن جدید');
  if (again >= 0) {
    await page.eval(`document.querySelectorAll('[role="dialog"] button')[${again}].click()`);
    await sleep(1700);
    dlg = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
    console.log('AFTER SECOND CLICK:', (dlg||'').slice(0, 1200).replace(/\n+/g, ' | '));
  }
}
await sleep(1000);
const dialogText = await page.eval(`document.querySelector('[role="dialog"]')?.innerText`);
const inputs = await page.eval(`[...document.querySelectorAll('[role="dialog"] input, [role="dialog"] textarea')].map(e => ({value:e.value,readonly:e.readOnly,placeholder:e.placeholder}))`);
console.log('DIALOG FINAL:', (dialogText||'').slice(0, 1600).replace(/\n+/g, ' | '));
console.log('INPUTS:', JSON.stringify(inputs));
await page.close();
