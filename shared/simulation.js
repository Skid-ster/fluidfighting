import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  WALL_LEFT,
  WALL_RIGHT,
  CEIL_Y,
  FLOOR_Y,
  FIXED_DT,
  FIGHTER_WIDTH,
  FIGHTER_HEIGHT,
  FIGHTER_CROUCH_HEIGHT,
  GRAVITY,
  MAX_FALL_SPEED,
  FAST_FALL_MULT,
  MAX_FLUID_METER,
  ROUND_TIME_SECONDS,
  COUNTDOWN_TICKS,
  ROUND_OVER_TICKS,
  KO_SLOWMO_TICKS,
  INPUT_BITS,
  FIGHTERS,
  STAGES,
  MOVE_DATA
} from './constants.js';
import { FluidSolver } from './fluidSolver.js';

export class Simulation {
  /**
   * @param {object} [options]
   * @param {string} [options.stageId='sanctum']
   * @param {string[]} [options.fighterIds=['kairo', 'pyra']]
   * @param {number} [options.roundsToWin=2]
   * @param {boolean} [options.trainingMode=false]
   * @param {boolean} [options.infiniteMeter=false]
   * @param {boolean} [options.useFluidSolver=true]
   */
  constructor(options = {}) {
    this.stageId = STAGES[options.stageId] ? options.stageId : 'sanctum';
    this.stage = STAGES[this.stageId];
    this.roundsToWin = options.roundsToWin ?? 2;
    this.trainingMode = Boolean(options.trainingMode);
    this.infiniteMeter = Boolean(options.infiniteMeter);

    const f0 = FIGHTERS[options.fighterIds?.[0]] ? options.fighterIds[0] : 'kairo';
    const f1 = FIGHTERS[options.fighterIds?.[1]] ? options.fighterIds[1] : 'pyra';
    this.fighterMods = options.fighterMods || [{}, {}];

    this.fluid = options.useFluidSolver !== false
      ? new FluidSolver(48, 27, { iterations: 5, vorticity: 2.5, trackDye: false })
      : null;

    this.tick = 0;
    this.round = 1;
    this.phase = this.trainingMode ? 'fighting' : 'countdown';
    this.phaseTimer = this.trainingMode ? 0 : COUNTDOWN_TICKS;
    this.roundTimerTicks = ROUND_TIME_SECONDS * 60;
    this.hitstopTicks = 0;
    this.slowMoTicks = 0;
    this.winnerSlot = -1;
    this.roundWinnerSlot = -1;

    this.nextEntityId = 1;
    this.projectiles = [];
    this.vortices = [];
    this.fluidEvents = [];
    this.gameEvents = [];

    this.fighters = [
      this._createFighter(0, f0),
      this._createFighter(1, f1)
    ];

    this.resetRound(true);
  }

  _createFighter(slot, fighterId) {
    const def = FIGHTERS[fighterId] || FIGHTERS.kairo;
    const rawMod = this.fighterMods?.[slot] || {};
    const mods = {
      dmgMult: rawMod.dmgMult ?? 1,
      takenMult: rawMod.takenMult ?? 1,
      meterMult: rawMod.meterMult ?? 1,
      lifestealPct: rawMod.lifestealPct ?? 0,
      maxHpMult: rawMod.maxHpMult ?? 1,
      maxHpBonus: rawMod.maxHpBonus ?? 0,
      cdMult: rawMod.cdMult ?? 1,
      speedMult: rawMod.speedMult ?? 1
    };
    const effectiveMaxHp = Math.round(def.maxHp * mods.maxHpMult + mods.maxHpBonus);
    return {
      slot,
      fighterId: def.id,
      mods,
      x: slot === 0 ? 340 : 940,
      y: FLOOR_Y - FIGHTER_HEIGHT * 0.5,
      vx: 0,
      vy: 0,
      facing: slot === 0 ? 1 : -1,
      hp: effectiveMaxHp,
      maxHp: effectiveMaxHp,
      meter: this.trainingMode && this.infiniteMeter ? MAX_FLUID_METER : 25,
      roundsWon: 0,
      grounded: true,
      crouching: false,
      jumpsLeft: 2,
      state: 'idle',
      stateTick: 0,
      moveId: null,
      moveTick: 0,
      moveHitConfirmed: false,
      hitstunTicks: 0,
      blockstunTicks: 0,
      invulnTicks: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirY: 0,
      hydroBoosted: false,
      guardStartTick: -999,
      special1Cd: 0,
      special2Cd: 0,
      wallBounceAvail: true,
      comboCount: 0,
      comboDamage: 0,
      comboDisplayTimer: 0,
      comboHitsTaken: 0,
      prevMask: 0,
      bufferedAttack: null,
      bufferTicks: 0,
      dropPlatformTicks: 0,
      fluidPushVx: 0,
      fluidPushVy: 0,
      inkSlow: 0,
      // Match statistics
      totalDamageDealt: 0,
      parriesLanded: 0,
      hydroBoostsLanded: 0,
      maxComboDealt: 0
    };
  }

  resetRound(isFirstRound = false) {
    if (isFirstRound) {
      this.round = 1;
      this.winnerSlot = -1;
      this.fighters[0].roundsWon = 0;
      this.fighters[1].roundsWon = 0;
      this.fighters[0].totalDamageDealt = 0;
      this.fighters[1].totalDamageDealt = 0;
      this.fighters[0].parriesLanded = 0;
      this.fighters[1].parriesLanded = 0;
      this.fighters[0].hydroBoostsLanded = 0;
      this.fighters[1].hydroBoostsLanded = 0;
      this.fighters[0].maxComboDealt = 0;
      this.fighters[1].maxComboDealt = 0;
    }

    this.roundWinnerSlot = -1;
    this.roundTimerTicks = ROUND_TIME_SECONDS * 60;
    this.hitstopTicks = 0;
    this.slowMoTicks = 0;
    this.projectiles = [];
    this.vortices = [];
    if (this.fluid) this.fluid.clear();

    this.phase = this.trainingMode ? 'fighting' : 'countdown';
    this.phaseTimer = this.trainingMode ? 0 : COUNTDOWN_TICKS;

    for (const f of this.fighters) {
      const def = FIGHTERS[f.fighterId];
      const effectiveMaxHp = Math.round(def.maxHp * (f.mods?.maxHpMult ?? 1) + (f.mods?.maxHpBonus ?? 0));
      f.x = f.slot === 0 ? 340 : 940;
      f.y = FLOOR_Y - FIGHTER_HEIGHT * 0.5;
      f.vx = 0;
      f.vy = 0;
      f.facing = f.slot === 0 ? 1 : -1;
      f.hp = effectiveMaxHp;
      f.maxHp = effectiveMaxHp;
      if (isFirstRound) {
        f.meter = this.trainingMode && this.infiniteMeter ? MAX_FLUID_METER : 25;
      } else {
        // Carry over meter + small comeback boost!
        f.meter = Math.min(MAX_FLUID_METER, f.meter + 15);
      }
      f.grounded = true;
      f.crouching = false;
      f.jumpsLeft = 2;
      f.state = 'idle';
      f.stateTick = 0;
      f.moveId = null;
      f.moveTick = 0;
      f.moveHitConfirmed = false;
      f.hitstunTicks = 0;
      f.blockstunTicks = 0;
      f.invulnTicks = 0;
      f.dashCooldown = 0;
      f.hydroBoosted = false;
      f.special1Cd = 0;
      f.special2Cd = 0;
      f.wallBounceAvail = true;
      f.comboCount = 0;
      f.comboDamage = 0;
      f.comboDisplayTimer = 0;
      f.comboHitsTaken = 0;
      f.bufferedAttack = null;
      f.bufferTicks = 0;
      f.dropPlatformTicks = 0;
      f.fluidPushVx = 0;
      f.fluidPushVy = 0;
      f.inkSlow = 0;
    }

    // Seed an attractive opening fluid swirl in the center
    this._emitFluid({
      kind: 'vortex',
      x: WORLD_WIDTH * 0.5,
      y: FLOOR_Y - 120,
      spin: 420,
      radial: 120,
      radius: 170,
      rgb: FIGHTERS[this.fighters[0].fighterId].colors.fluidRGB,
      dye: 0.7
    });
    this._emitFluid({
      kind: 'vortex',
      x: WORLD_WIDTH * 0.5,
      y: FLOOR_Y - 120,
      spin: -420,
      radial: 120,
      radius: 150,
      rgb: FIGHTERS[this.fighters[1].fighterId].colors.fluidRGB,
      dye: 0.7
    });
  }

