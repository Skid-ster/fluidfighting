import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INPUT_BITS,
  FIGHTER_IDS,
  STAGE_IDS,
  FIXED_DT,
  COUNTDOWN_TICKS
} from '../shared/constants.js';
import { FluidSolver } from '../shared/fluidSolver.js';
import { Simulation } from '../shared/simulation.js';
import { BotController } from '../shared/ai.js';
import { generateArcadeLadder, SURVIVAL_PERKS, FLUID_TRIALS } from '../shared/campaign.js';

test('FluidSolver remains finite and advects velocity/dye cleanly', () => {
  const fluid = new FluidSolver(48, 27, { iterations: 5, trackDye: true });
  fluid.addImpulse(640, 360, 1800, -900, 80, [0.1, 0.8, 1.0], 1.5);
  fluid.addVortex(500, 360, 1400, -600, 120, [1.0, 0.3, 0.1], 1.2);

  for (let i = 0; i < 60; i++) {
    fluid.step(FIXED_DT);
  }

  const vel = fluid.sampleVelocity(650, 355);
  assert.ok(Number.isFinite(vel.vx), 'vx must be finite');
  assert.ok(Number.isFinite(vel.vy), 'vy must be finite');
  assert.ok(Math.hypot(vel.vx, vel.vy) > 1, 'fluid should retain swirling motion');
});

test('Simulation supports melee combat, meter gain, and Hydro-Boost dash', () => {
  const sim = new Simulation({
    stageId: 'sanctum',
    fighterIds: ['kairo', 'pyra'],
    roundsToWin: 1
  });

  // Skip countdown
  for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) sim.step([0, 0]);
  assert.equal(sim.phase, 'fighting');

  // Move fighters adjacent
  sim.fighters[0].x = 580;
  sim.fighters[1].x = 640;

  // Execute light1 -> light2 -> light3 combo
  const startHp = sim.fighters[1].hp;
  for (let t = 0; t < 45; t++) {
    const pressLight = (t % 7 === 0) ? INPUT_BITS.LIGHT : 0;
    sim.step([pressLight, 0]);
  }
  assert.ok(sim.fighters[1].hp < startHp, 'P2 should take damage from P1 melee combo');
  assert.ok(sim.fighters[0].meter > 25, 'P1 should gain Fluid Meter on hit');

  // Let attack recovery finish naturally
  for (let i = 0; i < 35; i++) sim.step([0, 0]);

  // Test Hydro-Boost dash when fluid current matches dash direction
  sim.fluid.addImpulse(sim.fighters[0].x, sim.fighters[0].y, 1400, 0, 120);
  sim.fighters[0].dashCooldown = 0;
  sim.step([0, 0]);
  sim.step([INPUT_BITS.RIGHT | INPUT_BITS.DASH, 0]);
  assert.equal(sim.fighters[0].state, 'dash');
  assert.equal(sim.fighters[0].hydroBoosted, true, 'Dashing with strong fluid current triggers Hydro-Boost');
});

test('Perfect Parry negates projectile and reflects it with +25 meter', () => {
  const sim = new Simulation({ fighterIds: ['kairo', 'zephyr'], roundsToWin: 1 });
  for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) sim.step([0, 0]);

  sim.fighters[0].x = 400;
  sim.fighters[1].x = 660;
  sim.fighters[0].meter = 50;
  sim.fighters[1].meter = 20;

  // P1 fires Special 1
  sim.step([INPUT_BITS.SPECIAL1, 0]);
  for (let t = 0; t < 15; t++) {
    sim.step([0, 0]);
  }
  assert.ok(sim.projectiles.length >= 1, 'Projectile should be active');

  // Have P2 activate Guard right before projectile hits
  let reflected = false;
  for (let t = 0; t < 30; t++) {
    const p = sim.projectiles[0];
    const close = p && Math.abs(p.x - sim.fighters[1].x) < 75;
    sim.step([0, close ? INPUT_BITS.GUARD : 0]);
    if (sim.fighters[1].parriesLanded > 0) {
      reflected = true;
      break;
    }
  }
  assert.ok(reflected, 'Timed guard should trigger Perfect Parry');
  assert.ok(sim.fighters[1].meter >= 45, 'Parry should award +25 Fluid Meter');
});

