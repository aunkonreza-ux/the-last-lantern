// Animated 3D home screen: the current district at dusk, Suzu (or Kenta) idling in the
// street, lanterns drifting up, a slow camera drift. Menu buttons make the hero react.
import * as THREE from 'three';
import { STAGES, HEROES } from './config.js';
import { makeCharacter, tex } from './assets.js';
import { GLOW } from './world.js';
import { save } from './save.js';
import { dressHero, lanternTint } from './gameloop.js';
import { HeroAnimator, heroMaterials, heroDress, heroDressUpdate } from './anim.js';

export class Menu3D {
  constructor(game, camera) {
    this.game = game; this.camera = camera; this.scene = game.scene; this.active = false; this.t = 0;
    this.hero = null; this.heroId = null; this.lifts = []; this.faceY = Math.PI + 0.5; this.camR = 4.8; this.lookY = 0.35;
  }
  pickStage() {
    const i = Math.max(0, Math.min(STAGES.length - 1, (save.data.unlocked.stage || 1) - 1));
    for (let k = i; k >= 0; k--) { const st = STAGES[k]; if (tex[st.sky] && tex[st.ground]) return st; }
    return STAGES[0];
  }
  enter() {
    const g = this.game; if (g.state !== 'idle') return false;
    const st = this.pickStage();
    if (!this.active || this.stageId !== st.id) { g.world.build(st); this.stageId = st.id; }
    let heroId = save.data.hero; if (heroId === 'kenta' && !save.data.unlocked.kenta) heroId = 'suzu';
    if (this.heroId !== heroId || !this.hero) {
      if (this.hero) this.scene.remove(this.hero.root);
      const h = HEROES[heroId] || HEROES.suzu;
      this.hero = makeCharacter(h.model, { height: h.height, outline: 0.022 });
      this.anim = new HeroAnimator(this.hero, h.model); this.hero.loopName = 'idle'; this.hero.play('idle', 0); dressHero(this.hero);
      heroMaterials(this.hero.root, 0xffc890); this.dress = heroDress(this.hero, heroId === 'kenta' ? { accent: 0x1f8a8a, lantern: 0xffd27a } : { accent: 0xf2ece0, lantern: 0xffc070 });
      this.hero.root.traverse((o) => { if (o.userData.isOutline) o.userData.keepOutline = true; });
      this.heroId = heroId;
      if (!this.glow) {
        this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: 0xffc060, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
        this.glow.scale.set(1.3, 1.3, 1);
      }
    }
    this.hero.root.position.set(0, 0, 0); this.hero.root.rotation.set(0, Math.PI + 0.35, 0);
    this.scene.add(this.hero.root); this.scene.add(this.glow); const lt = lanternTint(); this.glow.material.color.set(lt || 0xffc060);
    if (!this.lifts.length) {
      for (let i = 0; i < 14; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW.warm, color: i % 3 ? 0xffb860 : 0xff8a5a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        s.userData = { x: (Math.random() - 0.5) * 12, z: -2 - Math.random() * 26, y: Math.random() * 14, v: 0.35 + Math.random() * 0.5, ph: Math.random() * 6 };
        s.scale.setScalar(0.5 + Math.random() * 0.6); this.lifts.push(s);
      }
    }
    for (const s of this.lifts) this.scene.add(s);
    if (g.world.propGlow) g.world.propGlow.visible = false; // street-lamp glow pools sit right at her feet
    this.active = true; return true;
  }
  leave() {
    if (!this.active) return;
    if (this.hero) this.scene.remove(this.hero.root);
    if (this.glow) this.scene.remove(this.glow);
    for (const s of this.lifts) this.scene.remove(s);
    if (this.game.world.propGlow) this.game.world.propGlow.visible = true;
    this.active = false;
  }
  react(kind) {
    if (!this.hero) return;
    const clip = { play: 'cast', cont: 'cast', newgame: 'victory', chars: 'victory', inventory: 'throw', settings: 'hit', storymenu: 'slash' }[kind] || 'cast';
    this.hero.play(clip, 0.12, { once: true, speed: 1.2 });
    this.bump = 1;
  }
  update(dt) {
    if (!this.active) return;
    this.t += dt; const t = this.t;
    this.hero.update(dt);
    if (this.anim) { const st = { dt, speed: 0, vx: 0, mode: 'idle', time: t, turn: 0 }; this.anim.update(st); heroDressUpdate(this.dress, st); }
    // a gentle "breathing" sway on top of the idle clip
    this.hero.root.rotation.y = this.faceY + Math.sin(t * 0.4) * 0.08;
    this.glow.position.set(0.45, 1.05 + Math.sin(t * 2) * 0.05, 0.35);
    this.glow.material.opacity = 0.55 + Math.sin(t * 3.1) * 0.12;
    for (const s of this.lifts) {
      const u = s.userData; u.y += u.v * dt; if (u.y > 16) { u.y = 0; u.x = (Math.random() - 0.5) * 12; }
      s.position.set(u.x + Math.sin(t * 0.5 + u.ph) * 0.4, u.y, u.z);
    }
    const a = Math.sin(t * 0.12) * 0.35 + 0.25;
    const r = this.camR - (this.bump || 0) * 0.3; if (this.bump) this.bump = Math.max(0, this.bump - dt * 1.5);
    this.camera.position.set(Math.sin(a) * r, 1.05 + Math.sin(t * 0.3) * 0.08, Math.cos(a) * r);
    this.camera.lookAt(0, this.lookY, -0.6);
    if (this.camera.fov !== 50) { this.camera.fov = 50; this.camera.updateProjectionMatrix(); }
    this.game.world.update(dt, 0, t);
  }
}