  _emitFluid(ev) {
    this.fluidEvents.push(ev);
    if (this.fluid) {
      this.fluid.applyEvent(ev);
    }
  }

  _emitEvent(ev) {
    this.gameEvents.push(ev);
  }

  /**
   * Advance the simulation by exactly one fixed 60Hz tick.
   * @param {[number, number]} masks Input bitmasks for slot 0 and slot 1
   */
  step(masks = [0, 0]) {
    this.tick++;
    this.fluidEvents = [];
    this.gameEvents = [];

    // KO Slow-motion cinematic pause / slowdown
    if (this.slowMoTicks > 0) {
      this.slowMoTicks--;
      // Step fluid slightly slower and only update physics every 3rd tick during KO slow-mo
      if (this.fluid && this.slowMoTicks % 2 === 0) {
        this.fluid.step(FIXED_DT * 0.7);
      }
      if (this.slowMoTicks % 3 !== 0) {
        return;
      }
    }

    // Hitstop freeze frames (keep fluid rippling subtly!)
    if (this.hitstopTicks > 0) {
      this.hitstopTicks--;
      if (this.fluid) {
        this.fluid.step(FIXED_DT * 0.45);
      }
      return;
    }

    // Update phase transitions
    if (this.phase === 'countdown') {
      this.phaseTimer--;
      if (this.phaseTimer === 120) this._emitEvent({ kind: 'countdown', value: 3 });
      if (this.phaseTimer === 80) this._emitEvent({ kind: 'countdown', value: 2 });
      if (this.phaseTimer === 40) this._emitEvent({ kind: 'countdown', value: 1 });
      if (this.phaseTimer <= 0) {
        this.phase = 'fighting';
        this._emitEvent({ kind: 'roundStart', round: this.round });
      }
    } else if (this.phase === 'fighting') {
      if (!this.trainingMode && this.roundTimerTicks > 0) {
        this.roundTimerTicks--;
        if (this.roundTimerTicks === 0) {
          this._resolveTimeout();
        }
      }
    } else if (this.phase === 'roundOver') {
      this.phaseTimer--;
      if (this.phaseTimer <= 0) {
        if (this.winnerSlot !== -1) {
          this.phase = 'matchOver';
          this._emitEvent({ kind: 'matchOver', winnerSlot: this.winnerSlot });
        } else {
          this.round++;
          this.resetRound(false);
        }
      }
    }

    // 1. Ambient stage fluid vents
    this._stepStageVents();

    // 2. Step fighters
    const activeMasks = this.phase === 'fighting' ? masks : [0, 0];
    for (let i = 0; i < 2; i++) {
      this._stepFighter(this.fighters[i], this.fighters[1 - i], activeMasks[i] | 0);
    }

    // 3. Pushbox separation (so fighters don't permanently overlap)
    this._resolvePushboxes();

    // 4. Step vortices & fluid fields
    this._stepVortices();

    // 5. Step projectiles & projectile clashes
    this._stepProjectiles();

    // 6. Resolve melee hitboxes against hurtboxes
    if (this.phase === 'fighting') {
      this._resolveMeleeHits();
    }

    // 7. Training mode auto-heal & infinite meter
    if (this.trainingMode) {
      for (const f of this.fighters) {
        if (this.infiniteMeter) f.meter = MAX_FLUID_METER;
        if (f.state !== 'hitstun' && f.hitstunTicks <= 0 && f.hp < f.maxHp) {
          f.hp = Math.min(f.maxHp, f.hp + 6);
        }
      }
    }

    // 8. Check KO
    if (this.phase === 'fighting' && !this.trainingMode) {
      this._checkKO();
    } else if (this.trainingMode) {
      for (const f of this.fighters) {
        if (f.hp <= 0) f.hp = f.maxHp;
      }
    }

    // 9. Advance Navier-Stokes fluid solver
    if (this.fluid) {
      this.fluid.step(FIXED_DT);
    }
  }

  _stepStageVents() {
    for (const vent of this.stage.vents) {
      const cyc = (this.tick + vent.phase) % vent.interval;
      if (cyc < vent.duration) {
        if (cyc % 3 === 0) {
          this._emitFluid({
            kind: 'impulse',
            x: vent.x,
            y: vent.y,
            vx: vent.vx,
            vy: vent.vy,
            radius: vent.radius,
            rgb: vent.rgb,
            dye: 0.45
          });
        }
      }
    }
  }

