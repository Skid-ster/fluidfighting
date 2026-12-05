import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  WALL_LEFT,
  WALL_RIGHT,
  FLOOR_Y,
  FIGHTER_WIDTH,
  FIGHTER_HEIGHT,
  FIGHTER_CROUCH_HEIGHT,
  FIGHTERS,
  STAGES,
  MOVE_DATA
} from '../shared/constants.js';

const IS_LITTLE_ENDIAN = (() => {
  const buf = new ArrayBuffer(4);
  new Uint32Array(buf)[0] = 0x0a0b0c0d;
  return new Uint8Array(buf)[0] === 0x0d;
})();

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.canvas.width = WORLD_WIDTH;
    this.canvas.height = WORLD_HEIGHT;

    this.fluidCols = 160;
    this.fluidRows = 90;
    this.offCanvas = document.createElement('canvas');
    this.offCanvas.width = this.fluidCols;
    this.offCanvas.height = this.fluidRows;
    this.offCtx = this.offCanvas.getContext('2d');
    this.imgData = this.offCtx.createImageData(this.fluidCols, this.fluidRows);
    this.buf32 = new Uint32Array(this.imgData.data.buffer);

    this.showVectors = false;
    this.showHitboxes = false;
    this.shakeAmount = 0;
    this.ultimateFlash = 0;
    this.ultimateColor = '#00d8ff';
    this.ultimateOrigin = { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
    this.hitFlash = [0, 0];

    this.particles = [];
    this.sparks = [];
    this.rings = [];
    this.floatingTexts = [];
    this.afterimages = [[], []];
    this.ribbons = [this._createRibbon(340, 560), this._createRibbon(940, 560)];

    this.ambientBubbles = Array.from({ length: 34 }, () => ({
      x: WALL_LEFT + Math.random() * (WALL_RIGHT - WALL_LEFT),
      y: Math.random() * FLOOR_Y,
      r: 1.5 + Math.random() * 3.5,
      spd: 18 + Math.random() * 38,
      drift: Math.random() * Math.PI * 2
    }));

    this.time = 0;
  }

  _createRibbon(x, y) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      pts.push({ x: x - i * 8, y: y + i * 2, ox: x - i * 8, oy: y + i * 2 });
    }
    return pts;
  }

  resetEffects() {
    this.particles = [];
    this.sparks = [];
    this.rings = [];
    this.floatingTexts = [];
    this.afterimages = [[], []];
    this.shakeAmount = 0;
    this.ultimateFlash = 0;
    this.hitFlash = [0, 0];
    this.ribbons = [this._createRibbon(340, 560), this._createRibbon(940, 560)];
  }

  setFluidQuality(high) {
    const cols = high ? 160 : 112;
    const rows = high ? 90 : 63;
    if (cols === this.fluidCols) return;
    this.fluidCols = cols;
    this.fluidRows = rows;
    this.offCanvas.width = cols;
    this.offCanvas.height = rows;
    this.imgData = this.offCtx.createImageData(cols, rows);
    this.buf32 = new Uint32Array(this.imgData.data.buffer);
  }

  addShake(amount) {
    this.shakeAmount = Math.min(24, Math.max(this.shakeAmount, amount));
  }

  spawnRing(x, y, maxR, color, lineWidth = 4, duration = 22) {
    this.rings.push({ x, y, r: 10, maxR, color, lineWidth, life: duration, maxLife: duration });
  }

  spawnFloatingText(x, y, text, color = '#ffffff', size = 20) {
    this.floatingTexts.push({
      x,
      y,
      vy: -72,
      text,
      color,
      size,
      life: 46,
      maxLife: 46
    });
  }

  spawnParticles(x, y, count, color, speed = 280, size = 3.5) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 280) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.85) * speed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        color,
        size: size * (0.65 + Math.random() * 0.75),
        life: 24 + Math.random() * 28,
        maxLife: 52
      });
    }
  }

  spawnSparks(x, y, count, color, speed = 560) {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length > 140) this.sparks.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.45 + Math.random() * 0.75) * speed;
      this.sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        life: 12 + Math.random() * 10,
        maxLife: 22
      });
    }
  }

  handleGameEvents(events, fighters) {
    if (!events || !events.length) return;
    for (const ev of events) {
      if (ev.kind === 'hit') {
        const attacker = fighters[ev.attackerSlot];
        const col = FIGHTERS[attacker?.fighterId || 'kairo']?.colors.accent || '#ffffff';
        this.hitFlash[ev.defenderSlot] = ev.heavy ? 8 : 5;
        this.spawnParticles(ev.x, ev.y, ev.heavy ? 20 : 11, col, ev.heavy ? 450 : 290, ev.heavy ? 4.8 : 3.2);
        this.spawnSparks(ev.x, ev.y, ev.heavy ? 14 : 8, ev.heavy ? '#ffe07d' : col, ev.heavy ? 640 : 420);
        this.spawnRing(ev.x, ev.y, ev.heavy ? 110 : 62, col, ev.heavy ? 5.5 : 3.2, 19);
        this.spawnFloatingText(ev.x, ev.y - 26, `-${ev.damage}`, ev.heavy ? '#ffe07d' : '#ffffff', ev.heavy ? 26 : 19);
        this.addShake(ev.heavy ? 11 : 4.5);
      } else if (ev.kind === 'parry') {
        this.spawnParticles(ev.x, ev.y, 26, '#a8f9ff', 480, 4.2);
        this.spawnSparks(ev.x, ev.y, 18, '#ffffff', 680);
        this.spawnRing(ev.x, ev.y, 145, '#ffffff', 6.5, 25);
        this.spawnRing(ev.x, ev.y, 95, '#00e5ff', 4.5, 19);
        this.spawnFloatingText(ev.x, ev.y - 38, 'PARRY!', '#7df9ff', 26);
        this.addShake(10);
      } else if (ev.kind === 'block') {
        this.spawnParticles(ev.x, ev.y, 7, '#90b4ce', 190, 2.5);
        this.spawnRing(ev.x, ev.y, 46, '#88d4ff', 2.8, 12);
      } else if (ev.kind === 'hydroBoost') {
        this.spawnParticles(ev.x, ev.y, 16, '#7df9ff', 330, 3.8);
        this.spawnSparks(ev.x, ev.y, 8, '#a8f9ff', 380);
        this.spawnFloatingText(ev.x, ev.y - 38, 'HYDRO BOOST!', '#52f7ff', 18);
      } else if (ev.kind === 'wallBounce') {
        this.spawnRing(ev.x, ev.y, 120, '#ffbe55', 5.5, 21);
        this.spawnSparks(ev.x, ev.y, 14, '#ffd166', 540);
        this.spawnFloatingText(ev.x, ev.y - 32, 'WALL BOUNCE!', '#ffd166', 21);
        this.addShake(12);
      } else if (ev.kind === 'explosion') {
        const c = ev.rgb ? `rgb(${Math.round(ev.rgb[0] * 255)}, ${Math.round(ev.rgb[1] * 255)}, ${Math.round(ev.rgb[2] * 255)})` : '#ff9944';
        this.spawnParticles(ev.x, ev.y, 24, c, 480, 4.6);
        this.spawnSparks(ev.x, ev.y, 14, '#fff2b2', 620);
        this.spawnRing(ev.x, ev.y, 150, c, 5.5, 25);
        this.addShake(10);
      } else if (ev.kind === 'ultimate') {
        const col = FIGHTERS[ev.fighterId]?.colors.primary || '#ffffff';
        this.ultimateFlash = 22;
        this.ultimateColor = col;
        this.ultimateOrigin = { x: ev.x, y: ev.y };
        this.spawnRing(ev.x, ev.y, 245, col, 8, 30);
        this.spawnRing(ev.x, ev.y, 155, '#ffffff', 5, 24);
        this.spawnSparks(ev.x, ev.y, 24, col, 720);
        this.addShake(15);
      } else if (ev.kind === 'roundEnd' && ev.reason === 'KO') {
        this.addShake(20);
      }
    }
  }

  render(state, fluidSolver, options = {}) {
    this.time += 1 / 60;
    const ctx = this.ctx;
    const stage = STAGES[state.stageId] || STAGES.sanctum;

    if (this.hitFlash[0] > 0) this.hitFlash[0]--;
    if (this.hitFlash[1] > 0) this.hitFlash[1]--;
    if (this.ultimateFlash > 0) this.ultimateFlash--;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeAmount > 0.2) {
      shakeX = (Math.random() - 0.5) * this.shakeAmount * 2;
      shakeY = (Math.random() - 0.5) * this.shakeAmount * 2;
      this.shakeAmount *= 0.84;
    } else {
      this.shakeAmount = 0;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);

    // 1. Rich Multi-Layered Stage Backdrop
    this._drawStageBackground(ctx, stage, state.tick || 0);

    // 2. Real-time Specular Navier-Stokes Fluid Field
    if (fluidSolver) {
      this._drawFluidField(ctx, fluidSolver);
      if (this.showVectors) {
        this._drawFluidVectors(ctx, fluidSolver);
      }
    }

    // 3. Ultimate Cinematic Speedlines Dimmer
    if (this.ultimateFlash > 0) {
      this._drawUltimateBackdrop(ctx);
    }

    // 4. Mirror-Water Floor Reflections (clipped under FLOOR_Y)
    this._drawFloorReflections(ctx, stage, state);

    // 5. Stage Floor & Platforms + Live Reactive Floor Horizon Wave
    this._drawStageGeometry(ctx, stage, state.tick || 0, fluidSolver);

    // 6. Persistent Vortices / Fluid Zones
    if (state.vortices) {
      for (const v of state.vortices) {
        this._drawVortex(ctx, v);
      }
    }

    // 7. Advected Fluid Particles & Impact Sparks
    this._updateAndDrawParticles(ctx, fluidSolver);
    this._updateAndDrawSparks(ctx);

    // 8. Fighters & Smooth Bezier Fluid Ribbons
    if (state.fighters) {
      for (let i = 0; i < state.fighters.length; i++) {
        const f = state.fighters[i];
        this._updateRibbon(this.ribbons[i], f, fluidSolver);
        this._drawFighter(ctx, f, i, options.playerNames?.[i], options.isMirror && i === 1);
      }
    }

    // 9. Projectiles
    if (state.projectiles) {
      for (const p of state.projectiles) {
        this._drawProjectile(ctx, p);
      }
    }

    // 10. Optional Hitbox Debug Overlay
    if (this.showHitboxes && state.fighters) {
      this._drawHitboxes(ctx, state.fighters);
    }

    // 11. Expanding Shockwave Rings & Floating Numbers
    this._updateAndDrawRings(ctx);
    this._updateAndDrawFloatingTexts(ctx);

    // 12. Dramatic KO Slow-Mo Vignette
    if (state.slowMoTicks > 0) {
      const alpha = Math.min(0.45, (state.slowMoTicks / 42) * 0.45);
      const grad = ctx.createRadialGradient(
        WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5, 160,
        WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5, 760
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(255, 36, 82, ${alpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    ctx.restore();
  }

  renderMenuFluid(fluidSolver) {
    this.time += 1 / 60;
    const ctx = this.ctx;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    bgGrad.addColorStop(0, '#030713');
    bgGrad.addColorStop(0.55, '#071429');
    bgGrad.addColorStop(1, '#040917');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle cosmic rings in menu background
    ctx.save();
    ctx.translate(WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.48);
    ctx.rotate(this.time * 0.08);
    ctx.strokeStyle = 'rgba(0, 216, 255, 0.06)';
    ctx.lineWidth = 2;
    for (const r of [180, 290, 420]) {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    if (fluidSolver) {
      this._drawFluidField(ctx, fluidSolver);
    }
    this._updateAndDrawParticles(ctx, fluidSolver);
  }

  _drawStageBackground(ctx, stage, tick) {
    const t = stage.theme;
    const grad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    grad.addColorStop(0, t.bgTop);
    grad.addColorStop(1, t.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(-24, -24, WORLD_WIDTH + 48, WORLD_HEIGHT + 48);

    // Stage-specific custom parallax atmospheric art
    if (stage.id === 'sanctum') {
      this._drawSanctumArt(ctx, tick);
    } else if (stage.id === 'foundry') {
      this._drawFoundryArt(ctx, tick);
    } else if (stage.id === 'maelstrom') {
      this._drawMaelstromArt(ctx, tick);
    } else if (stage.id === 'core') {
      this._drawCoreArt(ctx, tick);
    }

    // Subtle architectural grid
    ctx.strokeStyle = t.gridColor;
    ctx.lineWidth = 1;
    const step = 64;
    ctx.beginPath();
    for (let x = WALL_LEFT; x <= WALL_RIGHT; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, FLOOR_Y);
    }
    for (let y = step; y < FLOOR_Y; y += step) {
      ctx.moveTo(WALL_LEFT, y);
      ctx.lineTo(WALL_RIGHT, y);
    }
    ctx.stroke();

    // Arena boundary energy barriers
    const wallGradL = ctx.createLinearGradient(0, 0, WALL_LEFT + 20, 0);
    wallGradL.addColorStop(0, t.platformGlow + '55');
    wallGradL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wallGradL;
    ctx.fillRect(0, 0, WALL_LEFT + 20, FLOOR_Y);

    const wallGradR = ctx.createLinearGradient(WALL_RIGHT - 20, 0, WORLD_WIDTH, 0);
    wallGradR.addColorStop(0, 'rgba(0,0,0,0)');
    wallGradR.addColorStop(1, t.platformGlow + '55');
    ctx.fillStyle = wallGradR;
    ctx.fillRect(WALL_RIGHT - 20, 0, WORLD_WIDTH - WALL_RIGHT + 20, FLOOR_Y);

    ctx.strokeStyle = t.platformGlow + '99';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT, 24);
    ctx.lineTo(WALL_LEFT, FLOOR_Y);
    ctx.moveTo(WALL_RIGHT, 24);
    ctx.lineTo(WALL_RIGHT, FLOOR_Y);
    ctx.stroke();

    // Ambient vent telegraphs
    for (const vent of stage.vents) {
      const cyc = (tick + vent.phase) % vent.interval;
      const active = cyc < vent.duration;
      const warning = cyc > vent.interval - 35;
      if (active || warning) {
        const pulse = active ? 0.6 + Math.sin(tick * 0.45) * 0.25 : 0.25;
        const r = vent.radius * (active ? 1.25 : 0.85);
        const vg = ctx.createRadialGradient(vent.x, vent.y, 4, vent.x, vent.y, r);
        vg.addColorStop(0, `rgba(${Math.round(vent.rgb[0] * 255)}, ${Math.round(vent.rgb[1] * 255)}, ${Math.round(vent.rgb[2] * 255)}, ${pulse})`);
        vg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = vg;
        ctx.beginPath();
        ctx.arc(vent.x, vent.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawSanctumArt(ctx, tick) {
    ctx.save();
    // Distant submerged temple pillars & arches
    ctx.fillStyle = 'rgba(7, 29, 54, 0.55)';
    for (const px of [180, 420, 640, 860, 1100]) {
      ctx.fillRect(px - 24, 90, 48, FLOOR_Y - 90);
      ctx.fillRect(px - 36, 90, 72, 18);
    }
    // Giant temple arch
    ctx.strokeStyle = 'rgba(0, 195, 255, 0.12)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(640, 340, 260, Math.PI, 0);
    ctx.stroke();

    // Diagonal underwater caustic god-rays
    for (let i = 0; i < 5; i++) {
      const rx = 180 + i * 230 + Math.sin(this.time * 0.6 + i) * 35;
      const rayGrad = ctx.createLinearGradient(rx, 0, rx + 90, FLOOR_Y);
      rayGrad.addColorStop(0, 'rgba(110, 240, 255, 0.08)');
      rayGrad.addColorStop(1, 'rgba(0, 180, 255, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rx, 0);
      ctx.lineTo(rx + 95, 0);
      ctx.lineTo(rx + 210, FLOOR_Y);
      ctx.lineTo(rx + 60, FLOOR_Y);
      ctx.closePath();
      ctx.fill();
    }

    // Rising ambient micro-bubbles
    ctx.fillStyle = 'rgba(140, 242, 255, 0.28)';
    for (const b of this.ambientBubbles) {
      b.y -= b.spd * (1 / 60);
      if (b.y < 30) {
        b.y = FLOOR_Y - 10;
        b.x = WALL_LEFT + Math.random() * (WALL_RIGHT - WALL_LEFT);
      }
      const bx = b.x + Math.sin(this.time * 2 + b.drift) * 6;
      ctx.beginPath();
      ctx.arc(bx, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawFoundryArt(ctx, _tick) {
    ctx.save();
    // Giant rotating background turbines
    for (const gear of [
      { x: 260, y: 280, r: 135, speed: 0.25 },
      { x: 1020, y: 260, r: 155, speed: -0.2 },
      { x: 640, y: 210, r: 110, speed: 0.35 }
    ]) {
      ctx.save();
      ctx.translate(gear.x, gear.y);
      ctx.rotate(this.time * gear.speed);
      ctx.strokeStyle = 'rgba(255, 110, 45, 0.14)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 0, gear.r, 0, Math.PI * 2);
      ctx.stroke();
      for (let t = 0; t < 12; t++) {
        const a = (t / 12) * Math.PI * 2;
        ctx.fillStyle = 'rgba(255, 110, 45, 0.12)';
        ctx.fillRect(Math.cos(a) * (gear.r - 10) - 8, Math.sin(a) * (gear.r - 10) - 8, 16, 16);
      }
      ctx.restore();
    }

    // Molten heat glow from central pit
    const forgeGlow = ctx.createRadialGradient(640, FLOOR_Y, 12, 640, FLOOR_Y, 340);
    forgeGlow.addColorStop(0, 'rgba(255, 110, 30, 0.24)');
    forgeGlow.addColorStop(1, 'rgba(255, 40, 20, 0)');
    ctx.fillStyle = forgeGlow;
    ctx.fillRect(300, 280, 680, 360);

    // Rising embers
    ctx.fillStyle = 'rgba(255, 190, 90, 0.45)';
    for (const b of this.ambientBubbles) {
      b.y -= b.spd * 1.3 * (1 / 60);
      if (b.y < 30) {
        b.y = FLOOR_Y - 10;
        b.x = WALL_LEFT + Math.random() * (WALL_RIGHT - WALL_LEFT);
      }
      ctx.beginPath();
      ctx.arc(b.x + Math.sin(this.time * 3 + b.drift) * 10, b.y, b.r * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawMaelstromArt(ctx, _tick) {
    ctx.save();
    // Glowing aurora ribbon arcs
    for (let k = 0; k < 2; k++) {
      const grad = ctx.createLinearGradient(WALL_LEFT, 80, WALL_RIGHT, 220);
      grad.addColorStop(0, k === 0 ? 'rgba(24, 242, 160, 0.12)' : 'rgba(184, 77, 255, 0.12)');
      grad.addColorStop(0.5, 'rgba(0, 216, 255, 0.14)');
      grad.addColorStop(1, 'rgba(184, 77, 255, 0.04)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = 34;
      ctx.beginPath();
      for (let x = WALL_LEFT; x <= WALL_RIGHT; x += 40) {
        const y = 130 + k * 55 + Math.sin(x * 0.006 + this.time * (0.9 + k * 0.3)) * 28;
        if (x === WALL_LEFT) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Floating bobbing obsidian monoliths
    for (const m of [
      { x: 240, y: 260, w: 38, h: 140, ph: 0 },
      { x: 640, y: 210, w: 54, h: 180, ph: 1.7 },
      { x: 1040, y: 270, w: 38, h: 140, ph: 3.1 }
    ]) {
      const by = m.y + Math.sin(this.time * 1.1 + m.ph) * 14;
      ctx.fillStyle = 'rgba(22, 13, 48, 0.72)';
      ctx.strokeStyle = 'rgba(184, 77, 255, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m.x, by - m.h * 0.5);
      ctx.lineTo(m.x + m.w * 0.5, by);
      ctx.lineTo(m.x, by + m.h * 0.5);
      ctx.lineTo(m.x - m.w * 0.5, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCoreArt(ctx, _tick) {
    ctx.save();
    // Celestial spinning astrolabe mandala
    ctx.translate(WORLD_WIDTH * 0.5, 300);
    for (let ring = 0; ring < 3; ring++) {
      ctx.save();
      ctx.rotate(this.time * (ring % 2 === 0 ? 0.22 : -0.34));
      const r = 115 + ring * 78;
      ctx.strokeStyle = ring === 0 ? 'rgba(255, 209, 102, 0.28)' : (ring === 1 ? 'rgba(0, 245, 212, 0.2)' : 'rgba(184, 77, 255, 0.16)');
      ctx.lineWidth = 3;
      ctx.setLineDash([28, 16]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    const coreGlow = ctx.createRadialGradient(0, 0, 10, 0, 0, 240);
    coreGlow.addColorStop(0, 'rgba(255, 224, 125, 0.16)');
    coreGlow.addColorStop(0.5, 'rgba(0, 245, 212, 0.08)');
    coreGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = coreGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 240, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * Specular + Foam shaded Navier-Stokes Fluid Field.
   */
  _drawFluidField(ctx, fluid) {
    const cols = fluid.cols;
    const rows = fluid.rows;
    if (cols !== this.fluidCols || rows !== this.fluidRows) {
      this.fluidCols = cols;
      this.fluidRows = rows;
      this.offCanvas.width = cols;
      this.offCanvas.height = rows;
      this.imgData = this.offCtx.createImageData(cols, rows);
      this.buf32 = new Uint32Array(this.imgData.data.buffer);
    }

    const rArr = fluid.r;
    const gArr = fluid.g;
    const bArr = fluid.b;
    const uArr = fluid.u;
    const vArr = fluid.v;
    const inkArr = fluid.ink;
    const buf32 = this.buf32;

    for (let y = 0; y < rows; y++) {
      const rowOff = y * cols;
      const hasNeighborsY = y > 0 && y < rows - 1;
      for (let x = 0; x < cols; x++) {
        const i = rowOff + x;
        const dr = rArr[i];
        const dg = gArr[i];
        const db = bArr[i];
        const speed2 = uArr[i] * uArr[i] + vArr[i] * vArr[i];
        const ink = inkArr[i];

        if (dr + dg + db < 0.012 && speed2 < 1.0 && ink < 0.02) {
          buf32[i] = 0;
          continue;
        }

        // Spatial gradient specular lighting for glossy 3D liquid sheen!
        let spec = 0;
        if (hasNeighborsY && x > 0 && x < cols - 1) {
          const lumR = rArr[i + 1] + gArr[i + 1] + bArr[i + 1];
          const lumL = rArr[i - 1] + gArr[i - 1] + bArr[i - 1];
          const lumD = rArr[i + cols] + gArr[i + cols] + bArr[i + cols];
          const lumU = rArr[i - cols] + gArr[i - cols] + bArr[i - cols];
          const gx = lumR - lumL;
          const gy = lumD - lumU;
          spec = Math.max(0, gx * 0.5 + gy * 0.85) * 0.42;
        }

        const foam = Math.min(0.48, speed2 * 0.0024) + spec;
        const r = Math.min(255, ((dr * 1.2 + foam) * 238) | 0);
        const g = Math.min(255, ((dg * 1.2 + foam * 1.04) * 238) | 0);
        const b = Math.min(255, ((db * 1.2 + foam * 1.12) * 244) | 0);

        const intensity = Math.max(dr, dg, db) + foam * 0.85 + ink * 0.35;
        const a = Math.min(240, (intensity * 215) | 0);

        if (IS_LITTLE_ENDIAN) {
          buf32[i] = (a << 24) | (b << 16) | (g << 8) | r;
        } else {
          buf32[i] = (r << 24) | (g << 16) | (b << 8) | a;
        }
      }
    }

    this.offCtx.putImageData(this.imgData, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(this.offCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.globalAlpha = 0.45;
    ctx.drawImage(this.offCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }

  _drawFluidVectors(ctx, fluid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 240, 255, 0.58)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let y = 40; y < WORLD_HEIGHT - 40; y += 40) {
      for (let x = 40; x < WORLD_WIDTH - 40; x += 40) {
        const vel = fluid.sampleVelocity(x, y);
        const spd = Math.hypot(vel.vx, vel.vy);
        if (spd < 28) continue;
        const scale = Math.min(26, spd * 0.032);
        const dx = (vel.vx / spd) * scale;
        const dy = (vel.vy / spd) * scale;
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx, y + dy);
        const ax = x + dx;
        const ay = y + dy;
        ctx.lineTo(ax - dx * 0.3 - dy * 0.2, ay - dy * 0.3 + dx * 0.2);
        ctx.moveTo(ax, ay);
        ctx.lineTo(ax - dx * 0.3 + dy * 0.2, ay - dy * 0.3 - dx * 0.2);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawUltimateBackdrop(ctx) {
    ctx.save();
    const alpha = Math.min(0.45, (this.ultimateFlash / 22) * 0.45);
    ctx.fillStyle = `rgba(2, 5, 14, ${alpha})`;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Radial anime speedlines centered on caster
    ctx.strokeStyle = this.ultimateColor;
    ctx.globalAlpha = alpha * 1.4;
    ctx.lineWidth = 2.5;
    const ox = this.ultimateOrigin.x;
    const oy = this.ultimateOrigin.y;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + this.time * 4;
      ctx.moveTo(ox + Math.cos(a) * 90, oy + Math.sin(a) * 90);
      ctx.lineTo(ox + Math.cos(a) * 900, oy + Math.sin(a) * 900);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawFloorReflections(ctx, _stage, state) {
    if (!state.fighters) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(WALL_LEFT, FLOOR_Y, WALL_RIGHT - WALL_LEFT, WORLD_HEIGHT - FLOOR_Y);
    ctx.clip();

    ctx.globalAlpha = 0.22;
    for (const f of state.fighters) {
      const def = FIGHTERS[f.fighterId] || FIGHTERS.kairo;
      const dist = Math.max(0, FLOOR_Y - f.y);
      const refY = FLOOR_Y + dist * 0.65;
      const waveX = Math.sin(this.time * 7 + f.x * 0.05) * 4;
      const grad = ctx.createRadialGradient(f.x + waveX, refY, 4, f.x + waveX, refY, 46);
      grad.addColorStop(0, def.colors.primary);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(f.x + waveX, refY, 22, 34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawStageGeometry(ctx, stage, tick, fluidSolver) {
    const t = stage.theme;

    // Main floor slab
    const floorGrad = ctx.createLinearGradient(0, FLOOR_Y, 0, WORLD_HEIGHT);
    floorGrad.addColorStop(0, t.floorTop);
    floorGrad.addColorStop(1, t.floorBottom);
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, FLOOR_Y, WORLD_WIDTH, WORLD_HEIGHT - FLOOR_Y);

    // Live interactive shallow fluid surface wave crest along FLOOR_Y!
    ctx.save();
    ctx.strokeStyle = t.platformGlow;
    ctx.lineWidth = 3;
    ctx.shadowColor = t.platformGlow;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    for (let x = WALL_LEFT; x <= WALL_RIGHT; x += 20) {
      let ripple = Math.sin(x * 0.03 + tick * 0.07) * 1.8;
      if (fluidSolver) {
        const fv = fluidSolver.sampleVelocity(x, FLOOR_Y - 18);
        ripple += Math.max(-7, Math.min(7, fv.vy * 0.012));
      }
      if (x === WALL_LEFT) ctx.moveTo(x, FLOOR_Y + ripple);
      else ctx.lineTo(x, FLOOR_Y + ripple);
    }
    ctx.stroke();
    ctx.restore();

    // Subtle reflective wave lines below floor
    ctx.save();
    ctx.strokeStyle = t.platformGlow + '2e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let x = WALL_LEFT; x <= WALL_RIGHT; x += 24) {
      const yOff = Math.sin(x * 0.032 + tick * 0.06) * 4;
      if (x === WALL_LEFT) ctx.moveTo(x, FLOOR_Y + 26 + yOff);
      else ctx.lineTo(x, FLOOR_Y + 26 + yOff);
    }
    ctx.stroke();
    ctx.restore();

    // Elevated one-way platforms with glowing rune trim
    for (const plat of stage.platforms) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(plat.x + 4, plat.y + 7, plat.w, 13);

      const pGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + 13);
      pGrad.addColorStop(0, t.platformColor);
      pGrad.addColorStop(1, '#08101d');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.roundRect(plat.x, plat.y, plat.w, 13, 5);
      ctx.fill();

      ctx.fillStyle = t.platformGlow;
      ctx.shadowColor = t.platformGlow;
      ctx.shadowBlur = 8;
      ctx.fillRect(plat.x + 4, plat.y, plat.w - 8, 3);
      ctx.restore();
    }
  }

  _drawVortex(ctx, v) {
    const def = FIGHTERS[v.fighterId] || FIGHTERS.kairo;
    const lifePct = Math.max(0.15, v.life / (v.maxLife || 90));
    const col = def.colors.primary;
    const col2 = def.colors.accent;

    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.globalAlpha = Math.min(0.9, lifePct * 1.25);

    const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, v.radius);
    grad.addColorStop(0, col2 + '66');
    grad.addColorStop(0.5, col + '28');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, v.radius, 0, Math.PI * 2);
    ctx.fill();

    const baseAngle = this.time * (v.k === 'implosion' || v.k === 'eventHorizon' ? -8.5 : 9.2);
    for (let ring = 0; ring < 3; ring++) {
      const r = v.radius * (0.26 + ring * 0.24);
      ctx.strokeStyle = ring === 0 ? col2 : col;
      ctx.lineWidth = 3.5 - ring * 0.65;
      for (let arc = 0; arc < 2; arc++) {
        const a0 = baseAngle * (1 + ring * 0.35) + arc * Math.PI;
        ctx.beginPath();
        ctx.arc(0, 0, r, a0, a0 + Math.PI * 0.62);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _drawProjectile(ctx, p) {
    const def = FIGHTERS[p.fighterId] || FIGHTERS.kairo;
    const col = def.colors.primary;
    const acc = def.colors.accent;

    ctx.save();
    ctx.translate(p.x, p.y);
    const angle = Math.atan2(p.vy, p.vx);
    ctx.rotate(angle);

    if (p.k === 'tsunami') {
      const grad = ctx.createLinearGradient(-p.r, 0, p.r, 0);
      grad.addColorStop(0, 'rgba(0, 120, 255, 0.1)');
      grad.addColorStop(0.65, col + 'dd');
      grad.addColorStop(1, '#ffffff');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.r, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.lineTo(-p.r * 0.95, p.r * 0.85);
      ctx.lineTo(-p.r * 0.95, -p.r * 0.85);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(4, 0, p.r * 0.92, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    } else if (p.k === 'gale') {
      ctx.strokeStyle = acc;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(-6, 0, p.r, -1.15, 1.15);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 10;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(-11, 0, p.r * 1.12, -1.18, 1.18);
      ctx.stroke();
    } else if (p.k === 'riptide' || p.k === 'prismatic') {
      const g = ctx.createLinearGradient(-p.r * 2.1, 0, p.r * 1.5, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.55, col);
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.r * 1.6, 0);
      ctx.lineTo(-p.r * 1.6, -p.r * 0.58);
      ctx.lineTo(-p.r * 0.85, 0);
      ctx.lineTo(-p.r * 1.6, p.r * 0.58);
      ctx.closePath();
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, p.r * 1.35);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.32, acc);
      grad.addColorStop(0.7, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 1.35, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _updateRibbon(ribbon, f, fluidSolver) {
    if (!ribbon) return;
    const anchorX = f.x - f.facing * 8;
    const anchorY = f.y - (f.crouching ? 10 : 22);
    ribbon[0].x = anchorX;
    ribbon[0].y = anchorY;

    const segLen = 9.5;
    for (let i = 1; i < ribbon.length; i++) {
      const p = ribbon[i];
      let fvx = -f.vx * 0.14 - f.facing * 65;
      let fvy = 175;
      if (fluidSolver) {
        const fv = fluidSolver.sampleVelocity(p.x, p.y);
        fvx += fv.vx * 0.48;
        fvy += fv.vy * 0.48;
      }
      const vx = (p.x - p.ox) * 0.82 + fvx * 0.0028;
      const vy = (p.y - p.oy) * 0.82 + fvy * 0.0028;
      p.ox = p.x;
      p.oy = p.y;
      p.x += vx;
      p.y += vy;
    }

    for (let iter = 0; iter < 3; iter++) {
      for (let i = 1; i < ribbon.length; i++) {
        const prev = ribbon[i - 1];
        const curr = ribbon[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const d = Math.hypot(dx, dy) || 0.001;
        const diff = (d - segLen) / d;
        curr.x -= dx * diff;
        curr.y -= dy * diff;
      }
    }
  }

  _drawFighter(ctx, f, slot, playerName, isMirrorP2) {
    const def = FIGHTERS[f.fighterId] || FIGHTERS.kairo;
    const col = def.colors.primary;
    const sec = def.colors.secondary;
    const acc = def.colors.accent;
    const isBoss = Boolean(def.isBoss);

    // Dash afterimages
    const trail = this.afterimages[slot];
    if (f.state === 'dash' || (f.state === 'attack' && f.moveId === 'ultimate')) {
      trail.push({ x: f.x, y: f.y, fc: f.facing, cr: f.crouching, life: 11 });
      if (trail.length > 6) trail.shift();
    }
    for (let i = trail.length - 1; i >= 0; i--) {
      const a = trail[i];
      a.life--;
      ctx.save();
      ctx.globalAlpha = (a.life / 11) * 0.36;
      ctx.fillStyle = f.hydroBoosted ? '#ffffff' : col;
      ctx.beginPath();
      ctx.roundRect(a.x - 16, a.y - 34, 32, 68, 12);
      ctx.fill();
      ctx.restore();
      if (a.life <= 0) trail.splice(i, 1);
    }

    // Ground shadow
    const distToFloor = Math.max(0, FLOOR_Y - (f.y + FIGHTER_HEIGHT * 0.5));
    const shadowScale = Math.max(0.35, 1 - distToFloor / 420);
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.46 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(f.x, FLOOR_Y + 3, 29 * shadowScale, 7.5 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Smooth Quadratic Bezier Fluid Scarf / Cape Ribbon
    const ribbon = this.ribbons[slot];
    if (ribbon && ribbon.length > 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let pass = 0; pass < 2; pass++) {
        ctx.strokeStyle = pass === 0 ? col : acc;
        ctx.globalAlpha = pass === 0 ? 0.55 : 0.92;
        ctx.lineWidth = pass === 0 ? 11 : 4.5;
        ctx.beginPath();
        ctx.moveTo(ribbon[0].x, ribbon[0].y);
        for (let i = 1; i < ribbon.length - 1; i++) {
          const xc = (ribbon[i].x + ribbon[i + 1].x) * 0.5;
          const yc = (ribbon[i].y + ribbon[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(ribbon[i].x, ribbon[i].y, xc, yc);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Fighter Articulated Body
    ctx.save();
    ctx.translate(f.x, f.y);

    if (f.invulnTicks > 0 && Math.floor(this.time * 40) % 2 === 0) {
      ctx.globalAlpha = 0.65;
    }

    let tilt = 0;
    if (f.state === 'run') tilt = f.facing * 0.15;
    else if (f.state === 'dash') tilt = f.facing * 0.36;
    else if (f.state === 'hitstun') tilt = -f.facing * 0.27;
    else if (f.state === 'ko') tilt = -f.facing * 1.3;
    ctx.rotate(tilt);

    const crouchFactor = f.crouching ? 0.68 : 1.0;
    const breath = f.state === 'idle' ? Math.sin(this.time * 6 + slot) * 2.2 : 0;
    const runCycle = f.state === 'run' ? Math.sin(this.time * 22) : 0;
    const scaleBody = isBoss ? 1.08 : 1.0;

    ctx.scale(f.facing * scaleBody, crouchFactor * scaleBody);

    // Ultimate-ready or Boss radiant aura
    if (f.meter >= 100 || isBoss) {
      ctx.save();
      const auraGrad = ctx.createRadialGradient(0, -6, 10, 0, -6, isBoss ? 68 : 58);
      auraGrad.addColorStop(0, acc + '44');
      auraGrad.addColorStop(0.55, col + '18');
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, -6, (isBoss ? 68 : 58) + Math.sin(this.time * 10) * 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Aetheron spinning halo behind head
    if (f.fighterId === 'aetheron') {
      ctx.save();
      ctx.translate(0, -30 + breath);
      ctx.rotate(this.time * 1.8);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Articulated Legs (thigh + shin + energy cuff)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Back leg
    ctx.strokeStyle = sec;
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.moveTo(-6, 12);
    ctx.lineTo(-10 - runCycle * 13, 27);
    ctx.lineTo(-14 - runCycle * 15, 41);
    ctx.stroke();
    // Front leg
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(6, 12);
    ctx.lineTo(10 + runCycle * 13, 27);
    ctx.lineTo(12 + runCycle * 15, 41);
    ctx.stroke();

    // Torso Armor Plate
    const hitBright = this.hitFlash[slot] > 0;
    const torsoGrad = ctx.createLinearGradient(-16, -24, 16, 16);
    torsoGrad.addColorStop(0, hitBright ? '#ffffff' : '#1b2b46');
    torsoGrad.addColorStop(1, hitBright ? acc : '#0a101d');
    ctx.fillStyle = torsoGrad;
    ctx.strokeStyle = isMirrorP2 ? '#ffffff' : col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-15, -22 + breath);
    ctx.lineTo(16, -22 + breath);
    ctx.lineTo(11, 14);
    ctx.lineTo(-11, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Shoulder Pauldron Accent
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-16, -23 + breath);
    ctx.lineTo(-5, -26 + breath);
    ctx.lineTo(-9, -14 + breath);
    ctx.closePath();
    ctx.fill();

    // Elemental Chest Core
    ctx.fillStyle = acc;
    ctx.shadowColor = col;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(4, -6 + breath, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Head & Distinct Silhouette Crest
    ctx.fillStyle = hitBright ? '#ffffff' : '#111b2e';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(2, -32 + breath, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = col;
    if (f.fighterId === 'kairo') {
      ctx.beginPath();
      ctx.moveTo(-3, -44 + breath);
      ctx.lineTo(-17, -51 + breath);
      ctx.lineTo(-6, -33 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'pyra') {
      ctx.beginPath();
      ctx.moveTo(4, -42 + breath);
      ctx.lineTo(16, -55 + breath);
      ctx.lineTo(10, -36 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'zephyr') {
      ctx.beginPath();
      ctx.moveTo(-2, -43 + breath);
      ctx.lineTo(-21, -42 + breath);
      ctx.lineTo(-7, -34 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'umbra') {
      ctx.beginPath();
      ctx.moveTo(-7, -42 + breath);
      ctx.lineTo(0, -56 + breath);
      ctx.lineTo(7, -42 + breath);
      ctx.closePath();
      ctx.fill();
      // Orbiting ferro-ink spheres around Umbra
      for (let s = 0; s < 3; s++) {
        const oa = this.time * 3.5 + (s * Math.PI * 2) / 3;
        ctx.fillStyle = s % 2 === 0 ? col : sec;
        ctx.beginPath();
        ctx.arc(Math.cos(oa) * 26, -12 + Math.sin(oa) * 14, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (f.fighterId === 'aetheron') {
      ctx.beginPath();
      ctx.moveTo(-9, -42 + breath);
      ctx.lineTo(2, -57 + breath);
      ctx.lineTo(11, -42 + breath);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing Visor / Eyes
    ctx.fillStyle = f.state === 'hitstun' ? '#ff3b6b' : acc;
    ctx.beginPath();
    ctx.roundRect(4, -35 + breath, 9.5, 4.5, 2);
    ctx.fill();

    // Lead Striking Arm + Tapered Smear Crescent
    let armX = 16;
    let armY = -4 + breath;
    if (f.state === 'attack' && f.moveId) {
      const mv = MOVE_DATA[f.moveId];
      const inActive = mv && f.moveTick >= mv.startup && f.moveTick < mv.startup + mv.active;
      const inWindup = mv && f.moveTick < mv.startup;
      if (inWindup) {
        armX = -9;
        armY = -12 + breath;
      } else if (inActive) {
        armX = f.moveId.includes('up') ? 16 : 38;
        armY = f.moveId.includes('up') ? -39 : (f.moveId.includes('down') ? 18 : -8);
      } else {
        armX = 24;
        armY = -2;
      }
    } else if (f.state === 'guard') {
      armX = 14;
      armY = -14;
    }

    ctx.strokeStyle = acc;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(6, -16 + breath);
    ctx.lineTo(armX, armY);
    ctx.stroke();

    // Tapered glowing crescent slash during active attack frames
    if (f.state === 'attack' && f.moveId && MOVE_DATA[f.moveId]?.damage) {
      const mv = MOVE_DATA[f.moveId];
      if (f.moveTick >= mv.startup && f.moveTick <= mv.startup + mv.active + 2) {
        ctx.save();
        const isHeavy = f.moveId.includes('heavy') || f.moveId === 'light3';
        const rad = f.moveId.includes('up') ? 44 : (f.moveId.includes('down') ? 46 : mv.rangeX * 0.72);
        const cx = 14;
        const cy = f.moveId.includes('up') ? -24 : (f.moveId.includes('down') ? 12 : -8);
        const a0 = f.moveId.includes('up') ? -Math.PI * 0.92 : (f.moveId.includes('down') ? -0.3 : -0.92);
        const a1 = f.moveId.includes('up') ? -0.04 : (f.moveId.includes('down') ? Math.PI * 0.68 : 0.92);

        ctx.strokeStyle = col;
        ctx.lineWidth = isHeavy ? 14 : 9;
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, a0, a1);
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = isHeavy ? 5 : 3;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(cx + 2, cy, rad, a0 + 0.1, a1 - 0.1);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();

    // Hydrodynamic Guard Dome
    if (f.state === 'guard' || f.state === 'blockstun') {
      ctx.save();
      const r = 54;
      const gGrad = ctx.createRadialGradient(f.x, f.y, 14, f.x, f.y, r);
      gGrad.addColorStop(0, 'rgba(125, 249, 255, 0.05)');
      gGrad.addColorStop(0.78, col + '3a');
      gGrad.addColorStop(1, acc + 'bb');
      ctx.fillStyle = gGrad;
      ctx.strokeStyle = acc;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Player Slot Tag above fighter
    ctx.save();
    const tagY = f.y - (f.crouching ? 44 : 64);
    const label = playerName ? playerName.slice(0, 14) : `P${slot + 1}`;
    ctx.font = '800 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = slot === 0 ? '#67e8f9' : (isBoss ? '#ffd166' : '#fda4af');
    ctx.fillText(label, f.x, tagY - 7);
    ctx.beginPath();
    ctx.moveTo(f.x - 5, tagY - 3);
    ctx.lineTo(f.x + 5, tagY - 3);
    ctx.lineTo(f.x, tagY + 3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawHitboxes(ctx, fighters) {
    ctx.save();
    for (const f of fighters) {
      const halfW = FIGHTER_WIDTH * 0.5;
      const halfH = (f.crouching ? FIGHTER_CROUCH_HEIGHT : FIGHTER_HEIGHT) * 0.5;
      ctx.strokeStyle = 'rgba(0, 255, 136, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(f.x - halfW, f.y - halfH, FIGHTER_WIDTH, halfH * 2);

      if (f.state === 'attack' && f.moveId) {
        const mv = MOVE_DATA[f.moveId];
        if (mv && mv.damage && f.moveTick >= mv.startup && f.moveTick < mv.startup + mv.active) {
          const hbX = f.x + f.facing * (mv.rangeX * 0.5 + 10) - mv.rangeX * 0.5;
          const hbY = f.y + (mv.offsetY || 0) - mv.rangeY * 0.5;
          ctx.fillStyle = 'rgba(255, 50, 90, 0.35)';
          ctx.strokeStyle = '#ff325a';
          ctx.fillRect(hbX, hbY, mv.rangeX, mv.rangeY);
          ctx.strokeRect(hbX, hbY, mv.rangeX, mv.rangeY);
        }
      }
    }
    ctx.restore();
  }

  _updateAndDrawParticles(ctx, fluidSolver) {
    ctx.save();
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life--;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (fluidSolver) {
        const fv = fluidSolver.sampleVelocity(p.x, p.y);
        p.vx = p.vx * 0.94 + fv.vx * 0.14;
        p.vy = p.vy * 0.94 + fv.vy * 0.14 + 3.5;
      } else {
        p.vx *= 0.95;
        p.vy *= 0.95;
      }
      p.x += p.vx * (1 / 60);
      p.y += p.vy * (1 / 60);
      const alpha = Math.min(1, p.life / 16);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _updateAndDrawSparks(ctx) {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life--;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      const ox = s.x;
      const oy = s.y;
      s.x += s.vx * (1 / 60);
      s.y += s.vy * (1 / 60);
      s.vx *= 0.88;
      s.vy *= 0.88;
      ctx.globalAlpha = s.life / s.maxLife;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  _updateAndDrawRings(ctx) {
    ctx.save();
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life--;
      if (r.life <= 0) {
        this.rings.splice(i, 1);
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      const rad = 10 + (r.maxR - 10) * (1 - (1 - prog) * (1 - prog));
      ctx.globalAlpha = (1 - prog) * 0.92;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * (1 - prog * 0.6);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _updateAndDrawFloatingTexts(ctx) {
    ctx.save();
    ctx.textAlign = 'center';
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life--;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * (1 / 60);
      ft.vy *= 0.92;
      ctx.globalAlpha = Math.min(1, ft.life / 14);
      ctx.font = `900 ${ft.size}px system-ui, -apple-system, sans-serif`;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
      ctx.lineWidth = 4.5;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
