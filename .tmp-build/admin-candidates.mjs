import { openPage, sleep } from './cdp_lib.mjs';
const id = '8be3044c-8ccc-48f2-92fc-38ed2b42caae';
const page = await openPage(`http://localhost/admin/candidates?electionId=${id}`);
await sleep(1200);
const names = ['نامزد الف', 'نامزد ب', 'نامزد ج'];
for (const name of names) {
  await page.clickText('button', 'افزودن کاندیدا', 0);
  await page.waitFor('!!document.querySelector("#candidate-name")', 8000, 'modal open');
  await page.setInput('#candidate-name', name);
  await page.setInput('#candidate-description', `معرفی ${name}`);
  const clicked = await page.eval(`(() => {
    const norm = s => (s||'').replace(/\\s+/g,' ').trim();
    const btns = [...document.querySelectorAll('button')].filter(b => norm(b.innerText) === 'افزودن کاندیدا');
    const b = btns[btns.length-1];
    if (!b) return 'NO_SUBMIT';
    b.click(); return 'SUBMIT';
  })()`);
  console.log(name, '->', clicked);
  await page.waitFor(`!document.querySelector('#candidate-name')`, 8000, 'modal close');
  await sleep(600);
  console.log('listed:', (await page.text('body')).includes(name));
}
const body = await page.text('body');
console.log('BODY excerpt:', body.slice(400, 1200).replace(/\n+/g, ' | '));
const ctrls = await page.eval(`[...document.querySelectorAll('button')].map(e => ({text:(e.innerText||'').trim().slice(0,25),aria:e.getAttribute('aria-label'),title:e.getAttribute('title')})).filter(x => x.text || x.aria || x.title)`);
console.log(JSON.stringify(ctrls, null, 1));
const exc = page.events.filter(e => e.method === 'Runtime.exceptionThrown');
console.log('exceptions:', exc.length);
await page.close();