  _stepFighter(f, opp, mask) {
    const def = FIGHTERS[f.fighterId];
    const justPressed = mask & ~f.prevMask;
    f.prevMask = mask;

    // Timers & cooldowns
    f.stateTick++;
    if (f.invulnTicks > 0) f.invulnTicks--;
    if (f.dashCooldown > 0) f.dashCooldown--;
    if (f.special1Cd > 0) f.special1Cd--;
    if (f.special2Cd > 0) f.special2Cd--;
    if (f.dropPlatformTicks > 0) f.dropPlatformTicks--;
    if (f.bufferTicks > 0) {
      f.bufferTicks--;
      if (f.bufferTicks === 0) f.bufferedAttack = null;
    }
    if (f.comboDisplayTimer > 0) {
      f.comboDisplayTimer--;
      if (f.comboDisplayTimer === 0) {
        f.comboCount = 0;
        f.comboDamage = 0;
      }
    }

    // Passive slight meter trickle during combat
    if (this.phase === 'fighting' && f.state !== 'ko') {
      f.meter = Math.min(MAX_FLUID_METER, f.meter + 0.045);
    }

    // Sample fluid velocity & viscous ink at fighter center
    if (this.fluid) {
      const fv = this.fluid.sampleVelocity(f.x, f.y);
      f.fluidPushVx = fv.vx;
      f.fluidPushVy = fv.vy;
      const ink = this.fluid.sampleInk(f.x, f.y);
      // Caster of Umbra resists their own ink!
      f.inkSlow = f.fighterId === 'umbra' ? 0 : Math.min(0.24, ink * 0.18);
    }

    // Capture attack input buffer
    const inputAttack = this._extractAttackIntent(justPressed, mask, f);
    if (inputAttack) {
      f.bufferedAttack = inputAttack;
      f.bufferTicks = 7;
    }

    // Handle KO state
    if (f.state === 'ko') {
      f.vx *= 0.94;
      f.vy += GRAVITY * FIXED_DT;
      this._integrateAndCollide(f, def);
      return;
    }

    // Handle Hitstun
    if (f.state === 'hitstun') {
      f.hitstunTicks--;
      f.vx *= f.grounded ? 0.88 : 0.985;
      f.vy += GRAVITY * FIXED_DT;
      this._applyFluidForce(f, def, 0.95);
      this._integrateAndCollide(f, def);

      if (f.hitstunTicks <= 0) {
        f.state = f.grounded ? 'idle' : 'fall';
        f.stateTick = 0;
        f.wallBounceAvail = true;
        f.comboHitsTaken = 0;
      }
      return;
    }

    // Handle Blockstun
    if (f.state === 'blockstun') {
      f.blockstunTicks--;
      f.vx *= 0.84;
      f.vy += GRAVITY * FIXED_DT;
      this._integrateAndCollide(f, def);
      if (f.blockstunTicks <= 0) {
        f.state = (mask & INPUT_BITS.GUARD) ? 'guard' : (f.grounded ? 'idle' : 'fall');
        f.stateTick = 0;
      }
      return;
    }

    // Handle Dash state
    if (f.state === 'dash') {
      const dashDuration = f.hydroBoosted ? 13 : 11;
      // Can cancel dash into attack after frame 5!
      if (f.stateTick >= 5 && f.bufferedAttack) {
        this._tryStartAttack(f, opp, f.bufferedAttack);
      } else if (f.stateTick >= dashDuration) {
        f.vx *= 0.52;
        f.vy *= 0.55;
        f.hydroBoosted = false;
        f.state = f.grounded ? 'idle' : 'fall';
        f.stateTick = 0;
      } else {
        // Leave vibrant fluid wake during dash
        if (f.stateTick % 2 === 1) {
          this._emitFluid({
            kind: 'impulse',
            x: f.x - f.dashDirX * 16,
            y: f.y,
            vx: -f.dashDirX * 420,
            vy: -f.dashDirY * 320,
            radius: f.hydroBoosted ? 62 : 46,
            rgb: f.hydroBoosted ? def.colors.altRGB : def.colors.fluidRGB,
            dye: f.hydroBoosted ? 1.1 : 0.75,
            ink: f.fighterId === 'umbra' ? 0.35 : 0
          });
        }
        this._integrateAndCollide(f, def);
        return;
      }
    }

    // Handle Active Attack state
    if (f.state === 'attack' && f.moveId) {
      f.moveTick++;
      this._stepAttackState(f, opp, def, mask, justPressed);
      if (f.state === 'attack') {
        f.vy += GRAVITY * (f.moveId === 'downHeavy' && !f.grounded ? 1.25 : 0.85) * FIXED_DT;
        f.vx *= f.grounded ? 0.88 : 0.96;
        this._applyFluidForce(f, def, 0.45);
        this._integrateAndCollide(f, def);
        return;
      }
    }

    // Free neutral / movement state!
    const moveDir = ((mask & INPUT_BITS.RIGHT) ? 1 : 0) - ((mask & INPUT_BITS.LEFT) ? 1 : 0);
    const holdingDown = Boolean(mask & INPUT_BITS.DOWN);
    const holdingGuard = Boolean(mask & INPUT_BITS.GUARD);

    // Auto-face opponent when idle/moving on ground unless dashing away
    if (f.grounded && !holdingGuard) {
      f.facing = opp.x >= f.x ? 1 : -1;
    }

    // Dash trigger
    if ((justPressed & INPUT_BITS.DASH) && f.dashCooldown <= 0) {
      this._startDash(f, def, moveDir, mask);
      this._integrateAndCollide(f, def);
      return;
    }

    // Attack trigger from buffer
    if (f.bufferedAttack && this._tryStartAttack(f, opp, f.bufferedAttack)) {
      this._integrateAndCollide(f, def);
      return;
    }

    // Guard / Parry stance
    if (holdingGuard && f.grounded) {
      if (f.state !== 'guard') {
        f.state = 'guard';
        f.stateTick = 0;
        f.guardStartTick = this.tick;
        this._emitEvent({ kind: 'guardUp', slot: f.slot, x: f.x, y: f.y });
      }
      f.facing = opp.x >= f.x ? 1 : -1;
      f.vx *= 0.75;
      f.crouching = false;
      this._applyFluidForce(f, def, 0.14); // Guard anchors strongly against fluid!
      this._integrateAndCollide(f, def);
      return;
    }

    // Movement horizontal acceleration
    const maxSpeed = def.moveSpeed * (f.mods?.speedMult ?? 1) * (1 - f.inkSlow);
    const targetVx = moveDir * maxSpeed;
    const accel = f.grounded ? def.groundAccel : def.airAccel;

    if (moveDir !== 0) {
      if (f.vx < targetVx) {
        f.vx = Math.min(targetVx, f.vx + accel * FIXED_DT);
      } else if (f.vx > targetVx) {
        f.vx = Math.max(targetVx, f.vx - accel * FIXED_DT);
      }
      if (f.grounded && this.tick % 6 === 0) {
        this._emitFluid({
          kind: 'impulse',
          x: f.x - moveDir * 14,
          y: f.y + 34,
          vx: -moveDir * 240,
          vy: -60,
          radius: 34,
          rgb: def.colors.fluidRGB,
          dye: 0.35
        });
      }
    } else {
      const decel = f.grounded ? accel * 1.15 : accel * 0.25;
      if (Math.abs(f.vx) <= decel * FIXED_DT) {
        f.vx = 0;
      } else {
        f.vx -= Math.sign(f.vx) * decel * FIXED_DT;
      }
    }

    // Crouch & Platform Drop
    f.crouching = f.grounded && holdingDown && moveDir === 0;
    if ((justPressed & INPUT_BITS.DOWN) && f.grounded && f.y < FLOOR_Y - FIGHTER_HEIGHT * 0.6) {
      f.dropPlatformTicks = 14;
      f.grounded = false;
      f.y += 4;
      f.vy = Math.max(f.vy, 160);
    }

    // Jump / Double Jump
    if ((justPressed & INPUT_BITS.UP)) {
      if (f.grounded) {
        f.vy = -def.jumpVel;
        f.grounded = false;
        f.crouching = false;
        f.jumpsLeft = 1;
        this._emitFluid({
          kind: 'impulse',
          x: f.x,
          y: f.y + 36,
          vx: f.vx * 0.3,
          vy: 420,
          radius: 46,
          rgb: def.colors.fluidRGB,
          dye: 0.6
        });
        this._emitEvent({ kind: 'jump', slot: f.slot, x: f.x, y: f.y + 36 });
      } else if (f.jumpsLeft > 0) {
        f.jumpsLeft--;
        f.vy = -def.doubleJumpVel;
        this._emitFluid({
          kind: 'burst',
          x: f.x,
          y: f.y + 28,
          strength: 460,
          radius: 52,
          rgb: def.colors.altRGB,
          dye: 0.75
        });
        this._emitEvent({ kind: 'doubleJump', slot: f.slot, x: f.x, y: f.y + 28 });
      }
    }

    // Gravity + Fast-Fall
    const gravMult = (!f.grounded && holdingDown && f.vy > -40) ? FAST_FALL_MULT : 1.0;
    f.vy = Math.min(MAX_FALL_SPEED, f.vy + GRAVITY * gravMult * FIXED_DT);

    // Apply fluid hydrodynamic force
    this._applyFluidForce(f, def, 0.72);

    // Integrate & Collide
    const wasGrounded = f.grounded;
    this._integrateAndCollide(f, def);

    if (!wasGrounded && f.grounded) {
      // Landing fluid splash!
      this._emitFluid({
        kind: 'burst',
        x: f.x,
        y: f.y + 36,
        strength: 380,
        radius: 52,
        rgb: def.colors.fluidRGB,
        dye: 0.55
      });
    }

    // Update neutral state label
    if (f.grounded) {
      f.state = f.crouching ? 'crouch' : Math.abs(f.vx) > 25 ? 'run' : 'idle';
    } else {
      f.state = f.vy < 0 ? 'jump' : 'fall';
    }
  }

  _extractAttackIntent(justPressed, mask, f) {
    if (justPressed & INPUT_BITS.ULTIMATE) return 'ultimate';
    if (justPressed & INPUT_BITS.SPECIAL2) return 'special2';
    if (justPressed & INPUT_BITS.SPECIAL1) return 'special1';
    if (justPressed & INPUT_BITS.HEAVY) {
      if (mask & INPUT_BITS.UP) return 'upHeavy';
      if (mask & INPUT_BITS.DOWN) return 'downHeavy';
      return 'heavy';
    }
    if (justPressed & INPUT_BITS.LIGHT) {
      if (mask & INPUT_BITS.UP) return 'upLight';
      if (mask & INPUT_BITS.DOWN) return 'downLight';
      if (f.state === 'attack' && f.moveHitConfirmed) {
        if (f.moveId === 'light1') return 'light2';
        if (f.moveId === 'light2') return 'light3';
      }
      return 'light1';
    }
    return null;
  }

  _startDash(f, def, moveDir, mask) {
    let dx = moveDir !== 0 ? moveDir : f.facing;
    let dy = 0;
    if (!f.grounded) {
      if (mask & INPUT_BITS.UP) dy = -0.7;
      else if (mask & INPUT_BITS.DOWN) dy = 0.7;
    }
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    // Check Hydro-Boost synergy with local fluid velocity!
    const dot = dx * f.fluidPushVx + dy * f.fluidPushVy;
    const isHydroBoost = dot > 140;

    f.state = 'dash';
    f.stateTick = 0;
    f.dashCooldown = Math.round(26 * (f.mods?.cdMult ?? 1));
    f.invulnTicks = 7; // Crisp i-frames at start of dash!
    f.dashDirX = dx;
    f.dashDirY = dy;
    f.hydroBoosted = isHydroBoost;
    f.facing = dx >= 0 ? 1 : -1;

    const spd = def.dashSpeed * (f.mods?.speedMult ?? 1) * (isHydroBoost ? 1.35 : 1.0);
    f.vx = dx * spd;
    f.vy = dy * spd * 0.75;

    if (isHydroBoost) {
      f.hydroBoostsLanded++;
      f.meter = Math.min(MAX_FLUID_METER, f.meter + 5 * (f.mods?.meterMult ?? 1));
      this._emitEvent({ kind: 'hydroBoost', slot: f.slot, x: f.x, y: f.y });
    } else {
      this._emitEvent({ kind: 'dash', slot: f.slot, x: f.x, y: f.y });
    }

    this._emitFluid({
      kind: 'impulse',
      x: f.x,
      y: f.y,
      vx: -dx * 780,
      vy: -dy * 520,
      radius: isHydroBoost ? 72 : 52,
      rgb: isHydroBoost ? def.colors.altRGB : def.colors.fluidRGB,
      dye: isHydroBoost ? 1.3 : 0.85
    });
  }

