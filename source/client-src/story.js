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
    requestAnimationFrame(() => { el.classList.add('in'); this.scrollTo(el); });
    this.bi = 0;
    setTimeout(() => this.showBubble(), 380);
    return true;
  }
  scrollTo(el) {
    const top = el.offsetTop - Math.max(0, (this.scroll.clientHeight - el.offsetHeight) * 0.35);
    this.scroll.scrollTo({ top, behavior: save.data.settings.reduceFx ? 'auto' : 'smooth' });
  }
  showBubble() {
    if (!this.ch) return;
    const b = this.bubbles[this.bi]; if (!b) return;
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
