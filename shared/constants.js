export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;

export const WALL_LEFT = 36;
export const WALL_RIGHT = 1244;
export const CEIL_Y = 36;
export const FLOOR_Y = 640;

export const TICK_RATE = 60;
export const FIXED_DT = 1 / TICK_RATE;

export const FIGHTER_WIDTH = 44;
export const FIGHTER_HEIGHT = 86;
export const FIGHTER_CROUCH_HEIGHT = 56;

export const GRAVITY = 1950;
export const MAX_FALL_SPEED = 1180;
export const FAST_FALL_MULT = 1.45;

export const MAX_FLUID_METER = 100;
export const ROUND_TIME_SECONDS = 99;
export const COUNTDOWN_TICKS = 140; // ~2.3s "3, 2, 1, FLOW!"
export const ROUND_OVER_TICKS = 145;
export const KO_SLOWMO_TICKS = 42;

export const INPUT_BITS = {
  LEFT: 1 << 0,
  RIGHT: 1 << 1,
  UP: 1 << 2,
  DOWN: 1 << 3,
  LIGHT: 1 << 4,
  HEAVY: 1 << 5,
  SPECIAL1: 1 << 6,
  SPECIAL2: 1 << 7,
  ULTIMATE: 1 << 8,
  DASH: 1 << 9,
  GUARD: 1 << 10
};

export const FIGHTERS = {
  kairo: {
    id: 'kairo',
    name: 'KAIRO',
    title: 'Tidebreaker',
    element: 'HYDRO',
    description: 'Balanced wave-brawler. Rides pressurized currents and traps foes inside swirling maelstroms.',
    quote: 'Every wave returns to shatter the shore.',
    special1Name: 'Riptide Lance',
    special2Name: 'Maelstrom Vortex',
    ultimateName: 'Tsunami Overdrive',
    maxHp: 1000,
    moveSpeed: 430,
    airAccel: 1850,
    groundAccel: 3600,
    jumpVel: 760,
    doubleJumpVel: 700,
    dashSpeed: 880,
    weight: 1.0,
    fluidForceMult: 1.0,
    buoyancyBias: 0,
    colors: {
      primary: '#00d8ff',
      secondary: '#0a5bff',
      accent: '#a8f9ff',
      core: '#ffffff',
      fluidRGB: [0.06, 0.78, 1.0],
      altRGB: [0.05, 0.35, 0.98]
    }
  },
  pyra: {
    id: 'pyra',
    name: 'PYRA',
    title: 'Emberflux',
    element: 'PLASMA',
    description: 'Aggressive thermal striker. Ignites buoyant plasma plumes that lift combos skyward.',
    quote: 'Feel the pressure rise until everything ignites!',
    special1Name: 'Flare Jet',
    special2Name: 'Ignition Nova',
    ultimateName: 'Solar Supernova',
    maxHp: 950,
    moveSpeed: 465,
    airAccel: 1950,
    groundAccel: 3900,
    jumpVel: 775,
    doubleJumpVel: 715,
    dashSpeed: 930,
    weight: 0.94,
    fluidForceMult: 1.05,
    buoyancyBias: -140,
    colors: {
      primary: '#ff6a1a',
      secondary: '#ff1f5a',
      accent: '#ffe07d',
      core: '#fff5cc',
      fluidRGB: [1.0, 0.42, 0.08],
      altRGB: [1.0, 0.14, 0.35]
    }
  },
  zephyr: {
    id: 'zephyr',
    name: 'ZEPHYR',
    title: 'Galeweaver',
    element: 'AERO',
    description: 'Hyper-mobile aerialist. Carves tailwind slipstreams and blasts enemies with repulsor gusts.',
    quote: 'Catch the slipstream if you can even see me.',
    special1Name: 'Gale Cutter',
    special2Name: 'Tempest Repulsor',
    ultimateName: 'Eye of the Hurricane',
    maxHp: 910,
    moveSpeed: 500,
    airAccel: 2250,
    groundAccel: 4100,
    jumpVel: 805,
    doubleJumpVel: 745,
    dashSpeed: 985,
    weight: 0.88,
    fluidForceMult: 1.25,
    buoyancyBias: -35,
    colors: {
      primary: '#18f2a0',
      secondary: '#00a896',
      accent: '#c4ffea',
      core: '#ffffff',
      fluidRGB: [0.1, 0.96, 0.62],
      altRGB: [0.0, 0.68, 0.82]
    }
  },
  umbra: {
    id: 'umbra',
    name: 'UMBRA',
    title: 'Voidink',
    element: 'FERROINK',
    description: 'Heavy fluid tactician. Floods the stage with viscous ferro-ink and gravity singularities.',
    quote: 'Even light sinks inside the deep viscosity.',
    special1Name: 'Void Tendril',
    special2Name: 'Abyssal Implosion',
    ultimateName: 'Event Horizon',
    maxHp: 1060,
    moveSpeed: 400,
    airAccel: 1680,
    groundAccel: 3300,
    jumpVel: 740,
    doubleJumpVel: 685,
    dashSpeed: 840,
    weight: 1.1,
    fluidForceMult: 0.86,
    buoyancyBias: 55,
    colors: {
      primary: '#b84dff',
      secondary: '#ff2ec4',
      accent: '#f1c9ff',
      core: '#ffffff',
      fluidRGB: [0.74, 0.25, 1.0],
      altRGB: [1.0, 0.16, 0.72]
    }
  },
  aetheron: {
    id: 'aetheron',
    name: 'AETHERON',
    title: 'Abyssal Sovereign',
    element: 'PRISMATIC',
    description: 'Apex fluid sovereign wielding radiant pressure beams, orbital cyclones, and celestial deluges.',
    quote: 'All currents converge upon my throne. Kneel before the flow.',
    special1Name: 'Prismatic Ray',
    special2Name: 'Sovereign Cyclone',
    ultimateName: 'Celestial Deluge',
    maxHp: 1080,
    moveSpeed: 445,
    airAccel: 1950,
    groundAccel: 3750,
    jumpVel: 785,
    doubleJumpVel: 725,
    dashSpeed: 920,
    weight: 1.05,
    fluidForceMult: 0.92,
    buoyancyBias: -45,
    isBoss: true,
    colors: {
      primary: '#ffd166',
      secondary: '#00f5d4',
      accent: '#fff3c4',
      core: '#ffffff',
      fluidRGB: [1.0, 0.78, 0.28],
      altRGB: [0.15, 0.92, 0.95]
    }
  }
};

