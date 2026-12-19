import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage(`http://localhost/admin/voters?electionId=${id}`);
await sleep(1200);
const voters = [
  { name: 'رأی‌دهنده الف', mobile: '09991000001', weight: '100' },
  { name: 'رأی‌دهنده ب', mobile: '09991000002', weight: '200' },
  { name: 'رأی‌دهنده ج', mobile: '09991000003', weight: '300' },
];
for (const v of voters) {
  await page.clickText('button', 'افزودن رأی‌دهنده', 0);
  await page.waitFor('!!document.querySelector("#voter-display-name")', 8000, 'voter modal open');
  await page.setInput('#voter-display-name', v.name);
  await page.setInput('#voter-mobile', v.mobile);
  await page.setInput('#voter-weight', v.weight);
  const clicked = await page.eval(`(() => {
    const norm = s => (s||'').replace(/\\s+/g,' ').trim();
    const btns = [...document.querySelectorAll('button')].filter(b => norm(b.innerText) === 'افزودن رأی‌دهنده');
    const b = btns[btns.length-1];
    if (!b) return 'NO_SUBMIT';
    b.click(); return 'SUBMIT';
  })()`);
  console.log(v.name, '->', clicked);
  await page.waitFor(`!document.querySelector('#voter-display-name')`, 8000, 'voter modal close');
  await sleep(800);
  console.log('listed:', (await page.text('body')).includes(v.mobile));
}
const body = await page.text('body');
console.log('BODY excerpt:', body.slice(550, 1300).replace(/\n+/g, ' | '));
console.log('exceptions:', page.events.filter(e => e.method === 'Runtime.exceptionThrown').length);
await page.close();