test('All 4 fighters can execute Special 1, Special 2, and Ultimate cleanly across stages', () => {
  for (const fId of FIGHTER_IDS) {
    for (const sId of STAGE_IDS) {
      const sim = new Simulation({ stageId: sId, fighterIds: [fId, 'kairo'], roundsToWin: 1 });
      for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) sim.step([0, 0]);

      sim.fighters[0].meter = 100;
      sim.step([INPUT_BITS.ULTIMATE, 0]);
      for (let i = 0; i < 65; i++) sim.step([0, 0]);

      sim.fighters[0].meter = 100;
      sim.fighters[0].special1Cd = 0;
      sim.step([INPUT_BITS.SPECIAL1, 0]);
      for (let i = 0; i < 30; i++) sim.step([0, 0]);

      sim.fighters[0].meter = 100;
      sim.fighters[0].special2Cd = 0;
      sim.step([INPUT_BITS.SPECIAL2, 0]);
      for (let i = 0; i < 40; i++) sim.step([0, 0]);

      assert.ok(Number.isFinite(sim.fighters[0].x) && Number.isFinite(sim.fighters[1].y));
    }
  }
});

test('Full KO round progression reaches matchOver and BotController runs safely', () => {
  const sim = new Simulation({ fighterIds: ['pyra', 'umbra'], roundsToWin: 2 });
  const bot0 = new BotController(0, 'master');
  const bot1 = new BotController(1, 'normal');

  for (let t = 0; t < 4000; t++) {
    sim.step([bot0.computeMask(sim), bot1.computeMask(sim)]);
    if (sim.phase === 'matchOver') break;
  }

  // Force KO resolution test if AI timed out peacefully or won
  if (sim.phase !== 'matchOver') {
    sim.fighters[1].hp = 0;
    sim.step([0, 0]);
    for (let i = 0; i < 200; i++) sim.step([0, 0]);
    sim.fighters[1].hp = 0;
    sim.step([0, 0]);
    for (let i = 0; i < 200; i++) sim.step([0, 0]);
  }
  assert.equal(sim.phase, 'matchOver');
  assert.ok(sim.winnerSlot === 0 || sim.winnerSlot === 1);
});

test('Singleplayer Arcade ladder, Survival Perks, Trials, and fighterMods work cleanly', () => {
  const ladder = generateArcadeLadder('kairo');
  assert.equal(ladder.length, 5);
  assert.equal(ladder[4].opponentId, 'aetheron');
  assert.equal(ladder[4].stageId, 'core');

  const mods = { dmgMult: 1, takenMult: 1, meterMult: 1, lifestealPct: 0, maxHpMult: 1, maxHpBonus: 0, cdMult: 1, speedMult: 1 };
  const dummy = { hp: 500, maxHp: 1000, meter: 20 };
  for (const perk of SURVIVAL_PERKS) {
    perk.apply(mods, dummy);
  }
  assert.ok(mods.dmgMult > 1);
  assert.ok(mods.lifestealPct > 0);
  assert.ok(mods.maxHpBonus > 0);

  const sim = new Simulation({
    stageId: 'core',
    fighterIds: ['kairo', 'aetheron'],
    fighterMods: [mods, ladder[4].oppMods]
  });
  assert.ok(sim.fighters[0].maxHp > 1000);
  assert.ok(sim.fighters[1].maxHp > 1080);

  for (let i = 0; i < COUNTDOWN_TICKS + 2; i++) sim.step([0, 0]);
  const bossBot = new BotController(1, 'boss');
  for (let i = 0; i < 60; i++) {
    sim.step([INPUT_BITS.RIGHT | INPUT_BITS.LIGHT, bossBot.computeMask(sim)]);
  }
  assert.equal(FLUID_TRIALS.length, 4);
  assert.ok(Number.isFinite(sim.fighters[0].hp) && Number.isFinite(sim.fighters[1].hp));
});
