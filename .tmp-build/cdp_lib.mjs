// Minimal Chrome DevTools Protocol helper (Node 24 global WebSocket/fetch).
// Usage: import { openPage } from './cdp_lib.mjs'; const page = await openPage('http://localhost/admin/');
const CDP_HTTP = process.env.CDP_HTTP || 'http://127.0.0.1:9223';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Page {
  constructor(ws, target) {
    this.ws = ws;
    this.target = target;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 30000);
    });
  }
  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`JS error: ${result.exceptionDetails.exception?.description || result.exceptionDetails.text}`);
    }
    return result.result?.value;
  }
  async waitFor(expression, timeout = 15000, label = '') {
    const start = Date.now();
    let last;
    while (Date.now() - start < timeout) {
      try {
        last = await this.eval(expression);
        if (last) return last;
      } catch (e) { last = String(e); }
      await sleep(150);
    }
    throw new Error(`waitFor timeout (${label || expression.slice(0, 80)}): last=${JSON.stringify(last)}`);
  }
  async navigate(url, waitMs = 600) {
    this.events = [];
    await this.send('Page.navigate', { url });
    await sleep(waitMs);
    await this.waitFor('document.readyState === "complete"', 20000, 'load');
    await sleep(500);
  }
  async click(selector) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'NOT_FOUND';
      el.scrollIntoView({block:'center'});
      el.click();
      return 'CLICKED';
    })()`);
  }
  async clickText(tag, text, nth = 0) {
    return this.eval(`(() => {
      const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
      const els = [...document.querySelectorAll(${JSON.stringify(tag)})].filter(e => norm(e.innerText || e.textContent).includes(${JSON.stringify(text)}));
      const el = els[${nth}];
      if (!el) return 'NOT_FOUND:' + text;
      el.scrollIntoView({block:'center'});
      el.click();
      return 'CLICKED';
    })()`);
  }
  async setInput(selector, value) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'NOT_FOUND';
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return 'SET:' + el.value;
    })()`);
  }
  async setNativeSelect(selector, value) {
    return this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 'NOT_FOUND';
      el.value = ${JSON.stringify(value)};
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return 'SET:' + el.value;
    })()`);
  }
  async text(selector = 'body') {
    return this.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText : null; })()`);
  }
  async url() { return this.eval('location.href'); }
  async close() {
    try { this.ws.close(); } catch {}
  }
}

export async function openPage(url = 'about:blank') {
  const list = await fetch(`${CDP_HTTP}/json/list`).then((r) => r.json());
  let target = list.find((t) => t.type === 'page');
  if (!target) {
    target = await fetch(`${CDP_HTTP}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json());
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const page = new Page(ws, target);
  await page.send('Page.enable');
  await page.send('Runtime.enable');
  await page.send('Network.enable');
  if (url && url !== 'about:blank') {
    await page.navigate(url);
  }
  return page;
}
