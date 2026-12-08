// Manhua viewer: chapters are vertical comic strips. Tap reveals the next bubble,
// then the next panel slides in and the strip scrolls. Swipe up/down to reread.
import { save, persist } from './save.js';
import { audio } from './audio.js';
import { CHAPTERS, MEMORIES } from './script.js';
export { CHAPTERS, MEMORIES };

const ALL = [...CHAPTERS, ...MEMORIES];
export function chapterAfter(stageId) { return CHAPTERS.find((c) => c.after === stageId); }
export function chapterMid(stageId) { return CHAPTERS.find((c) => c.mid === stageId); }
export function seen(id) { return !!(save.data.story && save.data.story[id]); }
function markSeen(id) { save.data.story = save.data.story || {}; save.data.story[id] = true; persist(); }
const $ = (s) => document.querySelector(s);
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export class Story {
  constructor(ui) {
    this.ui = ui; this.ch = null;
    this.scroll = $('#mh-scroll');
    $('#s-story').addEventListener('click', (e) => { if (e.target.closest('#story-skip')) return; this.advance(); });
    $('#story-skip').addEventListener('click', (e) => { e.stopPropagation(); this.finish(); });
  }
  play(id, done) {
    const ch = ALL.find((c) => c.id === id); if (!ch) { done && done(); return; }
    this.ch = ch; this.pi = -1; this.bi = 0; this.done = done; this.bubbles = [];
    this.scroll.innerHTML = `<div class="mh-title"><div class="t1">${esc(ch.title)}</div>${ch.sub ? `<div class="t2">${esc(ch.sub)}</div>` : ''}<div class="t3">THE LAST LANTERN</div></div>`;
    this.scroll.scrollTop = 0;
    this.ui.show('story'); audio.playMusic(ch.music || 'mus_story');
    this.nextPanel();
  }
  nextPanel() {
    this.pi++;
    const p = this.ch.panels[this.pi]; if (!p) return false;
    const el = document.createElement('div');
    el.className = `mh-panel r-${p.r}` + (p.fx ? ` fx-${p.fx}` : '');
    el.innerHTML = `<div class="mh-img" style="background-image:url(assets/story/${p.img}.jpg)"></div>`;
    this.bubbles = p.b.map(([kind, who, text, pos]) => {
      const b = document.createElement('div');
      b.className = `mh-b k-${kind} p-${pos}`;
      b.innerHTML = (who && kind !== 'cap' ? `<span class="who">${esc(who)}</span>` : '') + (who && kind === 'cap' ? `<span class="src">${esc(who)}</span>` : '') + esc(text);
      el.appendChild(b); return b;
    });
    this.scroll.appendChild(el);
    this.layoutBubbles(el, this.bubbles);
    requestAnimationFrame(() => { el.classList.add('in'); this.scrollTo(el); });
    this.bi = 0;
    setTimeout(() => this.showBubble(), 380);
    return true;
  }
  // a bubble's box in scroll coordinates (centred bubbles are shifted back by half their width)
  bubRect(b) {
    const p = b.parentElement;
    return { x: p.offsetLeft + b.offsetLeft - (/p-(t|b)(\s|$)/.test(b.className) ? b.offsetWidth / 2 : 0), y: p.offsetTop + b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
  }
  bubHit(a, b) { return a.x < b.x + b.w - 4 && b.x < a.x + a.w - 4 && a.y < b.y + b.h - 2 && b.y < a.y + a.h - 2; }
  // nudge overlapping bubbles apart: top-anchored ones move down, bottom-anchored ones move up
  layoutBubbles(panel, list) {
    const H = panel.offsetHeight, placed = [];
    for (const b of list) {
      const top = /p-(tl|tr|t)(\s|$)/.test(b.className);
      for (let k = 0; k < 4; k++) {
        const me = this.bubRect(b), hit = placed.find((o) => this.bubHit(me, this.bubRect(o)));
        if (!hit) break;
        const o = this.bubRect(hit), v = top ? o.y - panel.offsetTop + o.h + 6 : H - (o.y - panel.offsetTop) + 6;
        if (v + me.h > H + 10) break;
        if (top) b.style.top = v + 'px'; else b.style.bottom = v + 'px';
      }
      placed.push(b);
    }
  }
  scrollTo(el) {
    const top = el.offsetTop - Math.max(0, (this.scroll.clientHeight - el.offsetHeight) * 0.35);
    this.scroll.scrollTo({ top, behavior: save.data.settings.reduceFx ? 'auto' : 'smooth' });
  }
  showBubble() {
    if (!this.ch) return;
    const b = this.bubbles[this.bi];
    // bubbles already shown that this one would cover fade back
    if (b) { const r = this.bubRect(b); for (const o of this.scroll.querySelectorAll('.mh-b.in')) if (o !== b && this.bubHit(r, this.bubRect(o))) o.classList.add('past'); }
    if (!b) return;
    b.classList.add('in'); this.bi++;
    if (b.classList.contains('k-shout') && !save.data.settings.reduceFx) { b.parentElement.classList.remove('jolt'); void b.offsetWidth; b.parentElement.classList.add('jolt'); }
  }
  advance() {
    if (!this.ch) return;
    audio.sfx('sfx_click', 0.3);
    if (this.bi < this.bubbles.length) { this.showBubble(); return; }
    if (!this.nextPanel()) this.finish();
  }
  finish() {
    if (!this.ch) return;
    const id = this.ch.id; markSeen(id); this.ch = null;
    const d = this.done; this.done = null;
    audio.stopMusic(); audio.musicName = null;
    const chain = CHAPTERS.find((c) => c.after === id);
    if (chain && !seen(chain.id)) { this.play(chain.id, d); return; }
    d && d();
  }
}