  _tryStartAttack(f, opp, attackId) {
    const def = FIGHTERS[f.fighterId];

    // Check meter & cooldowns for specials / ultimate
    if (attackId === 'special1') {
      if (f.special1Cd > 0 || f.meter < MOVE_DATA.special1.cost) return false;
      f.meter -= MOVE_DATA.special1.cost;
      f.special1Cd = Math.round(MOVE_DATA.special1.cooldown * (f.mods?.cdMult ?? 1));
    } else if (attackId === 'special2') {
      if (f.special2Cd > 0 || f.meter < MOVE_DATA.special2.cost) return false;
      f.meter -= MOVE_DATA.special2.cost;
      f.special2Cd = Math.round(MOVE_DATA.special2.cooldown * (f.mods?.cdMult ?? 1));
    } else if (attackId === 'ultimate') {
      if (f.meter < MOVE_DATA.ultimate.cost) return false;
      f.meter -= MOVE_DATA.ultimate.cost;
      f.invulnTicks = 22;
      this.hitstopTicks = Math.max(this.hitstopTicks, 12);
      this._emitEvent({ kind: 'ultimate', slot: f.slot, fighterId: f.fighterId, x: f.x, y: f.y });
    }

    f.facing = opp.x >= f.x ? 1 : -1;
    f.state = 'attack';
    f.stateTick = 0;
    f.moveId = attackId;
    f.moveTick = 0;
    f.moveHitConfirmed = false;
    f.crouching = false;
    f.bufferedAttack = null;
    f.bufferTicks = 0;

    const mv = MOVE_DATA[attackId];
    if (mv && mv.selfPushX && f.grounded) {
      f.vx = f.facing * mv.selfPushX;
    }

    this._emitEvent({ kind: 'swing', slot: f.slot, moveId: attackId, fighterId: f.fighterId, x: f.x, y: f.y });
    return true;
  }

  _stepAttackState(f, opp, def, mask, justPressed) {
    const mv = MOVE_DATA[f.moveId];
    if (!mv) {
      f.state = f.grounded ? 'idle' : 'fall';
      f.moveId = null;
      return;
    }

    const totalTicks = mv.startup + mv.active + mv.recovery;

    // Emit fluid impulse when active window begins!
    if (f.moveTick === mv.startup) {
      if (f.moveId === 'special1') {
        this._executeSpecial1(f, def);
      } else if (f.moveId === 'special2') {
        this._executeSpecial2(f, def);
      } else if (f.moveId === 'ultimate') {
        this._executeUltimate(f, def);
      } else {
        // Melee fluid splash
        if (mv.radialBurst) {
          this._emitFluid({
            kind: 'burst',
            x: f.x + f.facing * 24,
            y: f.y + 18,
            strength: 920,
            radius: mv.fluidRadius,
            rgb: def.colors.fluidRGB,
            dye: 1.15,
            ink: f.fighterId === 'umbra' ? 0.55 : 0
          });
        } else {
          this._emitFluid({
            kind: 'impulse',
            x: f.x + f.facing * 38,
            y: f.y + (mv.offsetY || 0),
            vx: f.facing * mv.fluidVelX,
            vy: mv.fluidVelY + def.buoyancyBias,
            radius: mv.fluidRadius,
            rgb: def.colors.fluidRGB,
            dye: 1.0,
            ink: f.fighterId === 'umbra' ? 0.45 : 0
          });
        }
      }
    }

    // Combo cancel window on hit!
    if (f.moveHitConfirmed && f.moveTick >= mv.startup && f.bufferedAttack) {
      const nextId = f.bufferedAttack;
      if (mv.cancelable && mv.cancelable.includes(nextId)) {
        // Chain light1 -> light2 -> light3 automatically if light pressed
        let resolved = nextId;
        if (nextId === 'light1') {
          if (f.moveId === 'light1') resolved = 'light2';
          else if (f.moveId === 'light2') resolved = 'light3';
        }
        if (mv.cancelable.includes(resolved) && this._tryStartAttack(f, opp, resolved)) {
          return;
        }
      }
    }

    // Allow dash cancel out of recovery after heavy or special? Keep recovery readable!
    if (f.moveTick >= totalTicks) {
      f.state = f.grounded ? 'idle' : 'fall';
      f.stateTick = 0;
      f.moveId = null;
      f.moveTick = 0;
    }
  }

