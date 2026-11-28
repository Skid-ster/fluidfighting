import { WORLD_WIDTH, WORLD_HEIGHT } from './constants.js';

/**
 * Real-time 2D Eulerian Navier-Stokes Stable Fluids Solver (Jos Stam method + Vorticity Confinement).
 * Used at 48x27 on the authoritative server for hydrodynamic combat physics,
 * and at 160x90 (or 128x72) on the client for high-resolution fluid rendering & ribbon advection.
 */
export class FluidSolver {
  /**
   * @param {number} cols Grid columns (e.g. 48 server / 160 client)
   * @param {number} rows Grid rows (e.g. 27 server / 90 client)
   * @param {object} [options]
   */
  constructor(cols = 48, rows = 27, options = {}) {
    this.cols = cols;
    this.rows = rows;
    this.size = cols * rows;

    this.cellW = WORLD_WIDTH / cols;
    this.cellH = WORLD_HEIGHT / rows;

    this.iterations = options.iterations ?? 6;
    this.vorticity = options.vorticity ?? 2.6;
    this.velDamping = options.velDamping ?? 0.992;
    this.dyeDamping = options.dyeDamping ?? 0.985;
    this.trackDye = options.trackDye ?? true;

    this.u = new Float32Array(this.size);
    this.v = new Float32Array(this.size);
    this.uPrev = new Float32Array(this.size);
    this.vPrev = new Float32Array(this.size);

    this.div = new Float32Array(this.size);
    this.p = new Float32Array(this.size);
    this.curl = new Float32Array(this.size);

    if (this.trackDye) {
      this.r = new Float32Array(this.size);
      this.g = new Float32Array(this.size);
      this.b = new Float32Array(this.size);
      this.rPrev = new Float32Array(this.size);
      this.gPrev = new Float32Array(this.size);
      this.bPrev = new Float32Array(this.size);
    }

    // Track heavy viscous ink density separately (can slow enemies slightly in ink pools)
    this.ink = new Float32Array(this.size);
    this.inkPrev = new Float32Array(this.size);
  }

  clear() {
    this.u.fill(0);
    this.v.fill(0);
    this.uPrev.fill(0);
    this.vPrev.fill(0);
    this.div.fill(0);
    this.p.fill(0);
    this.curl.fill(0);
    this.ink.fill(0);
    this.inkPrev.fill(0);
    if (this.trackDye) {
      this.r.fill(0);
      this.g.fill(0);
      this.b.fill(0);
      this.rPrev.fill(0);
      this.gPrev.fill(0);
      this.bPrev.fill(0);
    }
  }

  idx(x, y) {
    return y * this.cols + x;
  }