export const FIGHTER_IDS = Object.keys(FIGHTERS);

export const STAGES = {
  sanctum: {
    id: 'sanctum',
    name: 'Sunken Sanctum',
    subtitle: 'Twin Tidal Fountains & Caustic Temple',
    theme: {
      bgTop: '#040b1a',
      bgBottom: '#071d33',
      gridColor: 'rgba(0, 216, 255, 0.08)',
      floorTop: '#0d2e4a',
      floorBottom: '#061322',
      platformColor: '#134066',
      platformGlow: '#00d8ff'
    },
    platforms: [
      { x: 210, y: 495, w: 230 },
      { x: 840, y: 495, w: 230 }
    ],
    vents: [
      { type: 'geyser', x: 145, y: 632, vx: 65, vy: -520, radius: 58, rgb: [0.05, 0.65, 0.95], interval: 180, duration: 48, phase: 20 },
      { type: 'geyser', x: 1135, y: 632, vx: -65, vy: -520, radius: 58, rgb: [0.05, 0.65, 0.95], interval: 180, duration: 48, phase: 110 }
    ]
  },
  foundry: {
    id: 'foundry',
    name: 'Vortex Foundry',
    subtitle: 'Central Thermal Updraft & Molten Turbines',
    theme: {
      bgTop: '#12050b',
      bgBottom: '#290c14',
      gridColor: 'rgba(255, 106, 26, 0.08)',
      floorTop: '#3e171c',
      floorBottom: '#160709',
      platformColor: '#522024',
      platformGlow: '#ff6a1a'
    },
    platforms: [
      { x: 150, y: 525, w: 210 },
      { x: 505, y: 425, w: 270 },
      { x: 920, y: 525, w: 210 }
    ],
    vents: [
      { type: 'geyser', x: 640, y: 634, vx: 0, vy: -640, radius: 74, rgb: [1.0, 0.38, 0.08], interval: 150, duration: 60, phase: 0 }
    ]
  },
  maelstrom: {
    id: 'maelstrom',
    name: 'Abyssal Basin',
    subtitle: 'Alternating Cross-Currents & Monolith Perches',
    theme: {
      bgTop: '#060417',
      bgBottom: '#150c33',
      gridColor: 'rgba(184, 77, 255, 0.08)',
      floorTop: '#21174a',
      floorBottom: '#0a071b',
      platformColor: '#30206b',
      platformGlow: '#b84dff'
    },
    platforms: [
      { x: 140, y: 455, w: 200 },
      { x: 940, y: 455, w: 200 }
    ],
    vents: [
      { type: 'crosswind', x: 140, y: 590, vx: 580, vy: -80, radius: 72, rgb: [0.2, 0.85, 0.72], interval: 220, duration: 70, phase: 10 },
      { type: 'crosswind', x: 1140, y: 590, vx: -580, vy: -80, radius: 72, rgb: [0.72, 0.25, 1.0], interval: 220, duration: 70, phase: 120 }
    ]
  },
  core: {
    id: 'core',
    name: 'Primordial Core',
    subtitle: 'Celestial Astrolabe & Sovereign Confluence',
    theme: {
      bgTop: '#08061a',
      bgBottom: '#181436',
      gridColor: 'rgba(255, 209, 102, 0.08)',
      floorTop: '#25214d',
      floorBottom: '#0b091e',
      platformColor: '#352f6b',
      platformGlow: '#ffd166'
    },
    platforms: [
      { x: 240, y: 475, w: 190 },
      { x: 545, y: 375, w: 190 },
      { x: 850, y: 475, w: 190 }
    ],
    vents: [
      { type: 'geyser', x: 320, y: 632, vx: 120, vy: -560, radius: 64, rgb: [1.0, 0.78, 0.28], interval: 170, duration: 52, phase: 0 },
      { type: 'geyser', x: 960, y: 632, vx: -120, vy: -560, radius: 64, rgb: [0.15, 0.92, 0.95], interval: 170, duration: 52, phase: 85 }
    ]
  }
};