  _executeSpecial1(f, def) {
    const dir = f.facing;
    if (f.fighterId === 'kairo') {
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'kairo',
        kind: 'riptide',
        x: f.x + dir * 44,
        y: f.y - 8,
        vx: dir * 880,
        vy: 0,
        radius: 24,
        damage: 78,
        hitstun: 19,
        blockstun: 11,
        kbX: dir * 440,
        kbY: -180,
        life: 62,
        fluidCurve: 0.75,
        rgb: def.colors.fluidRGB
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 32, y: f.y - 8, vx: dir * 1350, vy: 0, radius: 56, rgb: def.colors.fluidRGB, dye: 1.25 });
    } else if (f.fighterId === 'pyra') {
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'pyra',
        kind: 'flare',
        x: f.x + dir * 42,
        y: f.y - 10,
        vx: dir * 740,
        vy: -55,
        radius: 26,
        damage: 86,
        hitstun: 21,
        blockstun: 13,
        kbX: dir * 480,
        kbY: -290,
        life: 66,
        fluidCurve: 0.65,
        explosive: true,
        rgb: def.colors.fluidRGB
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 34, y: f.y - 10, vx: dir * 1150, vy: -220, radius: 60, rgb: def.colors.fluidRGB, dye: 1.3 });
    } else if (f.fighterId === 'zephyr') {
      // Twin crescent aero blades!
      for (const vyOff of [-95, 95]) {
        this._spawnProjectile({
          ownerSlot: f.slot,
          fighterId: 'zephyr',
          kind: 'gale',
          x: f.x + dir * 38,
          y: f.y - 12,
          vx: dir * 800,
          vy: vyOff,
          radius: 20,
          damage: 45,
          hitstun: 15,
          blockstun: 8,
          kbX: dir * 320,
          kbY: vyOff < 0 ? -240 : -110,
          life: 68,
          fluidCurve: 1.25,
          rgb: def.colors.fluidRGB
        });
      }
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 30, y: f.y - 12, vx: dir * 1300, vy: 0, radius: 64, rgb: def.colors.fluidRGB, dye: 1.1 });
    } else if (f.fighterId === 'umbra') {
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'umbra',
        kind: 'tendril',
        x: f.x + dir * 40,
        y: f.y - 10,
        vx: dir * 610,
        vy: -40,
        radius: 25,
        damage: 74,
        hitstun: 20,
        blockstun: 12,
        kbX: dir * 260,
        kbY: -210,
        life: 70,
        fluidCurve: 0.55,
        homing: true,
        spawnsInkPool: true,
        rgb: def.colors.fluidRGB
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 30, y: f.y - 10, vx: dir * 920, vy: 40, radius: 58, rgb: def.colors.fluidRGB, dye: 1.2, ink: 0.85 });
    } else if (f.fighterId === 'aetheron') {
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'aetheron',
        kind: 'prismatic',
        x: f.x + dir * 46,
        y: f.y - 10,
        vx: dir * 920,
        vy: 0,
        radius: 26,
        damage: 82,
        hitstun: 20,
        blockstun: 12,
        kbX: dir * 470,
        kbY: -210,
        life: 64,
        fluidCurve: 0.45,
        rgb: def.colors.fluidRGB
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 34, y: f.y - 10, vx: dir * 1450, vy: -80, radius: 66, rgb: def.colors.fluidRGB, dye: 1.4 });
    }
  }

  _executeSpecial2(f, def) {
    const dir = f.facing;
    if (f.fighterId === 'kairo') {
      // Maelstrom Vortex placed ahead
      const vxPos = clamp(f.x + dir * 170, WALL_LEFT + 80, WALL_RIGHT - 80);
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'kairo',
        kind: 'maelstrom',
        x: vxPos,
        y: f.y - 10,
        radius: 135,
        spin: dir * 1150,
        radial: -640,
        life: 92,
        maxLife: 92,
        tickDamage: 22,
        hitInterval: 18,
        burstDamage: 48,
        rgb: def.colors.fluidRGB,
        ink: 0
      });
    } else if (f.fighterId === 'pyra') {
      // Ignition Nova: Rising thermal column around Pyra + burst
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'pyra',
        kind: 'nova',
        x: f.x + dir * 36,
        y: f.y - 20,
        radius: 155,
        spin: dir * 400,
        radial: 860,
        updraft: -1350,
        life: 28,
        maxLife: 28,
        tickDamage: 56,
        hitInterval: 12,
        burstDamage: 42,
        rgb: def.colors.fluidRGB,
        ink: 0
      });
      this._emitFluid({ kind: 'burst', x: f.x, y: f.y, strength: 1350, radius: 135, rgb: def.colors.fluidRGB, dye: 1.5 });
      this._emitFluid({ kind: 'impulse', x: f.x, y: f.y - 20, vx: 0, vy: -1550, radius: 95, rgb: def.colors.altRGB, dye: 1.4 });
    } else if (f.fighterId === 'zephyr') {
      // Tempest Repulsor: huge wind cannon pushing foes, reflecting projectiles, painting tailwind!
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'zephyr',
        kind: 'repulsor',
        x: f.x + dir * 130,
        y: f.y - 10,
        dir,
        radius: 170,
        spin: 0,
        radial: 980,
        jetVx: dir * 1500,
        life: 24,
        maxLife: 24,
        tickDamage: 94,
        hitInterval: 24,
        burstDamage: 0,
        reflectsProjectiles: true,
        rgb: def.colors.fluidRGB,
        ink: 0
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 90, y: f.y - 10, vx: dir * 1900, vy: -140, radius: 120, rgb: def.colors.fluidRGB, dye: 1.5 });
    } else if (f.fighterId === 'umbra') {
      // Abyssal Implosion: intense negative-pressure vacuum vortex + ink snap!
      const sx = clamp(f.x + dir * 185, WALL_LEFT + 85, WALL_RIGHT - 85);
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'umbra',
        kind: 'implosion',
        x: sx,
        y: f.y - 16,
        radius: 165,
        spin: -dir * 950,
        radial: -980,
        life: 68,
        maxLife: 68,
        tickDamage: 24,
        hitInterval: 18,
        burstDamage: 56,
        rgb: def.colors.fluidRGB,
        ink: 0.9
      });
    } else if (f.fighterId === 'aetheron') {
      const cx = clamp(f.x + dir * 165, WALL_LEFT + 90, WALL_RIGHT - 90);
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'aetheron',
        kind: 'cyclone',
        x: cx,
        y: f.y - 24,
        radius: 168,
        spin: dir * 1450,
        radial: -720,
        updraft: -540,
        life: 84,
        maxLife: 84,
        tickDamage: 24,
        hitInterval: 16,
        burstDamage: 62,
        rgb: def.colors.altRGB,
        ink: 0
      });
    }
  }

  _executeUltimate(f, def) {
    const dir = f.facing;
    if (f.fighterId === 'kairo') {
      // Tsunami Overdrive: massive tidal wall projectile sweeping the arena
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'kairo',
        kind: 'tsunami',
        x: f.x + dir * 56,
        y: FLOOR_Y - 120,
        vx: dir * 680,
        vy: 0,
        radius: 105,
        damage: 235,
        hitstun: 36,
        blockstun: 22,
        kbX: dir * 860,
        kbY: -470,
        life: 95,
        fluidCurve: 0.1,
        piercing: true,
        rgb: def.colors.fluidRGB
      });
      this._emitFluid({ kind: 'impulse', x: f.x + dir * 60, y: FLOOR_Y - 110, vx: dir * 2100, vy: -300, radius: 155, rgb: def.colors.fluidRGB, dye: 2.0 });
    } else if (f.fighterId === 'pyra') {
      // Solar Supernova: giant plasma star vortex expanding around Pyra
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'pyra',
        kind: 'supernova',
        x: f.x,
        y: f.y - 30,
        radius: 265,
        spin: 760,
        radial: 1200,
        updraft: -1450,
        life: 52,
        maxLife: 52,
        tickDamage: 54,
        hitInterval: 12,
        burstDamage: 95,
        rgb: def.colors.fluidRGB,
        ink: 0
      });
      this._emitFluid({ kind: 'burst', x: f.x, y: f.y - 30, strength: 2200, radius: 220, rgb: def.colors.fluidRGB, dye: 2.2 });
    } else if (f.fighterId === 'zephyr') {
      // Eye of the Hurricane: twin towering vortices sweeping outward
      for (const offset of [120, 310]) {
        const tx = clamp(f.x + dir * offset, WALL_LEFT + 70, WALL_RIGHT - 70);
        this.vortices.push({
          id: this.nextEntityId++,
          ownerSlot: f.slot,
          fighterId: 'zephyr',
          kind: 'hurricane',
          x: tx,
          y: FLOOR_Y - 150,
          radius: 165,
          spin: dir * 1600,
          radial: -520,
          updraft: -1350,
          life: 84,
          maxLife: 84,
          tickDamage: 32,
          hitInterval: 14,
          burstDamage: 65,
          rgb: def.colors.fluidRGB,
          ink: 0
        });
      }
    } else if (f.fighterId === 'umbra') {
      // Event Horizon: massive arena-pulling black hole singularity
      const hx = clamp(f.x + dir * 220, WALL_LEFT + 110, WALL_RIGHT - 110);
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'umbra',
        kind: 'eventHorizon',
        x: hx,
        y: WORLD_HEIGHT * 0.52,
        radius: 310,
        spin: -dir * 1300,
        radial: -1400,
        life: 78,
        maxLife: 78,
        tickDamage: 34,
        hitInterval: 15,
        burstDamage: 115,
        rgb: def.colors.fluidRGB,
        ink: 1.3
      });
    } else if (f.fighterId === 'aetheron') {
      // Celestial Deluge: twin converging golden wave beams + central vortex!
      this._spawnProjectile({
        ownerSlot: f.slot,
        fighterId: 'aetheron',
        kind: 'tsunami',
        x: f.x + dir * 60,
        y: FLOOR_Y - 125,
        vx: dir * 720,
        vy: 0,
        radius: 112,
        damage: 215,
        hitstun: 36,
        blockstun: 22,
        kbX: dir * 820,
        kbY: -500,
        life: 90,
        fluidCurve: 0.1,
        piercing: true,
        rgb: def.colors.fluidRGB
      });
      this.vortices.push({
        id: this.nextEntityId++,
        ownerSlot: f.slot,
        fighterId: 'aetheron',
        kind: 'supernova',
        x: clamp(f.x + dir * 190, WALL_LEFT + 100, WALL_RIGHT - 100),
        y: FLOOR_Y - 160,
        radius: 220,
        spin: dir * 1500,
        radial: -850,
        updraft: -1200,
        life: 64,
        maxLife: 64,
        tickDamage: 32,
        hitInterval: 14,
        burstDamage: 88,
        rgb: def.colors.altRGB,
        ink: 0
      });
    }
  }

  _spawnProjectile(proj) {
    this.projectiles.push({
      id: this.nextEntityId++,
      hitCount: 0,
      ...proj
    });
  }

  _stepVortices() {
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const vx = this.vortices[i];
      vx.life--;
      const age = vx.maxLife - vx.life;

      // Inject swirling fluid every 2 ticks
      if (age % 2 === 0) {
        this._emitFluid({
          kind: 'vortex',
          x: vx.x,
          y: vx.y,
          spin: vx.spin,
          radial: vx.radial,
          radius: vx.radius,
          rgb: vx.rgb,
          dye: 0.72,
          ink: vx.ink || 0
        });
        if (vx.updraft) {
          this._emitFluid({
            kind: 'impulse',
            x: vx.x,
            y: vx.y,
            vx: vx.jetVx || 0,
            vy: vx.updraft,
            radius: vx.radius * 0.75,
            rgb: vx.rgb,
            dye: 0.65
          });
        } else if (vx.jetVx) {
          this._emitFluid({
            kind: 'impulse',
            x: vx.x,
            y: vx.y,
            vx: vx.jetVx,
            vy: -120,
            radius: vx.radius * 0.85,
            rgb: vx.rgb,
            dye: 0.85
          });
        }
      }

      // Apply vortex forces & damage to opponent
      const opp = this.fighters[1 - vx.ownerSlot];
      const owner = this.fighters[vx.ownerSlot];
      const dx = opp.x - vx.x;
      const dy = opp.y - vx.y;
      const dist = Math.hypot(dx, dy);

      if (this.phase === 'fighting' && opp.state !== 'ko' && dist < vx.radius) {
        // Reflect projectiles if repulsor
        if (vx.reflectsProjectiles) {
          for (const p of this.projectiles) {
            if (p.ownerSlot !== vx.ownerSlot && Math.hypot(p.x - vx.x, p.y - vx.y) < vx.radius) {
              p.ownerSlot = vx.ownerSlot;
              p.vx = Math.abs(p.vx) * vx.dir * 1.35;
              p.damage = Math.round(p.damage * 1.3);
              p.rgb = FIGHTERS[owner.fighterId].colors.fluidRGB;
              this._emitEvent({ kind: 'parry', slot: vx.ownerSlot, x: p.x, y: p.y });
            }
          }
        }

        // Physical vortex tug on opponent
        if (opp.invulnTicks <= 0) {
          const pullStrength = 1 - dist / vx.radius;
          if (vx.radial < 0 && dist > 16) {
            opp.vx += (-dx / dist) * Math.abs(vx.radial) * pullStrength * FIXED_DT * 1.25;
            opp.vy += (-dy / dist) * Math.abs(vx.radial) * pullStrength * FIXED_DT * 0.95;
          } else if (vx.jetVx) {
            opp.vx += vx.jetVx * pullStrength * FIXED_DT * 1.4;
          }
          if (vx.updraft) {
            opp.vy += vx.updraft * pullStrength * FIXED_DT * 0.9;
          }

          if (vx.tickDamage > 0 && age % vx.hitInterval === 0) {
            const kbX = vx.jetVx ? Math.sign(vx.jetVx) * 680 : (vx.radial < 0 ? -Math.sign(dx || 1) * 140 : Math.sign(dx || 1) * 320);
            const kbY = vx.updraft ? -440 : -150;
            this._applyHit(owner, opp, {
              damage: vx.tickDamage,
              hitstun: 14,
              blockstun: 8,
              hitstop: 2,
              kbX,
              kbY,
              hitX: opp.x,
              hitY: opp.y,
              rgb: vx.rgb
            });
          }
        }
      }

      if (vx.life <= 0) {
        if (vx.burstDamage > 0) {
          this._emitFluid({
            kind: 'burst',
            x: vx.x,
            y: vx.y,
            strength: 1450,
            radius: vx.radius * 1.15,
            rgb: vx.rgb,
            dye: 1.5,
            ink: vx.ink || 0
          });
          this._emitEvent({ kind: 'explosion', x: vx.x, y: vx.y, rgb: vx.rgb });
          if (this.phase === 'fighting' && dist < vx.radius * 1.05 && opp.invulnTicks <= 0 && opp.state !== 'ko') {
            const pushDir = dx === 0 ? owner.facing : Math.sign(dx);
            this._applyHit(owner, opp, {
              damage: vx.burstDamage,
              hitstun: 25,
              blockstun: 14,
              hitstop: 6,
              kbX: pushDir * 580,
              kbY: -460,
              hitX: opp.x,
              hitY: opp.y,
              rgb: vx.rgb
            });
          }
        }
        this.vortices.splice(i, 1);
      }
    }
  }

  _stepProjectiles() {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life--;

      // Sample fluid current to curve & accelerate projectiles!
      if (this.fluid && p.fluidCurve) {
        const fv = this.fluid.sampleVelocity(p.x, p.y);
        p.vx += fv.vx * p.fluidCurve * FIXED_DT * 0.45;
        p.vy += fv.vy * p.fluidCurve * FIXED_DT * 0.55;
      }

      // Umbra tendril gentle homing
      if (p.homing) {
        const target = this.fighters[1 - p.ownerSlot];
        const dy = target.y - p.y;
        p.vy += clamp(dy * 2.2, -320, 320) * FIXED_DT;
      }

      p.x += p.vx * FIXED_DT;
      p.y += p.vy * FIXED_DT;

      // Leave vibrant wake in fluid solver
      if (this.tick % 2 === 0) {
        this._emitFluid({
          kind: 'impulse',
          x: p.x,
          y: p.y,
          vx: p.vx * 0.55,
          vy: p.vy * 0.55 + (p.fighterId === 'pyra' ? -180 : 0),
          radius: p.radius * 1.75,
          rgb: p.rgb,
          dye: p.kind === 'tsunami' ? 1.5 : 0.7,
          ink: p.fighterId === 'umbra' ? 0.35 : 0
        });
      }

      // Wall / Floor / Expiry checks
      let remove = p.life <= 0 || p.x < WALL_LEFT || p.x > WALL_RIGHT || p.y < CEIL_Y || p.y > FLOOR_Y;

      // Hit opponent check
      const opp = this.fighters[1 - p.ownerSlot];
      const owner = this.fighters[p.ownerSlot];
      if (!remove && this.phase === 'fighting' && opp.state !== 'ko' && opp.invulnTicks <= 0) {
        const halfH = (opp.crouching ? FIGHTER_CROUCH_HEIGHT : FIGHTER_HEIGHT) * 0.5;
        const dx = Math.abs(p.x - opp.x);
        const dy = Math.abs(p.y - opp.y);
        if (dx < p.radius + FIGHTER_WIDTH * 0.5 && dy < p.radius + halfH) {
          // Check Perfect Parry projectile reflection!
          if (opp.state === 'guard' && (this.tick - opp.guardStartTick) <= 9) {
            p.ownerSlot = opp.slot;
            p.vx = -p.vx * 1.35;
            p.vy = -p.vy * 1.1;
            p.damage = Math.round(p.damage * 1.35);
            p.rgb = FIGHTERS[opp.fighterId].colors.fluidRGB;
            opp.meter = Math.min(MAX_FLUID_METER, opp.meter + 25);
            opp.parriesLanded++;
            this.hitstopTicks = 7;
            this._emitFluid({ kind: 'burst', x: p.x, y: p.y, strength: 1300, radius: 110, rgb: [1, 1, 1], dye: 1.4 });
            this._emitEvent({ kind: 'parry', slot: opp.slot, x: p.x, y: p.y });
            continue;
          }

          if (!p.piercing || (this.tick % 10 === 0)) {
            this._applyHit(owner, opp, {
              damage: p.piercing ? Math.round(p.damage * 0.34) : p.damage,
              hitstun: p.hitstun,
              blockstun: p.blockstun,
              hitstop: p.piercing ? 3 : 6,
              kbX: Math.sign(p.vx || owner.facing) * Math.abs(p.kbX),
              kbY: p.kbY,
              hitX: p.x,
              hitY: p.y,
              rgb: p.rgb,
              isProjectile: true
            });
          }

          if (!p.piercing) {
            remove = true;
          }
        }
      }

      if (remove) {
        if (p.explosive) {
          this._emitFluid({ kind: 'burst', x: p.x, y: p.y, strength: 1100, radius: 95, rgb: p.rgb, dye: 1.4 });
          this._emitEvent({ kind: 'explosion', x: p.x, y: p.y, rgb: p.rgb });
        } else if (p.spawnsInkPool) {
          this.vortices.push({
            id: this.nextEntityId++,
            ownerSlot: p.ownerSlot,
            fighterId: 'umbra',
            kind: 'inkpool',
            x: clamp(p.x, WALL_LEFT + 60, WALL_RIGHT - 60),
            y: clamp(p.y, 120, FLOOR_Y - 24),
            radius: 105,
            spin: 320,
            radial: -260,
            life: 130,
            maxLife: 130,
            tickDamage: 0,
            hitInterval: 999,
            burstDamage: 0,
            rgb: p.rgb,
            ink: 1.35
          });
        }
        this.projectiles.splice(i, 1);
      }
    }

    // Projectile-vs-Projectile Clashes!
    for (let i = 0; i < this.projectiles.length; i++) {
      for (let j = i + 1; j < this.projectiles.length; j++) {
        const a = this.projectiles[i];
        const b = this.projectiles[j];
        if (!a || !b || a.ownerSlot === b.ownerSlot) continue;
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < a.radius + b.radius) {
          const cx = (a.x + b.x) * 0.5;
          const cy = (a.y + b.y) * 0.5;
          this._emitFluid({ kind: 'burst', x: cx, y: cy, strength: 1200, radius: 100, rgb: [1, 1, 1], dye: 1.3 });
          this._emitEvent({ kind: 'projectileClash', x: cx, y: cy });
          if (!a.piercing) a.life = 0;
          if (!b.piercing) b.life = 0;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  _resolveMeleeHits() {
    for (let i = 0; i < 2; i++) {
      const attacker = this.fighters[i];
      const defender = this.fighters[1 - i];

      if (attacker.state !== 'attack' || !attacker.moveId || attacker.moveHitConfirmed) continue;
      if (defender.state === 'ko' || defender.invulnTicks > 0) continue;

      const mv = MOVE_DATA[attacker.moveId];
      if (!mv || !mv.damage) continue; // Specials spawn projectiles/vortices instead
      if (attacker.moveTick < mv.startup || attacker.moveTick >= mv.startup + mv.active) continue;

      // Compute hitbox rectangle
      const hbCenterX = attacker.x + attacker.facing * (mv.rangeX * 0.5 + 10);
      const hbCenterY = attacker.y + (mv.offsetY || 0);
      const hbHalfW = mv.rangeX * 0.5;
      const hbHalfH = mv.rangeY * 0.5;

      // Compute defender hurtbox
      const defHalfW = FIGHTER_WIDTH * 0.5;
      const defHalfH = (defender.crouching ? FIGHTER_CROUCH_HEIGHT : FIGHTER_HEIGHT) * 0.5;

      const overlapX = Math.abs(hbCenterX - defender.x) < (hbHalfW + defHalfW);
      const overlapY = Math.abs(hbCenterY - defender.y) < (hbHalfH + defHalfH);

      if (overlapX && overlapY) {
        attacker.moveHitConfirmed = true;
        attacker.meter = Math.min(MAX_FLUID_METER, attacker.meter + (mv.meterGain || 6) * (attacker.mods?.meterMult ?? 1));

        const defColors = FIGHTERS[attacker.fighterId].colors;
        const kbY = (attacker.moveId === 'downHeavy' && defender.grounded) ? mv.groundKbY : mv.kbY;

        this._applyHit(attacker, defender, {
          damage: mv.damage,
          hitstun: mv.hitstun,
          blockstun: mv.blockstun,
          hitstop: mv.hitstop,
          kbX: attacker.facing * mv.kbX,
          kbY,
          wallBounce: Boolean(mv.wallBounce),
          hitX: (attacker.x + defender.x) * 0.5,
          hitY: hbCenterY,
          rgb: defColors.fluidRGB
        });
      }
    }
  }

  _applyHit(attacker, defender, hit) {
    const defStats = FIGHTERS[defender.fighterId];

    // Check Guard / Perfect Parry
    const isGuarding = defender.state === 'guard' || defender.state === 'blockstun';
    if (isGuarding) {
      const parryWindow = this.tick - defender.guardStartTick;
      if (defender.state === 'guard' && parryWindow <= 9) {
        // PERFECT PARRY!
        defender.meter = Math.min(MAX_FLUID_METER, defender.meter + 25);
        defender.parriesLanded++;
        defender.invulnTicks = 12;
        this.hitstopTicks = Math.max(this.hitstopTicks, 8);
        if (!hit.isProjectile) {
          attacker.vx = -attacker.facing * 360;
        }
        this._emitFluid({
          kind: 'burst',
          x: hit.hitX,
          y: hit.hitY,
          strength: 1400,
          radius: 120,
          rgb: [0.95, 0.98, 1.0],
          dye: 1.5
        });
        this._emitEvent({ kind: 'parry', slot: defender.slot, x: hit.hitX, y: hit.hitY });
        return;
      }

      // Blocked Hit (25% chip damage, no hitstun combo)
      const chip = Math.max(2, Math.round(hit.damage * 0.22));
      defender.hp = Math.max(1, defender.hp - chip); // Can't die from basic chip unless ultimate? Keeping 1hp chip floor feels fair & hype!
      defender.state = 'blockstun';
      defender.blockstunTicks = hit.blockstun || 10;
      defender.vx = Math.sign(hit.kbX || attacker.facing) * 260;
      defender.meter = Math.min(MAX_FLUID_METER, defender.meter + 4);
      this.hitstopTicks = Math.max(this.hitstopTicks, Math.max(2, (hit.hitstop || 4) - 2));

      this._emitFluid({
        kind: 'burst',
        x: hit.hitX,
        y: hit.hitY,
        strength: 520,
        radius: 65,
        rgb: defStats.colors.fluidRGB,
        dye: 0.7
      });
      this._emitEvent({ kind: 'block', slot: defender.slot, x: hit.hitX, y: hit.hitY, damage: chip });
      return;
    }

    // Clean Hit! Combo scaling
    if (defender.state === 'hitstun') {
      defender.comboHitsTaken++;
    } else {
      defender.comboHitsTaken = 1;
      attacker.comboCount = 0;
      attacker.comboDamage = 0;
    }

    const scale = Math.max(0.45, 1 - (defender.comboHitsTaken - 1) * 0.09);
    const dmg = Math.max(
      4,
      Math.round(hit.damage * scale * (attacker.mods?.dmgMult ?? 1) * (defender.mods?.takenMult ?? 1))
    );

    defender.hp = Math.max(0, defender.hp - dmg);
    if (attacker.mods?.lifestealPct > 0 && attacker.hp > 0) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.round(dmg * attacker.mods.lifestealPct));
    }
    defender.state = 'hitstun';
    defender.stateTick = 0;
    defender.hitstunTicks = hit.hitstun || 18;
    defender.moveId = null;
    defender.crouching = false;

    const weightMult = 1 / defStats.weight;
    defender.vx = (hit.kbX || 0) * weightMult;
    defender.vy = (hit.kbY || -120) * weightMult;
    if (defender.vy < -50) {
      defender.grounded = false;
    }

    if (hit.wallBounce && Math.abs(defender.vx) > 420) {
      defender.pendingWallBounce = true;
    }

    attacker.comboCount++;
    attacker.comboDamage += dmg;
    attacker.comboDisplayTimer = 95;
    attacker.totalDamageDealt += dmg;
    if (attacker.comboCount > attacker.maxComboDealt) {
      attacker.maxComboDealt = attacker.comboCount;
    }

    // Defender builds a small bit of comeback meter on hit
    defender.meter = Math.min(MAX_FLUID_METER, defender.meter + 5);

    this.hitstopTicks = Math.max(this.hitstopTicks, hit.hitstop || 4);

    // Big fluid splash on impact!
    this._emitFluid({
      kind: 'burst',
      x: hit.hitX,
      y: hit.hitY,
      strength: 780 + dmg * 6,
      radius: 78,
      rgb: hit.rgb || FIGHTERS[attacker.fighterId].colors.fluidRGB,
      dye: 1.25
    });

    this._emitEvent({
      kind: 'hit',
      attackerSlot: attacker.slot,
      defenderSlot: defender.slot,
      x: hit.hitX,
      y: hit.hitY,
      damage: dmg,
      combo: attacker.comboCount,
      heavy: dmg >= 75
    });
  }

  _applyFluidForce(f, def, mult) {
    if (!this.fluid) return;
    const forceScale = 1.05 * def.fluidForceMult * mult;
    const ax = clamp(f.fluidPushVx, -1100, 1100) * forceScale;
    const ay = clamp(f.fluidPushVy, -1100, 1100) * forceScale * 0.72;
    f.vx += ax * FIXED_DT;
    if (!f.grounded || ay < -360) {
      f.vy += ay * FIXED_DT;
      if (ay < -450 && f.grounded) {
        f.grounded = false;
      }
    }
  }

  _integrateAndCollide(f, def) {
    const prevBottom = f.y + (f.crouching ? FIGHTER_CROUCH_HEIGHT : FIGHTER_HEIGHT) * 0.5;
    const halfW = FIGHTER_WIDTH * 0.5;
    const halfH = (f.crouching ? FIGHTER_CROUCH_HEIGHT : FIGHTER_HEIGHT) * 0.5;

    f.x += f.vx * FIXED_DT;
    f.y += f.vy * FIXED_DT;

    // Wall collisions + Wall Bounce mechanic!
    if (f.x - halfW < WALL_LEFT) {
      f.x = WALL_LEFT + halfW;
      if (f.state === 'hitstun' && f.wallBounceAvail && (f.pendingWallBounce || f.vx < -440)) {
        f.vx = Math.max(360, Math.abs(f.vx) * 0.72);
        f.vy = Math.min(f.vy, -360);
        f.grounded = false;
        f.wallBounceAvail = false;
        f.pendingWallBounce = false;
        f.hitstunTicks = Math.max(f.hitstunTicks, 24);
        this._emitFluid({ kind: 'burst', x: WALL_LEFT + 8, y: f.y, strength: 1100, radius: 85, rgb: def.colors.fluidRGB, dye: 1.2 });
        this._emitEvent({ kind: 'wallBounce', slot: f.slot, x: WALL_LEFT + 8, y: f.y });
      } else {
        f.vx = 0;
      }
    } else if (f.x + halfW > WALL_RIGHT) {
      f.x = WALL_RIGHT - halfW;
      if (f.state === 'hitstun' && f.wallBounceAvail && (f.pendingWallBounce || f.vx > 440)) {
        f.vx = -Math.max(360, Math.abs(f.vx) * 0.72);
        f.vy = Math.min(f.vy, -360);
        f.grounded = false;
        f.wallBounceAvail = false;
        f.pendingWallBounce = false;
        f.hitstunTicks = Math.max(f.hitstunTicks, 24);
        this._emitFluid({ kind: 'burst', x: WALL_RIGHT - 8, y: f.y, strength: 1100, radius: 85, rgb: def.colors.fluidRGB, dye: 1.2 });
        this._emitEvent({ kind: 'wallBounce', slot: f.slot, x: WALL_RIGHT - 8, y: f.y });
      } else {
        f.vx = 0;
      }
    }

    // Ceiling bounce
    if (f.y - halfH < CEIL_Y) {
      f.y = CEIL_Y + halfH;
      if (f.vy < 0) f.vy = -f.vy * 0.25;
    }

    // Platform one-way collision
    let landed = false;
    const newBottom = f.y + halfH;
    if (f.vy >= 0 && f.dropPlatformTicks <= 0) {
      for (const plat of this.stage.platforms) {
        if (f.x + halfW * 0.6 > plat.x && f.x - halfW * 0.6 < plat.x + plat.w) {
          if (prevBottom <= plat.y + 8 && newBottom >= plat.y) {
            f.y = plat.y - halfH;
            f.vy = 0;
            f.grounded = true;
            f.jumpsLeft = 2;
            landed = true;
            break;
          }
        }
      }
    }

    // Main floor collision
    if (!landed && f.y + halfH >= FLOOR_Y) {
      f.y = FLOOR_Y - halfH;
      if (f.state === 'hitstun' && f.vy > 480) {
        // Light ground bounce on meteor spikes!
        f.vy = -f.vy * 0.42;
        f.grounded = false;
      } else {
        f.vy = 0;
        f.grounded = true;
        f.jumpsLeft = 2;
      }
      landed = true;
    }

    if (!landed) {
      // Check if still standing on platform
      let stillOnPlat = false;
      if (f.grounded && f.dropPlatformTicks <= 0) {
        for (const plat of this.stage.platforms) {
          if (
            f.x + halfW * 0.6 > plat.x &&
            f.x - halfW * 0.6 < plat.x + plat.w &&
            Math.abs((f.y + halfH) - plat.y) <= 3
          ) {
            stillOnPlat = true;
            break;
          }
        }
      }
      if (!stillOnPlat && f.y + halfH < FLOOR_Y - 2) {
        f.grounded = false;
      }
    }
  }

  _resolvePushboxes() {
    const a = this.fighters[0];
    const b = this.fighters[1];
    // Allow dashing cross-ups!
    if (a.state === 'dash' || b.state === 'dash') return;
    if (a.state === 'ko' || b.state === 'ko') return;

    const minDist = FIGHTER_WIDTH * 0.88;
    const dx = b.x - a.x;
    const dy = Math.abs(b.y - a.y);

    if (dy < FIGHTER_HEIGHT * 0.72 && Math.abs(dx) < minDist) {
      const push = (minDist - Math.abs(dx)) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      a.x = clamp(a.x - dir * push, WALL_LEFT + FIGHTER_WIDTH * 0.5, WALL_RIGHT - FIGHTER_WIDTH * 0.5);
      b.x = clamp(b.x + dir * push, WALL_LEFT + FIGHTER_WIDTH * 0.5, WALL_RIGHT - FIGHTER_WIDTH * 0.5);
    }
  }

  _checkKO() {
    const a = this.fighters[0];
    const b = this.fighters[1];
    if (a.hp > 0 && b.hp > 0) return;

    let winner = -1;
    if (a.hp <= 0 && b.hp <= 0) {
      // Double KO! Award point to higher meter or draw
      winner = a.meter >= b.meter ? 0 : 1;
      a.state = 'ko';
      b.state = 'ko';
    } else if (a.hp <= 0) {
      winner = 1;
      a.state = 'ko';
      a.vy = -420;
      a.vx = -a.facing * 380;
    } else {
      winner = 0;
      b.state = 'ko';
      b.vy = -420;
      b.vx = -b.facing * 380;
    }

    this._finishRound(winner, 'KO');
  }

  _resolveTimeout() {
    const a = this.fighters[0];
    const b = this.fighters[1];
    const pctA = a.hp / a.maxHp;
    const pctB = b.hp / b.maxHp;
    const winner = pctA === pctB ? (a.totalDamageDealt >= b.totalDamageDealt ? 0 : 1) : (pctA > pctB ? 0 : 1);
    this._finishRound(winner, 'TIME');
  }

  _finishRound(winnerSlot, reason) {
    this.roundWinnerSlot = winnerSlot;
    this.fighters[winnerSlot].roundsWon++;
    if (this.fighters[winnerSlot].roundsWon >= this.roundsToWin) {
      this.winnerSlot = winnerSlot;
    }

    this.phase = 'roundOver';
    this.phaseTimer = ROUND_OVER_TICKS;
    if (reason === 'KO') {
      this.slowMoTicks = KO_SLOWMO_TICKS;
      const loser = this.fighters[1 - winnerSlot];
      this._emitFluid({
        kind: 'burst',
        x: loser.x,
        y: loser.y,
        strength: 2200,
        radius: 210,
        rgb: FIGHTERS[this.fighters[winnerSlot].fighterId].colors.fluidRGB,
        dye: 2.2
      });
    }
    this._emitEvent({ kind: 'roundEnd', winnerSlot, reason, round: this.round, matchWinner: this.winnerSlot });
  }

  /**
   * Compact snapshot for authoritative network synchronization.
   */
  getSnapshot() {
    return {
      t: this.tick,
      ph: this.phase,
      pt: this.phaseTimer,
      rd: this.round,
      rt: this.roundTimerTicks,
      rw: this.roundWinnerSlot,
      mw: this.winnerSlot,
      hs: this.hitstopTicks,
      sm: this.slowMoTicks,
      f: this.fighters.map((f) => ({
        s: f.slot,
        id: f.fighterId,
        x: Math.round(f.x * 10) / 10,
        y: Math.round(f.y * 10) / 10,
        vx: Math.round(f.vx),
        vy: Math.round(f.vy),
        fc: f.facing,
        hp: f.hp,
        mhp: f.maxHp,
        mt: Math.round(f.meter * 10) / 10,
        w: f.roundsWon,
        gr: f.grounded ? 1 : 0,
        cr: f.crouching ? 1 : 0,
        jl: f.jumpsLeft,
        st: f.state,
        stk: f.stateTick,
        mv: f.moveId,
        mtk: f.moveTick,
        mhc: f.moveHitConfirmed ? 1 : 0,
        hst: f.hitstunTicks,
        bst: f.blockstunTicks,
        inv: f.invulnTicks,
        dcd: f.dashCooldown,
        hb: f.hydroBoosted ? 1 : 0,
        s1c: f.special1Cd,
        s2c: f.special2Cd,
        cc: f.comboCount,
        cdm: f.comboDamage,
        cdt: f.comboDisplayTimer,
        fvX: Math.round(f.fluidPushVx),
        fvY: Math.round(f.fluidPushVy)
      })),
      pr: this.projectiles.map((p) => ({
        id: p.id,
        o: p.ownerSlot,
        k: p.kind,
        x: Math.round(p.x),
        y: Math.round(p.y),
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        r: p.radius,
        fid: p.fighterId
      })),
      vx: this.vortices.map((v) => ({
        id: v.id,
        o: v.ownerSlot,
        k: v.kind,
        x: Math.round(v.x),
        y: Math.round(v.y),
        r: v.radius,
        l: v.life,
        ml: v.maxLife,
        fid: v.fighterId
      })),
      fe: this.fluidEvents,
      ge: this.gameEvents
    };
  }
}

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}
