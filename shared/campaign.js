import { FIGHTERS } from './constants.js';

export function generateArcadeLadder(playerFighterId) {
  const rivals = ['kairo', 'pyra', 'zephyr', 'umbra'].filter((id) => id !== playerFighterId);
  return [
    {
      stageNum: 1,
      title: 'ACT I · THE FIRST CURRENT',
      opponentId: rivals[0],
      stageId: 'sanctum',
      difficulty: 'easy',
      roundsToWin: 2,
      oppMods: { maxHpMult: 0.9, dmgMult: 0.85 },
      introLine: FIGHTERS[rivals[0]].quote
    },
    {
      stageNum: 2,
      title: 'ACT II · PRESSURE RISING',
      opponentId: rivals[1],
      stageId: 'foundry',
      difficulty: 'normal',
      roundsToWin: 2,
      oppMods: { maxHpMult: 1.0, dmgMult: 0.95 },
      introLine: FIGHTERS[rivals[1]].quote
    },
    {
      stageNum: 3,
      title: 'ACT III · DEEP EDDY',
      opponentId: rivals[2],
      stageId: 'maelstrom',
      difficulty: 'hard',
      roundsToWin: 2,
      oppMods: { maxHpMult: 1.05, dmgMult: 1.02 },
      introLine: FIGHTERS[rivals[2]].quote
    },
    {
      stageNum: 4,
      title: 'ACT IV · SHADOW REFLECTION',
      opponentId: playerFighterId === 'aetheron' ? 'zephyr' : playerFighterId,
      stageId: 'sanctum',
      difficulty: 'master',
      roundsToWin: 2,
      oppMods: { maxHpMult: 1.1, dmgMult: 1.08, meterMult: 1.15 },
      introLine: 'To rule the tide, you must conquer your own current.'
    },
    {
      stageNum: 5,
      title: 'FINAL ACT · THE PRIMORDIAL SOVEREIGN',
      opponentId: 'aetheron',
      stageId: 'core',
      difficulty: 'boss',
      roundsToWin: 2,
      isBoss: true,
      oppMods: { maxHpMult: 1.25, dmgMult: 1.12, meterMult: 1.25 },
      introLine: FIGHTERS.aetheron.quote
    }
  ];
}

export const SURVIVAL_PERKS = [
  {
    id: 'surge',
    name: 'Tidal Surge',
    icon: '🌊',
    desc: '+18% Attack Damage & stronger knockback impact',
    apply: (mods, simFighter) => {
      mods.dmgMult = +(mods.dmgMult * 1.18).toFixed(2);
      if (simFighter) simFighter.hp = Math.min(simFighter.maxHp, simFighter.hp + 120);
    }
  },
  {
    id: 'core',
    name: 'Pressurized Core',
    icon: '⚡',
    desc: '+45% Fluid Meter Gain from hits & parries',
    apply: (mods, simFighter) => {
      mods.meterMult = +(mods.meterMult * 1.45).toFixed(2);
      if (simFighter) simFighter.meter = Math.min(100, simFighter.meter + 35);
    }
  },
  {
    id: 'vamp',
    name: 'Hydro Siphon',
    icon: '💠',
    desc: 'Heal 9% of all combat damage you deal',
    apply: (mods) => {
      mods.lifestealPct = +(mods.lifestealPct + 0.09).toFixed(2);
    }
  },
  {
    id: 'slipstream',
    name: 'Slipstream Mastery',
    icon: '🌪️',
    desc: '+14% Move Speed & 25% faster Special/Dash cooldowns',
    apply: (mods) => {
      mods.speedMult = +(mods.speedMult * 1.14).toFixed(2);
      mods.cdMult = +(mods.cdMult * 0.75).toFixed(2);
    }
  },
  {
    id: 'bastion',
    name: 'Abyssal Armor',
    icon: '🛡️',
    desc: '+180 Max HP & -14% incoming damage taken',
    apply: (mods, simFighter) => {
      mods.maxHpBonus += 180;
      mods.takenMult = +(mods.takenMult * 0.86).toFixed(2);
      if (simFighter) simFighter.hp += 180;
    }
  },
  {
    id: 'vitality',
    name: 'Maelstrom Mend',
    icon: '✨',
    desc: 'Immediately restore +380 HP & fill +50% Fluid Meter',
    apply: (_mods, simFighter) => {
      if (simFighter) {
        simFighter.hp = Math.min(simFighter.maxHp, simFighter.hp + 380);
        simFighter.meter = Math.min(100, simFighter.meter + 50);
      }
    }
  }
];

export const FLUID_TRIALS = [
  {
    id: 'trial_hydro_surfer',
    title: 'Trial I: Hydro-Surfer',
    desc: 'Perform 3 Hydro-Boost Dashes (dash in the direction of a flowing current) and defeat Kairo.',
    playerFighterId: 'zephyr',
    opponentId: 'kairo',
    stageId: 'sanctum',
    difficulty: 'normal',
    roundsToWin: 1,
    metric: 'hydroBoosts',
    target: 3,
    mustWin: true
  },
  {
    id: 'trial_parry_master',
    title: 'Trial II: Mirror Wave',
    desc: 'Land 3 Perfect Parries (tap Guard L/C just before impact) and defeat Pyra.',
    playerFighterId: 'kairo',
    opponentId: 'pyra',
    stageId: 'foundry',
    difficulty: 'normal',
    roundsToWin: 1,
    metric: 'parries',
    target: 3,
    mustWin: true
  },
  {
    id: 'trial_combo_artist',
    title: 'Trial III: Wall-Bounce Symphony',
    desc: 'Execute a 5+ Hit Fluid Combo against Umbra and win the match.',
    playerFighterId: 'pyra',
    opponentId: 'umbra',
    stageId: 'maelstrom',
    difficulty: 'hard',
    roundsToWin: 1,
    metric: 'maxCombo',
    target: 5,
    mustWin: true
  },
  {
    id: 'trial_sovereign',
    title: 'Trial IV: Crucible of the Core',
    desc: 'Defeat Boss Aetheron inside Primordial Core in a 1-round showdown.',
    playerFighterId: 'kairo',
    opponentId: 'aetheron',
    stageId: 'core',
    difficulty: 'boss',
    roundsToWin: 1,
    oppMods: { maxHpMult: 1.25, dmgMult: 1.1 },
    metric: 'win',
    target: 1,
    mustWin: true
  }
];
