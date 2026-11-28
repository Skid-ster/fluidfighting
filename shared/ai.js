import { INPUT_BITS, FLOOR_Y } from './constants.js';

export class BotController {
  constructor(slot = 1, difficulty = 'normal') {
    this.slot = slot;
    this.difficulty = difficulty; // 'easy' | 'normal' | 'master'
    this.trainingAction = null; // null | 'stand' | 'guard' | 'spar'
    this.decisionTimer = 0;
    this.currentMoveMask = 0;
    this.jumpCooldown = 0;
    this.guardHoldTicks = 0;
    this.seed = 1337 + slot * 7919;
  }

  _rand() {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  computeMask(sim) {
    if (sim.phase !== 'fighting') return 0;

    if (this.trainingAction === 'stand') return 0;
    if (this.trainingAction === 'guard') return INPUT_BITS.GUARD;

    const me = sim.fighters[this.slot];
    const opp = sim.fighters[1 - this.slot];

    if (this.jumpCooldown > 0) this.jumpCooldown--;
    if (this.guardHoldTicks > 0) {
      this.guardHoldTicks--;
      return INPUT_BITS.GUARD;
    }

    const dx = opp.x - me.x;
    const absDx = Math.abs(dx);
    const dy = opp.y - me.y;
    const towardBit = dx >= 0 ? INPUT_BITS.RIGHT : INPUT_BITS.LEFT;
    const awayBit = dx >= 0 ? INPUT_BITS.LEFT : INPUT_BITS.RIGHT;

    // Aggression/reaction tuning by difficulty
    const tiers = {
      easy: { react: 0.18, parry: 0.06, think: 18 },
      normal: { react: 0.42, parry: 0.24, think: 11 },
      hard: { react: 0.58, parry: 0.38, think: 8 },
      master: { react: 0.74, parry: 0.52, think: 6 },
      boss: { react: 0.84, parry: 0.58, think: 5 }
    };
    const tier = tiers[this.difficulty] || tiers.normal;
    const reactChance = tier.react;
    const parryChance = tier.parry;

    // Defensive check against incoming projectiles or nearby attacks
    for (const p of sim.projectiles) {
      if (p.ownerSlot !== this.slot) {
        const pdx = p.x - me.x;
        const pdy = Math.abs(p.y - me.y);
        if (Math.abs(pdx) < 160 && pdy < 65 && Math.sign(p.vx) !== Math.sign(pdx)) {
          if (this._rand() < parryChance) {
            this.guardHoldTicks = 8;
            return INPUT_BITS.GUARD;
          } else if (me.grounded && this.jumpCooldown <= 0 && this._rand() < reactChance) {
            this.jumpCooldown = 28;
            return INPUT_BITS.UP | towardBit;
          }
        }
      }
    }

    // Defensive block/parry when opponent winds up close
    if (opp.state === 'attack' && absDx < 125 && Math.abs(dy) < 75 && opp.moveTick <= 8) {
      if (this._rand() < parryChance) {
        this.guardHoldTicks = 10;
        return INPUT_BITS.GUARD;
      }
    }

    // Continue combo if we just landed a hit!
    if (me.state === 'attack' && me.moveHitConfirmed) {
      const r = this._rand();
      if (me.moveId === 'light1' || me.moveId === 'light2') {
        if (me.meter >= 100 && r < reactChance * 0.6) return INPUT_BITS.ULTIMATE;
        if (r < 0.75) return INPUT_BITS.LIGHT | towardBit;
        if (me.meter >= 35 && me.special2Cd <= 0 && r < 0.9) return INPUT_BITS.SPECIAL2;
        return INPUT_BITS.HEAVY | towardBit;
      }
      if ((me.moveId === 'light3' || me.moveId === 'heavy' || me.moveId === 'upHeavy') && me.meter >= 20 && me.special1Cd <= 0) {
        if (r < reactChance) return INPUT_BITS.SPECIAL1 | towardBit;
      }
    }

    let mask = 0;

    // Movement / spacing decision periodically so AI looks natural, not jittery
    this.decisionTimer--;
    if (this.decisionTimer <= 0) {
      this.decisionTimer = tier.think;
      this.currentMoveMask = 0;

      if (absDx > 290) {
        this.currentMoveMask = towardBit;
        if (me.dashCooldown <= 0 && this._rand() < reactChance * 0.65) {
          this.currentMoveMask |= INPUT_BITS.DASH;
        }
      } else if (absDx > 95) {
        if (this._rand() < 0.78) {
          this.currentMoveMask = towardBit;
        } else if (this._rand() < 0.35) {
          this.currentMoveMask = awayBit;
        }
      } else {
        if (this._rand() < 0.32) {
          this.currentMoveMask = awayBit;
        }
      }

      // Vertical chase if opponent is on a higher platform
      if (dy < -85 && me.grounded && this.jumpCooldown <= 0 && this._rand() < 0.65) {
        this.currentMoveMask |= INPUT_BITS.UP;
        this.jumpCooldown = 26;
      }
      // Drop through platform if opponent is far below
      if (dy > 95 && me.grounded && me.y < FLOOR_Y - 90 && this._rand() < 0.55) {
        this.currentMoveMask |= INPUT_BITS.DOWN;
      }
    }

    mask |= this.currentMoveMask;

    // Offensive decisions
    const attackRoll = this._rand();
    if (me.state !== 'attack' && me.state !== 'hitstun' && me.state !== 'dash') {
      // Ultimate!
      if (me.meter >= 100 && absDx < 320 && Math.abs(dy) < 120 && attackRoll < reactChance * 0.25) {
        return towardBit | INPUT_BITS.ULTIMATE;
      }

      // Close range melee
      if (absDx < 96 && Math.abs(dy) < 75) {
        if (attackRoll < reactChance * 0.35) {
          if (dy < -30) return INPUT_BITS.UP | INPUT_BITS.LIGHT;
          return towardBit | INPUT_BITS.LIGHT;
        }
        if (attackRoll < reactChance * 0.52) {
          const heavyChoice = this._rand();
          if (heavyChoice < 0.35) return INPUT_BITS.UP | INPUT_BITS.HEAVY;
          if (heavyChoice < 0.65) return INPUT_BITS.DOWN | INPUT_BITS.HEAVY;
          return towardBit | INPUT_BITS.HEAVY;
        }
        if (me.meter >= 35 && me.special2Cd <= 0 && attackRoll < reactChance * 0.72) {
          return towardBit | INPUT_BITS.SPECIAL2;
        }
      }

      // Mid range pokes & specials
      if (absDx >= 96 && absDx < 240 && Math.abs(dy) < 90) {
        if (me.meter >= 35 && me.special2Cd <= 0 && attackRoll < reactChance * 0.16) {
          return towardBit | INPUT_BITS.SPECIAL2;
        }
        if (me.dashCooldown <= 0 && attackRoll < reactChance * 0.11) {
          return towardBit | INPUT_BITS.DASH;
        }
      }

      // Long range zoning specials
      if (absDx >= 200 && Math.abs(dy) < 100) {
        if (me.meter >= 20 && me.special1Cd <= 0 && attackRoll < reactChance * 0.13) {
          return towardBit | INPUT_BITS.SPECIAL1;
        }
      }
    }

    return mask;
  }
}