  /**
   * Inject velocity and optional dye at world coordinates.
   */
  addImpulse(worldX, worldY, vx, vy, radius = 60, rgb = null, dyeAmount = 1.0, inkAmount = 0) {
    const cx = worldX / this.cellW;
    const cy = worldY / this.cellH;
    const rx = Math.max(1.2, radius / this.cellW);
    const ry = Math.max(1.2, radius / this.cellH);
    const rMax = Math.ceil(Math.max(rx, ry));

    const minX = Math.max(1, Math.floor(cx - rMax));
    const maxX = Math.min(this.cols - 2, Math.ceil(cx + rMax));
    const minY = Math.max(1, Math.floor(cy - rMax));
    const maxY = Math.min(this.rows - 2, Math.ceil(cy + rMax));

    // Scale world px/s into grid cells/sec
    const gu = vx / this.cellW;
    const gv = vy / this.cellH;
    const invRx2 = 1 / (rx * rx);
    const invRy2 = 1 / (ry * ry);

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const dy2 = dy * dy * invRy2;
      if (dy2 >= 1) continue;
      const rowOffset = y * this.cols;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const dist2 = dx * dx * invRx2 + dy2;
        if (dist2 >= 1) continue;
        const falloff = (1 - dist2) * (1 - dist2);
        const i = rowOffset + x;

        this.u[i] = clamp(this.u[i] + gu * falloff, -180, 180);
        this.v[i] = clamp(this.v[i] + gv * falloff, -180, 180);

        if (this.trackDye && rgb && dyeAmount > 0) {
          const amt = dyeAmount * falloff;
          this.r[i] = Math.min(2.4, this.r[i] + rgb[0] * amt);
          this.g[i] = Math.min(2.4, this.g[i] + rgb[1] * amt);
          this.b[i] = Math.min(2.4, this.b[i] + rgb[2] * amt);
        }

        if (inkAmount > 0) {
          this.ink[i] = Math.min(2.0, this.ink[i] + inkAmount * falloff);
        }
      }
    }
  }

  /**
   * Inject swirling tangential vortex + inward/outward radial pull.
   */
  addVortex(worldX, worldY, spinStrength, radialStrength, radius, rgb = null, dyeAmount = 0.65, inkAmount = 0) {
    const cx = worldX / this.cellW;
    const cy = worldY / this.cellH;
    const rx = Math.max(1.5, radius / this.cellW);
    const ry = Math.max(1.5, radius / this.cellH);
    const rMax = Math.ceil(Math.max(rx, ry));

    const minX = Math.max(1, Math.floor(cx - rMax));
    const maxX = Math.min(this.cols - 2, Math.ceil(cx + rMax));
    const minY = Math.max(1, Math.floor(cy - rMax));
    const maxY = Math.min(this.rows - 2, Math.ceil(cy + rMax));

    const spinCell = spinStrength / this.cellW;
    const radCell = radialStrength / this.cellW;

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const rowOffset = y * this.cols;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const nx = dx / rx;
        const ny = dy / ry;
        const dist2 = nx * nx + ny * ny;
        if (dist2 >= 1 || dist2 < 0.0001) continue;

        const dist = Math.sqrt(dist2);
        const falloff = (1 - dist) * (1 - dist * 0.4);
        const invLen = 1 / Math.sqrt(dx * dx + dy * dy);
        const dirX = dx * invLen;
        const dirY = dy * invLen;

        // Tangential (-dirY, dirX) + radial (dirX, dirY)
        const fx = (-dirY * spinCell + dirX * radCell) * falloff;
        const fy = (dirX * spinCell + dirY * radCell) * falloff;

        const i = rowOffset + x;
        this.u[i] = clamp(this.u[i] + fx, -180, 180);
        this.v[i] = clamp(this.v[i] + fy, -180, 180);

        if (this.trackDye && rgb && dyeAmount > 0) {
          const ring = Math.sin(dist * Math.PI) * dyeAmount * falloff;
          this.r[i] = Math.min(2.4, this.r[i] + rgb[0] * ring);
          this.g[i] = Math.min(2.4, this.g[i] + rgb[1] * ring);
          this.b[i] = Math.min(2.4, this.b[i] + rgb[2] * ring);
        }

        if (inkAmount > 0) {
          this.ink[i] = Math.min(2.0, this.ink[i] + inkAmount * falloff);
        }
      }
    }
  }

  /**
   * Inject radial shockwave burst (positive = outward explosion, negative = inward suction).
   */
  addRadialBurst(worldX, worldY, strength, radius, rgb = null, dyeAmount = 1.1, inkAmount = 0) {
    this.addVortex(worldX, worldY, strength * 0.15, strength, radius, rgb, dyeAmount, inkAmount);
  }

  /**
   * Apply a structured FluidEvent emitted by the Simulation.
   */
  applyEvent(ev) {
    if (!ev) return;
    if (ev.kind === 'impulse') {
      this.addImpulse(ev.x, ev.y, ev.vx, ev.vy, ev.radius, ev.rgb, ev.dye ?? 1.0, ev.ink ?? 0);
    } else if (ev.kind === 'vortex') {
      this.addVortex(ev.x, ev.y, ev.spin, ev.radial ?? 0, ev.radius, ev.rgb, ev.dye ?? 0.7, ev.ink ?? 0);
    } else if (ev.kind === 'burst') {
      this.addRadialBurst(ev.x, ev.y, ev.strength, ev.radius, ev.rgb, ev.dye ?? 1.0, ev.ink ?? 0);
    }
  }

  /**
   * Advance the Navier-Stokes solver by dt seconds.
   */
  step(dt) {
    // 1. Vorticity Confinement keeps eddies swirling dynamically
    if (this.vorticity > 0) {
      this._applyVorticity(dt);
    }

    // 2. Damp velocity slightly and clear boundary
    const cols = this.cols;
    const rows = this.rows;
    const damp = this.velDamping;
    for (let i = 0; i < this.size; i++) {
      this.u[i] *= damp;
      this.v[i] *= damp;
    }

    // 3. Project velocity to be divergence-free
    this._project();

    // 4. Swap & advect velocity through itself (Semi-Lagrangian)
    this.uPrev.set(this.u);
    this.vPrev.set(this.v);
    this._advect(1, this.u, this.uPrev, this.uPrev, this.vPrev, dt);
    this._advect(2, this.v, this.vPrev, this.uPrev, this.vPrev, dt);

    // 5. Project again to preserve incompressibility
    this._project();

    // 6. Advect dye & ink scalar fields
    this.inkPrev.set(this.ink);
    this._advect(0, this.ink, this.inkPrev, this.u, this.v, dt);
    for (let i = 0; i < this.size; i++) {
      this.ink[i] *= 0.988;
    }

    if (this.trackDye) {
      this.rPrev.set(this.r);
      this.gPrev.set(this.g);
      this.bPrev.set(this.b);

      this._advect(0, this.r, this.rPrev, this.u, this.v, dt);
      this._advect(0, this.g, this.gPrev, this.u, this.v, dt);
      this._advect(0, this.b, this.bPrev, this.u, this.v, dt);

      const dyeDamp = this.dyeDamping;
      for (let i = 0; i < this.size; i++) {
        this.r[i] *= dyeDamp;
        this.g[i] *= dyeDamp;
        this.b[i] *= dyeDamp;
      }
    }
  }

  _applyVorticity(dt) {
    const cols = this.cols;
    const rows = this.rows;
    const u = this.u;
    const v = this.v;
    const curl = this.curl;

    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        const dvdx = (v[i + 1] - v[i - 1]) * 0.5;
        const dudy = (u[i + cols] - u[i - cols]) * 0.5;
        curl[i] = dvdx - dudy;
      }
    }

    const eps = this.vorticity * dt;
    for (let y = 2; y < rows - 2; y++) {
      const row = y * cols;
      for (let x = 2; x < cols - 2; x++) {
        const i = row + x;
        const dwDx = (Math.abs(curl[i + 1]) - Math.abs(curl[i - 1])) * 0.5;
        const dwDy = (Math.abs(curl[i + cols]) - Math.abs(curl[i - cols])) * 0.5;
        const len = Math.sqrt(dwDx * dwDx + dwDy * dwDy) + 1e-5;
        const nx = dwDx / len;
        const ny = dwDy / len;
        const c = curl[i];
        u[i] = clamp(u[i] + (ny * c) * eps, -180, 180);
        v[i] = clamp(v[i] + (-nx * c) * eps, -180, 180);
      }
    }
  }

  _project() {
    const cols = this.cols;
    const rows = this.rows;
    const u = this.u;
    const v = this.v;
    const div = this.div;
    const p = this.p;

    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        div[i] = -0.5 * (u[i + 1] - u[i - 1] + v[i + cols] - v[i - cols]);
        p[i] = 0;
      }
    }
    this._setBoundary(0, div);
    this._setBoundary(0, p);

    for (let k = 0; k < this.iterations; k++) {
      for (let y = 1; y < rows - 1; y++) {
        const row = y * cols;
        for (let x = 1; x < cols - 1; x++) {
          const i = row + x;
          p[i] = (div[i] + p[i - 1] + p[i + 1] + p[i - cols] + p[i + cols]) * 0.25;
        }
      }
      this._setBoundary(0, p);
    }

    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        u[i] -= 0.5 * (p[i + 1] - p[i - 1]);
        v[i] -= 0.5 * (p[i + cols] - p[i - cols]);
      }
    }
    this._setBoundary(1, u);
    this._setBoundary(2, v);
  }

  _advect(b, d, d0, u, v, dt) {
    const cols = this.cols;
    const rows = this.rows;
    const maxX = cols - 1.5;
    const maxY = rows - 1.5;

    for (let y = 1; y < rows - 1; y++) {
      const row = y * cols;
      for (let x = 1; x < cols - 1; x++) {
        const i = row + x;
        let px = x - dt * u[i];
        let py = y - dt * v[i];

        if (px < 0.5) px = 0.5;
        else if (px > maxX) px = maxX;
        if (py < 0.5) py = 0.5;
        else if (py > maxY) py = maxY;

        const x0 = px | 0;
        const y0 = py | 0;
        const x1 = x0 + 1;
        const y1 = y0 + 1;

        const s1 = px - x0;
        const s0 = 1 - s1;
        const t1 = py - y0;
        const t0 = 1 - t1;

        const row0 = y0 * cols;
        const row1 = y1 * cols;

        d[i] =
          s0 * (t0 * d0[row0 + x0] + t1 * d0[row1 + x0]) +
          s1 * (t0 * d0[row0 + x1] + t1 * d0[row1 + x1]);
      }
    }
    this._setBoundary(b, d);
  }

  _setBoundary(b, x) {
    const cols = this.cols;
    const rows = this.rows;

    for (let i = 1; i < cols - 1; i++) {
      x[i] = b === 2 ? -x[cols + i] : x[cols + i];
      const bot = (rows - 1) * cols + i;
      const prevBot = (rows - 2) * cols + i;
      x[bot] = b === 2 ? -x[prevBot] : x[prevBot];
    }

    for (let j = 1; j < rows - 1; j++) {
      const left = j * cols;
      const right = left + cols - 1;
      x[left] = b === 1 ? -x[left + 1] : x[left + 1];
      x[right] = b === 1 ? -x[right - 1] : x[right - 1];
    }

    x[0] = 0.5 * (x[1] + x[cols]);
    x[cols - 1] = 0.5 * (x[cols - 2] + x[2 * cols - 1]);
    const bl = (rows - 1) * cols;
    x[bl] = 0.5 * (x[bl + 1] + x[bl - cols]);
    const br = rows * cols - 1;
    x[br] = 0.5 * (x[br - 1] + x[br - cols]);
  }

  /**
   * Sample fluid velocity in world px/s at world coordinates via bilinear interpolation.
   */
  sampleVelocity(worldX, worldY) {
    const gx = clamp(worldX / this.cellW, 0.5, this.cols - 1.5);
    const gy = clamp(worldY / this.cellH, 0.5, this.rows - 1.5);

    const x0 = gx | 0;
    const y0 = gy | 0;
    const x1 = x0 + 1;
    const y1 = y0 + 1;
    const sx = gx - x0;
    const sy = gy - y0;

    const r0 = y0 * this.cols;
    const r1 = y1 * this.cols;

    const u0 = this.u[r0 + x0] * (1 - sx) + this.u[r0 + x1] * sx;
    const u1 = this.u[r1 + x0] * (1 - sx) + this.u[r1 + x1] * sx;
    const v0 = this.v[r0 + x0] * (1 - sx) + this.v[r0 + x1] * sx;
    const v1 = this.v[r1 + x0] * (1 - sx) + this.v[r1 + x1] * sx;

    return {
      vx: (u0 * (1 - sy) + u1 * sy) * this.cellW,
      vy: (v0 * (1 - sy) + v1 * sy) * this.cellH
    };
  }

  /**
   * Sample viscous ink density [0..2] at world coordinates.
   */
  sampleInk(worldX, worldY) {
    const gx = clamp((worldX / this.cellW) | 0, 1, this.cols - 2);
    const gy = clamp((worldY / this.cellH) | 0, 1, this.rows - 2);
    return this.ink[gy * this.cols + gx];
  }
}

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}
