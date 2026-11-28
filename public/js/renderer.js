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
} from '/shared/constants.js';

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

    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.afterimages = [[], []];
    this.ribbons = [this._createRibbon(340, 560), this._createRibbon(940, 560)];

    this.time = 0;
  }

  _createRibbon(x, y) {
    const pts = [];
    for (let i = 0; i < 7; i++) {
      pts.push({ x: x - i * 8, y: y + i * 2, ox: x - i * 8, oy: y + i * 2 });
    }
    return pts;
  }

  resetEffects() {
    this.particles = [];
    this.rings = [];
    this.floatingTexts = [];
    this.afterimages = [[], []];
    this.shakeAmount = 0;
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
    this.shakeAmount = Math.min(22, Math.max(this.shakeAmount, amount));
  }

  spawnRing(x, y, maxR, color, lineWidth = 4, duration = 22) {
    this.rings.push({ x, y, r: 10, maxR, color, lineWidth, life: duration, maxLife: duration });
  }

  spawnFloatingText(x, y, text, color = '#ffffff', size = 20) {
    this.floatingTexts.push({
      x,
      y,
      vy: -65,
      text,
      color,
      size,
      life: 44,
      maxLife: 44
    });
  }

  spawnParticles(x, y, count, color, speed = 260, size = 3.5) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length > 260) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.85) * speed;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        color,
        size: size * (0.65 + Math.random() * 0.7),
        life: 24 + Math.random() * 28,
        maxLife: 52
      });
    }
  }

  handleGameEvents(events, fighters) {
    if (!events || !events.length) return;
    for (const ev of events) {
      if (ev.kind === 'hit') {
        const attacker = fighters[ev.attackerSlot];
        const col = FIGHTERS[attacker?.fighterId || 'kairo']?.colors.accent || '#ffffff';
        this.spawnParticles(ev.x, ev.y, ev.heavy ? 18 : 10, col, ev.heavy ? 420 : 270, ev.heavy ? 4.5 : 3);
        this.spawnRing(ev.x, ev.y, ev.heavy ? 95 : 58, col, ev.heavy ? 5 : 3, 18);
        this.spawnFloatingText(ev.x, ev.y - 24, `-${ev.damage}`, ev.heavy ? '#ffe07d' : '#ffffff', ev.heavy ? 24 : 18);
        this.addShake(ev.heavy ? 10 : 4);
      } else if (ev.kind === 'parry') {
        this.spawnParticles(ev.x, ev.y, 22, '#a8f9ff', 440, 4);
        this.spawnRing(ev.x, ev.y, 130, '#ffffff', 6, 24);
        this.spawnRing(ev.x, ev.y, 90, '#00e5ff', 4, 18);
        this.spawnFloatingText(ev.x, ev.y - 36, 'PARRY!', '#7df9ff', 24);
        this.addShake(9);
      } else if (ev.kind === 'block') {
        this.spawnParticles(ev.x, ev.y, 6, '#90b4ce', 180, 2.5);
        this.spawnRing(ev.x, ev.y, 44, '#88d4ff', 2.5, 12);
      } else if (ev.kind === 'hydroBoost') {
        this.spawnParticles(ev.x, ev.y, 14, '#7df9ff', 300, 3.5);
        this.spawnFloatingText(ev.x, ev.y - 36, 'HYDRO BOOST!', '#52f7ff', 17);
      } else if (ev.kind === 'wallBounce') {
        this.spawnRing(ev.x, ev.y, 105, '#ffbe55', 5, 20);
        this.spawnFloatingText(ev.x, ev.y - 30, 'WALL BOUNCE!', '#ffd166', 20);
        this.addShake(11);
      } else if (ev.kind === 'explosion') {
        const c = ev.rgb ? `rgb(${Math.round(ev.rgb[0] * 255)}, ${Math.round(ev.rgb[1] * 255)}, ${Math.round(ev.rgb[2] * 255)})` : '#ff9944';
        this.spawnParticles(ev.x, ev.y, 20, c, 460, 4.5);
        this.spawnRing(ev.x, ev.y, 135, c, 5, 24);
        this.addShake(9);
      } else if (ev.kind === 'ultimate') {
        const col = FIGHTERS[ev.fighterId]?.colors.primary || '#ffffff';
        this.spawnRing(ev.x, ev.y, 220, col, 7, 30);
        this.spawnRing(ev.x, ev.y, 140, '#ffffff', 4, 24);
        this.addShake(14);
      } else if (ev.kind === 'roundEnd' && ev.reason === 'KO') {
        this.addShake(18);
      }
    }
  }

  /**
   * Render full frame: stage -> fluid field -> vortices -> particles -> fighters -> projectiles -> FX.
   */
  render(state, fluidSolver, options = {}) {
    this.time += 1 / 60;
    const ctx = this.ctx;
    const stage = STAGES[state.stageId] || STAGES.sanctum;

    // Update camera shake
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

    // 1. Background Stage
    this._drawStageBackground(ctx, stage, state.tick || 0);

    // 2. Real-time Eulerian Fluid Field
    if (fluidSolver) {
      this._drawFluidField(ctx, fluidSolver);
      if (this.showVectors) {
        this._drawFluidVectors(ctx, fluidSolver);
      }
    }

    // 3. Stage Floor & Platforms (drawn cleanly over deep background fluid glow)
    this._drawStageGeometry(ctx, stage, state.tick || 0);

    // 4. Persistent Vortices / Fluid Zones
    if (state.vortices) {
      for (const v of state.vortices) {
        this._drawVortex(ctx, v);
      }
    }

    // 5. Advected Fluid Particles
    this._updateAndDrawParticles(ctx, fluidSolver);

    // 6. Fighters & Fluid Ribbons
    if (state.fighters) {
      for (let i = 0; i < state.fighters.length; i++) {
        const f = state.fighters[i];
        this._updateRibbon(this.ribbons[i], f, fluidSolver);
        this._drawFighter(ctx, f, i, options.playerNames?.[i], options.isMirror && i === 1);
      }
    }

    // 7. Projectiles
    if (state.projectiles) {
      for (const p of state.projectiles) {
        this._drawProjectile(ctx, p);
      }
    }

    // 8. Optional Hitbox Debug Overlay
    if (this.showHitboxes && state.fighters) {
      this._drawHitboxes(ctx, state.fighters);
    }

    // 9. Expanding Shockwave Rings & Floating Numbers
    this._updateAndDrawRings(ctx);
    this._updateAndDrawFloatingTexts(ctx);

    // 10. Dramatic KO Vignette
    if (state.slowMoTicks > 0) {
      const alpha = Math.min(0.42, (state.slowMoTicks / 42) * 0.42);
      const grad = ctx.createRadialGradient(
        WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5, 180,
        WORLD_WIDTH * 0.5, WORLD_HEIGHT * 0.5, 760
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(255, 40, 80, ${alpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    }

    ctx.restore();
  }

  /**
   * Ambient menu background rendering when not in active match.
   */
  renderMenuFluid(fluidSolver) {
    this.time += 1 / 60;
    const ctx = this.ctx;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_HEIGHT);
    bgGrad.addColorStop(0, '#040814');
    bgGrad.addColorStop(0.55, '#071326');
    bgGrad.addColorStop(1, '#040a16');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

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

    // Subtle architectural grid & ambient glow columns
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

    // Arena Boundary energy walls
    const wallGradL = ctx.createLinearGradient(0, 0, WALL_LEFT + 18, 0);
    wallGradL.addColorStop(0, t.platformGlow + '55');
    wallGradL.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wallGradL;
    ctx.fillRect(0, 0, WALL_LEFT + 18, FLOOR_Y);

    const wallGradR = ctx.createLinearGradient(WALL_RIGHT - 18, 0, WORLD_WIDTH, 0);
    wallGradR.addColorStop(0, 'rgba(0,0,0,0)');
    wallGradR.addColorStop(1, t.platformGlow + '55');
    ctx.fillStyle = wallGradR;
    ctx.fillRect(WALL_RIGHT - 18, 0, WORLD_WIDTH - WALL_RIGHT + 18, FLOOR_Y);

    // Subtle vertical boundary lines
    ctx.strokeStyle = t.platformGlow + '88';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WALL_LEFT, 24);
    ctx.lineTo(WALL_LEFT, FLOOR_Y);
    ctx.moveTo(WALL_RIGHT, 24);
    ctx.lineTo(WALL_RIGHT, FLOOR_Y);
    ctx.stroke();

    // Ambient vent telegraphs in background
    for (const vent of stage.vents) {
      const cyc = (tick + vent.phase) % vent.interval;
      const active = cyc < vent.duration;
      const warning = cyc > vent.interval - 35;
      if (active || warning) {
        const pulse = active ? 0.55 + Math.sin(tick * 0.4) * 0.25 : 0.22;
        const r = vent.radius * (active ? 1.15 : 0.8);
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

  _drawFluidField(ctx, fluid) {
    const cols = fluid.cols;
    const rows = fluid.rows;
    // Ensure offscreen matches fluid dims
    if (cols !== this.fluidCols || rows !== this.fluidRows) {
      this.setFluidQuality(cols >= 140);
      if (cols !== this.fluidCols || rows !== this.fluidRows) {
        this.fluidCols = cols;
        this.fluidRows = rows;
        this.offCanvas.width = cols;
        this.offCanvas.height = rows;
        this.imgData = this.offCtx.createImageData(cols, rows);
        this.buf32 = new Uint32Array(this.imgData.data.buffer);
      }
    }

    const rArr = fluid.r;
    const gArr = fluid.g;
    const bArr = fluid.b;
    const uArr = fluid.u;
    const vArr = fluid.v;
    const inkArr = fluid.ink;
    const buf32 = this.buf32;
    const len = cols * rows;

    for (let i = 0; i < len; i++) {
      const dr = rArr[i];
      const dg = gArr[i];
      const db = bArr[i];
      const speed2 = uArr[i] * uArr[i] + vArr[i] * vArr[i];
      const ink = inkArr[i];

      // Skip nearly empty cells fast
      if (dr + dg + db < 0.015 && speed2 < 1.2 && ink < 0.02) {
        buf32[i] = 0;
        continue;
      }

      // Whitecap foam glow on turbulent velocity peaks
      const foam = Math.min(0.45, speed2 * 0.0022);
      const r = Math.min(255, ((dr * 1.15 + foam) * 235) | 0);
      const g = Math.min(255, ((dg * 1.15 + foam * 1.05) * 235) | 0);
      const b = Math.min(255, ((db * 1.15 + foam * 1.15) * 240) | 0);

      const intensity = Math.max(dr, dg, db) + foam * 0.9 + ink * 0.35;
      const a = Math.min(235, (intensity * 210) | 0);

      if (IS_LITTLE_ENDIAN) {
        buf32[i] = (a << 24) | (b << 16) | (g << 8) | r;
      } else {
        buf32[i] = (r << 24) | (g << 16) | (b << 8) | a;
      }
    }

    this.offCtx.putImageData(this.imgData, 0, 0);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.globalCompositeOperation = 'screen';
    ctx.drawImage(this.offCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    // Subtle second bloom pass for luminous fluid crests
    ctx.globalAlpha = 0.4;
    ctx.drawImage(this.offCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }

  _drawFluidVectors(ctx, fluid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 240, 255, 0.55)';
    ctx.lineWidth = 1.2;
    const stepX = 40;
    const stepY = 40;
    ctx.beginPath();
    for (let y = 40; y < WORLD_HEIGHT - 40; y += stepY) {
      for (let x = 40; x < WORLD_WIDTH - 40; x += stepX) {
        const vel = fluid.sampleVelocity(x, y);
        const spd = Math.hypot(vel.vx, vel.vy);
        if (spd < 28) continue;
        const scale = Math.min(26, spd * 0.032);
        const dx = (vel.vx / spd) * scale;
        const dy = (vel.vy / spd) * scale;
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx, y + dy);
        // Arrow head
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

  _drawStageGeometry(ctx, stage, tick) {
    const t = stage.theme;

    // Main floor slab
    const floorGrad = ctx.createLinearGradient(0, FLOOR_Y, 0, WORLD_HEIGHT);
    floorGrad.addColorStop(0, t.floorTop);
    floorGrad.addColorStop(1, t.floorBottom);
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, FLOOR_Y, WORLD_WIDTH, WORLD_HEIGHT - FLOOR_Y);

    // Glowing floor trim line
    ctx.fillStyle = t.platformGlow;
    ctx.fillRect(WALL_LEFT, FLOOR_Y, WALL_RIGHT - WALL_LEFT, 3);

    // Subtle animated fluid shimmer ripples below the floor line
    ctx.save();
    ctx.strokeStyle = t.platformGlow + '33';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = WALL_LEFT; x <= WALL_RIGHT; x += 24) {
      const yOff = Math.sin(x * 0.03 + tick * 0.06) * 4;
      if (x === WALL_LEFT) ctx.moveTo(x, FLOOR_Y + 26 + yOff);
      else ctx.lineTo(x, FLOOR_Y + 26 + yOff);
    }
    ctx.stroke();
    ctx.restore();

    // Elevated one-way platforms
    for (const plat of stage.platforms) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.fillRect(plat.x + 4, plat.y + 6, plat.w, 12);

      const pGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + 12);
      pGrad.addColorStop(0, t.platformColor);
      pGrad.addColorStop(1, '#09111f');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.roundRect(plat.x, plat.y, plat.w, 12, 4);
      ctx.fill();

      ctx.fillStyle = t.platformGlow;
      ctx.fillRect(plat.x + 3, plat.y, plat.w - 6, 3);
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
    ctx.globalAlpha = Math.min(0.85, lifePct * 1.2);

    // Radial glow
    const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, v.radius);
    grad.addColorStop(0, col2 + '55');
    grad.addColorStop(0.5, col + '26');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, v.radius, 0, Math.PI * 2);
    ctx.fill();

    // Spinning vortex spiral arcs
    const baseAngle = this.time * (v.k === 'implosion' || v.k === 'eventHorizon' ? -7.5 : 8.5);
    for (let ring = 0; ring < 3; ring++) {
      const r = v.radius * (0.28 + ring * 0.24);
      ctx.strokeStyle = ring === 0 ? col2 : col;
      ctx.lineWidth = 3 - ring * 0.6;
      for (let arc = 0; arc < 2; arc++) {
        const a0 = baseAngle * (1 + ring * 0.35) + arc * Math.PI;
        ctx.beginPath();
        ctx.arc(0, 0, r, a0, a0 + Math.PI * 0.58);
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
      // Colossal surging ocean wave!
      const grad = ctx.createLinearGradient(-p.r, 0, p.r, 0);
      grad.addColorStop(0, 'rgba(0, 120, 255, 0.15)');
      grad.addColorStop(0.7, col + 'cc');
      grad.addColorStop(1, '#ffffff');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.r, -Math.PI * 0.65, Math.PI * 0.65);
      ctx.lineTo(-p.r * 0.9, p.r * 0.8);
      ctx.lineTo(-p.r * 0.9, -p.r * 0.8);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(4, 0, p.r * 0.92, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
    } else if (p.k === 'gale') {
      // Crescent aero blade
      ctx.strokeStyle = acc;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(-6, 0, p.r, -1.1, 1.1);
      ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = 9;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(-10, 0, p.r * 1.1, -1.15, 1.15);
      ctx.stroke();
    } else if (p.k === 'riptide') {
      // Pressurized lance spear
      const g = ctx.createLinearGradient(-p.r * 1.8, 0, p.r * 1.4, 0);
      g.addColorStop(0, 'rgba(0,216,255,0)');
      g.addColorStop(0.6, col);
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(p.r * 1.5, 0);
      ctx.lineTo(-p.r * 1.4, -p.r * 0.55);
      ctx.lineTo(-p.r * 0.8, 0);
      ctx.lineTo(-p.r * 1.4, p.r * 0.55);
      ctx.closePath();
      ctx.fill();
    } else {
      // Glowing plasma/ink core orb
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, p.r * 1.25);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.35, acc);
      grad.addColorStop(0.7, col);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, p.r * 1.25, 0, Math.PI * 2);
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
      let fvx = -f.vx * 0.12 - f.facing * 60;
      let fvy = 180;
      if (fluidSolver) {
        const fv = fluidSolver.sampleVelocity(p.x, p.y);
        fvx += fv.vx * 0.45;
        fvy += fv.vy * 0.45;
      }
      const vx = (p.x - p.ox) * 0.82 + fvx * 0.0028;
      const vy = (p.y - p.oy) * 0.82 + fvy * 0.0028;
      p.ox = p.x;
      p.oy = p.y;
      p.x += vx;
      p.y += vy;
    }

    // Distance constraints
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

    // Record dash afterimages
    const trail = this.afterimages[slot];
    if (f.state === 'dash' || (f.state === 'attack' && f.moveId === 'ultimate')) {
      trail.push({ x: f.x, y: f.y, fc: f.facing, cr: f.crouching, life: 10 });
      if (trail.length > 5) trail.shift();
    }
    for (let i = trail.length - 1; i >= 0; i--) {
      const a = trail[i];
      a.life--;
      ctx.save();
      ctx.globalAlpha = (a.life / 10) * 0.32;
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
    ctx.fillStyle = `rgba(0, 0, 0, ${0.42 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(f.x, FLOOR_Y + 3, 28 * shadowScale, 7 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Fluid-simulated scarf / ribbon behind fighter
    const ribbon = this.ribbons[slot];
    if (ribbon) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < ribbon.length - 1; i++) {
        const w = 9 - i * 1.1;
        ctx.strokeStyle = i % 2 === 0 ? col : acc;
        ctx.globalAlpha = 0.88 - i * 0.08;
        ctx.lineWidth = Math.max(2, w);
        ctx.beginPath();
        ctx.moveTo(ribbon[i].x, ribbon[i].y);
        ctx.lineTo(ribbon[i + 1].x, ribbon[i + 1].y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Fighter Articulated Body
    ctx.save();
    ctx.translate(f.x, f.y);

    // Invulnerability flicker
    if (f.invulnTicks > 0 && Math.floor(this.time * 40) % 2 === 0) {
      ctx.globalAlpha = 0.65;
    }

    // Tilt / rotation for dash, run, hitstun, or KO
    let tilt = 0;
    if (f.state === 'run') tilt = f.facing * 0.14;
    else if (f.state === 'dash') tilt = f.facing * 0.34;
    else if (f.state === 'hitstun') tilt = -f.facing * 0.25;
    else if (f.state === 'ko') tilt = -f.facing * 1.25;
    ctx.rotate(tilt);

    const crouchFactor = f.crouching ? 0.68 : 1.0;
    const breath = f.state === 'idle' ? Math.sin(this.time * 6 + slot) * 2 : 0;
    const runCycle = f.state === 'run' ? Math.sin(this.time * 22) : 0;

    ctx.scale(f.facing, crouchFactor);

    // Aura glow when meter = 100% (Ultimate Ready!)
    if (f.meter >= 100) {
      ctx.save();
      const auraGrad = ctx.createRadialGradient(0, 0, 12, 0, 0, 56);
      auraGrad.addColorStop(0, acc + '44');
      auraGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 56 + Math.sin(this.time * 12) * 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Legs
    ctx.lineCap = 'round';
    ctx.strokeStyle = sec;
    ctx.lineWidth = 9;
    // Back leg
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

    // Torso armor
    const torsoGrad = ctx.createLinearGradient(-16, -24, 16, 16);
    torsoGrad.addColorStop(0, '#18243a');
    torsoGrad.addColorStop(1, '#0b101d');
    ctx.fillStyle = torsoGrad;
    ctx.strokeStyle = isMirrorP2 ? '#ffffff' : col;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-14, -22 + breath);
    ctx.lineTo(15, -22 + breath);
    ctx.lineTo(11, 14);
    ctx.lineTo(-11, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Elemental Chest Core
    ctx.fillStyle = acc;
    ctx.beginPath();
    ctx.arc(3, -6 + breath, 5, 0, Math.PI * 2);
    ctx.fill();

    // Head & Distinct Silhouette Crest
    ctx.fillStyle = '#121b2e';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(2, -32 + breath, 12.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Fighter-specific helmet/crest flair
    ctx.fillStyle = col;
    if (f.fighterId === 'kairo') {
      // Fin crest
      ctx.beginPath();
      ctx.moveTo(-4, -44 + breath);
      ctx.lineTo(-15, -50 + breath);
      ctx.lineTo(-6, -33 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'pyra') {
      // Twin solar horns
      ctx.beginPath();
      ctx.moveTo(5, -42 + breath);
      ctx.lineTo(15, -54 + breath);
      ctx.lineTo(10, -37 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'zephyr') {
      // Swept aero hood wing
      ctx.beginPath();
      ctx.moveTo(-2, -43 + breath);
      ctx.lineTo(-19, -42 + breath);
      ctx.lineTo(-7, -34 + breath);
      ctx.closePath();
      ctx.fill();
    } else if (f.fighterId === 'umbra') {
      // High collar & crown spikes
      ctx.beginPath();
      ctx.moveTo(-6, -42 + breath);
      ctx.lineTo(0, -54 + breath);
      ctx.lineTo(6, -42 + breath);
      ctx.closePath();
      ctx.fill();
    }

    // Glowing Visor / Eyes
    ctx.fillStyle = f.state === 'hitstun' ? '#ff4466' : acc;
    ctx.beginPath();
    ctx.roundRect(4, -35 + breath, 9, 4.5, 2);
    ctx.fill();

    // Lead Striking Arm + Attack Slash Arcs
    let armX = 16;
    let armY = -4 + breath;
    if (f.state === 'attack' && f.moveId) {
      const mv = MOVE_DATA[f.moveId];
      const inActive = mv && f.moveTick >= mv.startup && f.moveTick < mv.startup + mv.active;
      const inWindup = mv && f.moveTick < mv.startup;
      if (inWindup) {
        armX = -8;
        armY = -12 + breath;
      } else if (inActive) {
        armX = f.moveId.includes('up') ? 16 : 36;
        armY = f.moveId.includes('up') ? -38 : (f.moveId.includes('down') ? 18 : -8);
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

    // Attack Crescent / Fluid Slash Visual
    if (f.state === 'attack' && f.moveId && MOVE_DATA[f.moveId]?.damage) {
      const mv = MOVE_DATA[f.moveId];
      if (f.moveTick >= mv.startup && f.moveTick <= mv.startup + mv.active + 2) {
        ctx.save();
        ctx.strokeStyle = acc;
        ctx.lineWidth = f.moveId.includes('heavy') || f.moveId === 'light3' ? 7 : 4.5;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        if (f.moveId.includes('up')) {
          ctx.arc(16, -24, 42, -Math.PI * 0.9, -0.05);
        } else if (f.moveId.includes('down')) {
          ctx.arc(20, 12, 44, -0.25, Math.PI * 0.65);
        } else {
          ctx.arc(14, -8, mv.rangeX * 0.68, -0.85, 0.85);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();

    // Hydrodynamic Guard Dome (drawn unscaled in world space)
    if (f.state === 'guard' || f.state === 'blockstun') {
      ctx.save();
      const r = 52;
      const gGrad = ctx.createRadialGradient(f.x, f.y, 16, f.x, f.y, r);
      gGrad.addColorStop(0, 'rgba(125, 249, 255, 0.04)');
      gGrad.addColorStop(0.8, col + '33');
      gGrad.addColorStop(1, acc + 'aa');
      ctx.fillStyle = gGrad;
      ctx.strokeStyle = acc;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Player Slot Tag above fighter
    ctx.save();
    const tagY = f.y - (f.crouching ? 44 : 62);
    const label = playerName ? playerName.slice(0, 12) : `P${slot + 1}`;
    ctx.font = '700 12px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = slot === 0 ? '#67e8f9' : '#fda4af';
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
      ctx.globalAlpha = (1 - prog) * 0.9;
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
      ctx.font = `800 ${ft.size}px system-ui, -apple-system, sans-serif`;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }
}