export const STAGE_IDS = Object.keys(STAGES);

export const MOVE_DATA = {
  light1: {
    name: 'Fluid Jab',
    startup: 5,
    active: 4,
    recovery: 9,
    damage: 42,
    hitstun: 14,
    blockstun: 8,
    hitstop: 3,
    kbX: 190,
    kbY: -95,
    rangeX: 68,
    rangeY: 50,
    offsetY: -8,
    selfPushX: 90,
    fluidVelX: 520,
    fluidVelY: -60,
    fluidRadius: 46,
    meterGain: 7,
    cancelable: ['light2', 'heavy', 'upHeavy', 'downHeavy', 'special1', 'special2', 'ultimate']
  },
  light2: {
    name: 'Surge Cross',
    startup: 6,
    active: 5,
    recovery: 11,
    damage: 54,
    hitstun: 16,
    blockstun: 10,
    hitstop: 4,
    kbX: 255,
    kbY: -135,
    rangeX: 76,
    rangeY: 54,
    offsetY: -10,
    selfPushX: 150,
    fluidVelX: 680,
    fluidVelY: -100,
    fluidRadius: 52,
    meterGain: 8,
    cancelable: ['light3', 'heavy', 'upHeavy', 'downHeavy', 'special1', 'special2', 'ultimate']
  },
  light3: {
    name: 'Riptide Kick',
    startup: 8,
    active: 6,
    recovery: 16,
    damage: 76,
    hitstun: 22,
    blockstun: 13,
    hitstop: 6,
    kbX: 520,
    kbY: -270,
    rangeX: 84,
    rangeY: 58,
    offsetY: -8,
    selfPushX: 220,
    fluidVelX: 960,
    fluidVelY: -220,
    fluidRadius: 62,
    meterGain: 11,
    wallBounce: true,
    cancelable: ['special1', 'special2', 'ultimate']
  },
  upLight: {
    name: 'Rising Splash',
    startup: 6,
    active: 6,
    recovery: 13,
    damage: 58,
    hitstun: 18,
    blockstun: 10,
    hitstop: 4,
    kbX: 120,
    kbY: -470,
    rangeX: 64,
    rangeY: 82,
    offsetY: -46,
    selfPushX: 40,
    fluidVelX: 180,
    fluidVelY: -820,
    fluidRadius: 54,
    meterGain: 9,
    cancelable: ['upHeavy', 'heavy', 'special1', 'special2', 'ultimate']
  },
  downLight: {
    name: 'Hydro Sweep',
    startup: 7,
    active: 5,
    recovery: 14,
    damage: 56,
    hitstun: 19,
    blockstun: 10,
    hitstop: 4,
    kbX: 240,
    kbY: -260,
    rangeX: 82,
    rangeY: 36,
    offsetY: 22,
    selfPushX: 170,
    fluidVelX: 740,
    fluidVelY: -160,
    fluidRadius: 50,
    meterGain: 8,
    cancelable: ['heavy', 'upHeavy', 'special1', 'special2', 'ultimate']
  },
  heavy: {
    name: 'Tidal Smash',
    startup: 12,
    active: 6,
    recovery: 19,
    damage: 112,
    hitstun: 27,
    blockstun: 16,
    hitstop: 8,
    kbX: 670,
    kbY: -250,
    rangeX: 92,
    rangeY: 66,
    offsetY: -8,
    selfPushX: 240,
    fluidVelX: 1280,
    fluidVelY: -180,
    fluidRadius: 74,
    meterGain: 14,
    wallBounce: true,
    cancelable: ['special1', 'special2', 'ultimate']
  },
  upHeavy: {
    name: 'Geyser Launcher',
    startup: 11,
    active: 7,
    recovery: 20,
    damage: 104,
    hitstun: 30,
    blockstun: 15,
    hitstop: 7,
    kbX: 160,
    kbY: -720,
    rangeX: 74,
    rangeY: 96,
    offsetY: -48,
    selfPushX: 60,
    fluidVelX: 220,
    fluidVelY: -1350,
    fluidRadius: 76,
    meterGain: 14,
    cancelable: ['special1', 'special2', 'ultimate']
  },
  downHeavy: {
    name: 'Abyssal Slam',
    startup: 12,
    active: 8,
    recovery: 21,
    damage: 116,
    hitstun: 26,
    blockstun: 16,
    hitstop: 8,
    kbX: 380,
    kbY: 420,
    groundKbY: -440,
    rangeX: 98,
    rangeY: 74,
    offsetY: 16,
    selfPushX: 80,
    fluidVelX: 720,
    fluidVelY: 680,
    fluidRadius: 84,
    meterGain: 15,
    radialBurst: true,
    cancelable: ['special1', 'special2', 'ultimate']
  },
  special1: {
    name: 'Special 1',
    cost: 20,
    cooldown: 24,
    startup: 10,
    active: 4,
    recovery: 14,
    meterGain: 4
  },
  special2: {
    name: 'Special 2',
    cost: 35,
    cooldown: 42,
    startup: 13,
    active: 6,
    recovery: 18,
    meterGain: 5
  },
  ultimate: {
    name: 'Ultimate Burst',
    cost: 100,
    cooldown: 60,
    startup: 18,
    active: 14,
    recovery: 22,
    meterGain: 0
  }
};
