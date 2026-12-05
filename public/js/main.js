import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  FIXED_DT,
  FIGHTERS,
  FIGHTER_IDS,
  STAGES,
  STAGE_IDS,
  MAX_FLUID_METER
} from '../shared/constants.js';
import {
  generateArcadeLadder,
  SURVIVAL_PERKS,
  FLUID_TRIALS
} from '../shared/campaign.js';
import { FluidSolver } from '../shared/fluidSolver.js';
import { Simulation } from '../shared/simulation.js';
import { BotController } from '../shared/ai.js';
import { SoundEngine } from './audio.js';
import { InputManager } from './input.js';
import { GameRenderer } from './renderer.js';
import { NetClient } from './netClient.js';

const $ = (id) => document.getElementById(id);

class FluidFightingApp {
  constructor() {
    this.canvas = $('game-canvas');
    this.renderer = new GameRenderer(this.canvas);
    this.audio = new SoundEngine();
    this.input = new InputManager();
    this.net = new NetClient();

    this.highQualityFluid = localStorage.getItem('ff_fluid_high') !== '0';
    this.visualFluid = this._createVisualFluid();
    this.renderer.setFluidQuality(this.highQualityFluid);

    // App state
    this.screen = 'menu'; // 'menu' | 'lobby' | 'match'
    this.matchMode = null; // 'online' | 'ai' | 'local2p' | 'training' | 'arcade' | 'survival' | 'trial'
    this.selectedFighter = localStorage.getItem('ff_fighter') || 'kairo';
    if (!FIGHTERS[this.selectedFighter]) this.selectedFighter = 'kairo';

    // Singleplayer Campaign / Survival / Trials state
    this.records = this._loadRecords();
    this.arcadeRun = null;
    this.survivalRun = null;
    this.activeTrial = null;

    // Offline / local simulation state
    this.localSim = null;
    this.bot = null;
    this.paused = false;

    // Online room & match state
    this.roomState = null;
    this.yourSlot = -1;
    this.onlinePlayers = [null, null];
    this.onlineStageId = 'sanctum';
    this.onlineRoundsToWin = 2;
    this.latestSnap = null;
    this.lastSnapTime = 0;
    this.displayFighters = null;
    this.inputSeq = 0;
    this.lastSentMask = -1;
    this.inputKeepaliveCounter = 0;

    // Queue timer
    this.inQueue = false;
    this.queueStartTime = 0;
    this.queueTimerHandle = null;

    // Announcer & HP trail state
    this.announcerTimeout = null;
    this.hpTrails = [1000, 1000];
    this.pendingInviteRoom = new URLSearchParams(window.location.search).get('room');

    // Frame timing
    this.lastFrameTime = performance.now();
    this.localAccumulator = 0;
    this.onlineSendAccumulator = 0;
    this.lastMousePos = null;

    this._initUI();
    this._initNetListeners();
    this._seedMenuFluid();
    this.net.connect();

    requestAnimationFrame((t) => this._loop(t));
  }

  _loadRecords() {
    let trials = [];
    try {
      trials = JSON.parse(localStorage.getItem('ff_trials_cleared') || '[]');
      if (!Array.isArray(trials)) trials = [];
    } catch {
      trials = [];
    }
    return {
      arcadeRank: localStorage.getItem('ff_arcade_rank') || '—',
      arcadeScore: Number(localStorage.getItem('ff_arcade_score') || 0),
      survivalWave: Number(localStorage.getItem('ff_survival_wave') || 0),
      trialsCleared: new Set(trials)
    };
  }

  _saveRecords() {
    localStorage.setItem('ff_arcade_rank', this.records.arcadeRank);
    localStorage.setItem('ff_arcade_score', String(this.records.arcadeScore));
    localStorage.setItem('ff_survival_wave', String(this.records.survivalWave));
    localStorage.setItem('ff_trials_cleared', JSON.stringify([...this.records.trialsCleared]));
    this._syncRecordsUI();
  }

  _syncRecordsUI() {
    $('rec-arcade').textContent =
      this.records.arcadeRank === '—'
        ? 'Arcade Best: —'
        : `Arcade: RANK ${this.records.arcadeRank} (${this.records.arcadeScore.toLocaleString()})`;
    $('rec-survival').textContent = `Survival Best: Wave ${this.records.survivalWave}`;
    $('rec-trials').textContent = `Trials: ${this.records.trialsCleared.size}/${FLUID_TRIALS.length}`;
    $('sp-trials-count').textContent = `${this.records.trialsCleared.size} / ${FLUID_TRIALS.length} CLEARED`;
    this._renderTrialsList();
  }

  _createVisualFluid() {
    const cols = this.highQualityFluid ? 160 : 112;
    const rows = this.highQualityFluid ? 90 : 63;
    return new FluidSolver(cols, rows, {
      iterations: 6,
      vorticity: 2.8,
      velDamping: 0.992,
      dyeDamping: 0.985,
      trackDye: true
    });
  }

  _seedMenuFluid() {
    this.visualFluid.addVortex(360, 320, 680, 180, 190, FIGHTERS.kairo.colors.fluidRGB, 1.2);
    this.visualFluid.addVortex(920, 380, -680, 180, 190, FIGHTERS.pyra.colors.fluidRGB, 1.2);
  }

  _initUI() {
    const unlock = () => this.audio.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });

    // Mode tabs switching
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.audio.playUI('click');
        const target = tab.dataset.tab;
        document.querySelectorAll('.mode-tab').forEach((t) => t.classList.toggle('active', t === tab));
        $('tab-sp').classList.toggle('hidden', target !== 'sp');
        $('tab-online').classList.toggle('hidden', target !== 'online');
        $('tab-local').classList.toggle('hidden', target !== 'local');
      });
    });

    // Top bar controls
    const nameInput = $('player-name-input');
    nameInput.value = this.net.playerName || '';
    nameInput.addEventListener('change', () => {
      const cleaned = nameInput.value.trim().slice(0, 16);
      if (cleaned) {
        this.net.setName(cleaned, this.selectedFighter);
        this.showToast(`Name updated to ${cleaned}`);
      }
    });

    const muteBtn = $('btn-mute');
    const syncMuteUI = () => {
      muteBtn.textContent = this.audio.muted ? 'Sound: OFF' : 'Sound: ON';
    };
    syncMuteUI();
    muteBtn.addEventListener('click', () => {
      this.audio.setMuted(!this.audio.muted);
      syncMuteUI();
      this.audio.playUI('click');
    });

    const qualBtn = $('btn-quality');
    const syncQualUI = () => {
      qualBtn.textContent = this.highQualityFluid ? 'Fluid: HIGH' : 'Fluid: MED';
    };
    syncQualUI();
    qualBtn.addEventListener('click', () => {
      this.highQualityFluid = !this.highQualityFluid;
      localStorage.setItem('ff_fluid_high', this.highQualityFluid ? '1' : '0');
      this.visualFluid = this._createVisualFluid();
      this.renderer.setFluidQuality(this.highQualityFluid);
      syncQualUI();
      this.audio.playUI('click');
    });

    if (window.location.protocol === 'file:' || this.net.staticHost) {
      $('btn-download-offline')?.classList.add('hidden');
    }
    if (this.net.staticHost && window.location.protocol !== 'file:') {
      setTimeout(() => {
        this.showToast('Static hosting: Online multiplayer is disabled here — Singleplayer, VS AI & Local modes are fully playable!');
      }, 900);
    }

    $('btn-help').addEventListener('click', () => {
      $('help-modal').classList.remove('hidden');
      this.audio.playUI('click');
    });
    $('btn-close-help').addEventListener('click', () => {
      $('help-modal').classList.add('hidden');
      this.audio.playUI('click');
    });

    this._populateFighterGrids();
    this._populateStageSelects();
    this._populateOfflineP2Select();
    this._syncRecordsUI();

    // Singleplayer Modes
    $('btn-start-arcade').addEventListener('click', () => {
      this.audio.playUI('ready');
      this._startArcadeCampaign();
    });

    $('btn-start-survival').addEventListener('click', () => {
      this.audio.playUI('ready');
      this._startSurvivalRun();
    });

    $('btn-vs-fight').addEventListener('click', () => {
      this.audio.playUI('ready');
      $('vs-splash-overlay').classList.add('hidden');
      this._launchCurrentArcadeAct();
    });

    $('btn-vs-abort').addEventListener('click', () => {
      this.audio.playUI('click');
      $('vs-splash-overlay').classList.add('hidden');
      this.arcadeRun = null;
      this._setScreen('menu');
    });

    // Online Actions
    $('btn-quick-match').addEventListener('click', () => {
      this.audio.playUI('click');
      if (this.net.status !== 'connected') {
        this.showToast('Connecting to online server — please wait a moment...', true);
        this.net.connect();
        return;
      }
      this.net.send({ type: 'quick_match', fighterId: this.selectedFighter });
    });

    $('btn-cancel-queue').addEventListener('click', () => {
      this.audio.playUI('click');
      this.net.send({ type: 'cancel_match' });
      this._hideQueue();
    });

    $('btn-create-room').addEventListener('click', () => {
      this.audio.playUI('click');
      if (this.net.status !== 'connected') {
        this.showToast('Not connected to server yet.', true);
        this.net.connect();
        return;
      }
      this.net.send({
        type: 'create_room',
        fighterId: this.selectedFighter,
        stageId: $('create-stage-select').value,
        roundsToWin: Number($('create-rounds-select').value),
        isPublic: $('create-public-check').checked
      });
    });

    $('btn-join-code').addEventListener('click', () => {
      this.audio.playUI('click');
      const code = $('join-code-input').value.trim().toUpperCase();
      if (!code || code.length < 4) {
        this.showToast('Enter a valid 5-character room code.', true);
        return;
      }
      if (this.net.status !== 'connected') {
        this.showToast('Connecting to server...', true);
        this.net.connect();
        return;
      }
      this.net.send({ type: 'join_room', code, fighterId: this.selectedFighter });
    });

    $('join-code-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('btn-join-code').click();
    });

    $('btn-refresh-rooms').addEventListener('click', () => {
      this.net.send({ type: 'list_rooms' });
    });

    // Offline / Local modes
    $('btn-vs-ai').addEventListener('click', () => {
      this.audio.playUI('ready');
      this.startLocalMatch('ai', {
        f0: this.selectedFighter,
        f1: $('offline-p2-fighter').value,
        stageId: $('offline-stage-select').value,
        difficulty: $('ai-diff-select').value,
        roundsToWin: Number($('skirmish-rounds-select').value) || 2
      });
    });

    $('btn-local-2p').addEventListener('click', () => {
      this.audio.playUI('ready');
      this.startLocalMatch('local2p', {
        f0: this.selectedFighter,
        f1: $('offline-p2-fighter').value,
        stageId: $('offline-stage-select').value,
        roundsToWin: Number($('skirmish-rounds-select').value) || 2
      });
    });

    $('btn-training').addEventListener('click', () => {
      this.audio.playUI('ready');
      this.startLocalMatch('training', {
        f0: this.selectedFighter,
        f1: $('offline-p2-fighter').value,
        stageId: $('offline-stage-select').value
      });
    });

    // Lobby controls
    $('btn-copy-invite').addEventListener('click', async () => {
      if (!this.roomState) return;
      const inviteUrl = `${window.location.origin}${window.location.pathname.replace(/\/?$/, '/')}?room=${this.roomState.code}`;
      try {
        await navigator.clipboard.writeText(inviteUrl);
        this.showToast(`Invite link copied! (${this.roomState.code})`);
      } catch {
        this.showToast(`Share code: ${this.roomState.code}`);
      }
      this.audio.playUI('click');
    });

    $('btn-leave-lobby').addEventListener('click', () => {
      this.audio.playUI('click');
      this.net.send({ type: 'leave_room' });
      this.roomState = null;
      this._setScreen('menu');
      this.net.send({ type: 'list_rooms' });
    });

    $('lobby-stage-select').addEventListener('change', () => {
      if (!this.roomState || this.roomState.hostId !== this.net.playerId) return;
      this.net.send({
        type: 'select_stage',
        stageId: $('lobby-stage-select').value,
        roundsToWin: Number($('lobby-rounds-select').value)
      });
    });

    $('lobby-rounds-select').addEventListener('change', () => {
      if (!this.roomState || this.roomState.hostId !== this.net.playerId) return;
      this.net.send({
        type: 'select_stage',
        stageId: $('lobby-stage-select').value,
        roundsToWin: Number($('lobby-rounds-select').value)
      });
    });

    $('btn-lobby-ready').addEventListener('click', () => {
      if (!this.roomState || this.yourSlot < 0) return;
      const me = this.roomState.players[this.yourSlot];
      const nextReady = !me?.ready;
      this.audio.playUI(nextReady ? 'ready' : 'click');
      this.net.send({ type: 'set_ready', ready: nextReady });
    });

    $('btn-lobby-start').addEventListener('click', () => {
      this.audio.playUI('ready');
      this.net.send({ type: 'start_match' });
    });

    document.querySelectorAll('.emote-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.net.send({ type: 'chat', text: btn.dataset.emote });
      });
    });

    $('lobby-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = $('lobby-chat-input');
      const txt = inp.value.trim();
      if (txt) {
        this.net.send({ type: 'chat', text: txt });
        inp.value = '';
      }
    });

    // In-match toolbar buttons
    $('btn-vectors').addEventListener('click', () => this._toggleVectors());
    $('btn-hitboxes').addEventListener('click', () => this._toggleHitboxes());
    $('btn-touch-toggle').addEventListener('click', () => {
      $('touch-controls').classList.toggle('hidden');
      $('btn-touch-toggle').classList.toggle('active');
    });
    $('btn-match-menu').addEventListener('click', () => this._togglePauseModal());
    $('btn-resume-match').addEventListener('click', () => this._togglePauseModal(false));
    $('btn-pause-help').addEventListener('click', () => {
      $('help-modal').classList.remove('hidden');
    });
    $('btn-forfeit-leave').addEventListener('click', () => {
      this._togglePauseModal(false);
      this._leaveCurrentMatch(true);
    });

    // Training bar controls
    $('train-dummy-select').addEventListener('change', (e) => {
      if (this.bot) this.bot.trainingAction = e.target.value;
    });
    $('train-meter-btn').addEventListener('click', () => {
      if (!this.localSim) return;
      this.localSim.infiniteMeter = !this.localSim.infiniteMeter;
      $('train-meter-btn').textContent = `Infinite Fluid: ${this.localSim.infiniteMeter ? 'ON' : 'OFF'}`;
      $('train-meter-btn').classList.toggle('active', this.localSim.infiniteMeter);
    });
    $('train-reset-btn').addEventListener('click', () => {
      if (this.localSim) {
        this.localSim.resetRound(true);
        this.visualFluid.clear();
        this.renderer.resetEffects();
      }
    });

    // Post-match buttons
    $('btn-next-act').addEventListener('click', () => {
      this.audio.playUI('ready');
      $('postmatch-overlay').classList.add('hidden');
      if (this.matchMode === 'arcade' && this.arcadeRun) {
        this._showArcadeSplash();
      }
    });

    $('btn-rematch').addEventListener('click', () => {
      this.audio.playUI('ready');
      if (this.matchMode === 'online') {
        this.net.send({ type: 'rematch_vote', vote: 'rematch' });
        $('btn-rematch').disabled = true;
        $('btn-rematch').textContent = 'WAITING FOR OPPONENT...';
      } else if (this.matchMode === 'arcade') {
        $('postmatch-overlay').classList.add('hidden');
        if (this.arcadeRun?.completed) {
          this._startArcadeCampaign();
        } else {
          this._launchCurrentArcadeAct();
        }
      } else if (this.matchMode === 'survival') {
        $('postmatch-overlay').classList.add('hidden');
        this._startSurvivalRun();
      } else {
        $('postmatch-overlay').classList.add('hidden');
        this.localSim.resetRound(true);
        this.visualFluid.clear();
        this.renderer.resetEffects();
      }
    });

    $('btn-post-lobby').addEventListener('click', () => {
      this.audio.playUI('click');
      $('postmatch-overlay').classList.add('hidden');
      if (this.matchMode === 'online') {
        this.net.send({ type: 'rematch_vote', vote: 'lobby' });
      } else {
        this._leaveCurrentMatch();
      }
    });

    $('btn-post-menu').addEventListener('click', () => {
      this.audio.playUI('click');
      $('postmatch-overlay').classList.add('hidden');
      this._leaveCurrentMatch(true);
    });

    // Global keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!$('vs-splash-overlay').classList.contains('hidden') && (e.key === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        $('btn-vs-fight').click();
        return;
      }
      if (e.key === 'Escape') {
        if (!$('help-modal').classList.contains('hidden')) {
          $('help-modal').classList.add('hidden');
          return;
        }
        if (this.screen === 'match' && $('postmatch-overlay').classList.contains('hidden') && $('perk-overlay').classList.contains('hidden')) {
          this._togglePauseModal();
        }
      } else if (this.screen === 'match' && (e.key === 'v' || e.key === 'V')) {
        this._toggleVectors();
      } else if (this.screen === 'match' && (e.key === 'b' || e.key === 'B')) {
        this._toggleHitboxes();
      }
    });

    // Interactive menu fluid pointer stirring
    window.addEventListener('pointermove', (e) => {
      if (this.screen === 'match') return;
      const rect = this.canvas.getBoundingClientRect();
      const wx = ((e.clientX - rect.left) / rect.width) * WORLD_WIDTH;
      const wy = ((e.clientY - rect.top) / rect.height) * WORLD_HEIGHT;
      if (wx < 0 || wx > WORLD_WIDTH || wy < 0 || wy > WORLD_HEIGHT) return;
      if (this.lastMousePos) {
        const vx = Math.max(-1400, Math.min(1400, (wx - this.lastMousePos.x) * 45));
        const vy = Math.max(-1400, Math.min(1400, (wy - this.lastMousePos.y) * 45));
        const rgb = FIGHTERS[this.selectedFighter].colors.fluidRGB;
        this.visualFluid.addImpulse(wx, wy, vx, vy, 58, rgb, 0.58);
      }
      this.lastMousePos = { x: wx, y: wy };
    });

    document.querySelectorAll('.touch-btn').forEach((btn) => {
      const bit = Number(btn.dataset.bit);
      const down = (e) => {
        e.preventDefault();
        this.input.setTouchBit(bit, true);
      };
      const up = (e) => {
        e.preventDefault();
        this.input.setTouchBit(bit, false);
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });

    if ('ontouchstart' in window || navigator.maxTouchPoints > 0) {
      $('touch-controls').classList.remove('hidden');
      $('btn-touch-toggle').classList.add('active');
    }

    setInterval(() => {
      if (this.screen === 'menu' && this.net.status === 'connected') {
        this.net.send({ type: 'list_rooms' });
      }
    }, 5000);
  }

  _populateFighterGrids() {
    const renderGrid = (containerId, onPick) => {
      const box = $(containerId);
      box.innerHTML = '';
      for (const id of FIGHTER_IDS) {
        const f = FIGHTERS[id];
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `fighter-card ${id === this.selectedFighter ? 'selected' : ''}`;
        card.dataset.fighterId = id;
        card.style.setProperty('--f-color', f.colors.primary);
        card.innerHTML = `
          <div class="f-card-top">
            <span class="f-name">${f.name}</span>
            <span class="f-elem">${f.isBoss ? '👑 BOSS' : f.element}</span>
          </div>
          <div class="f-title">${f.title} · ${f.maxHp} HP</div>
        `;
        card.addEventListener('click', () => {
          this.audio.playUI('click');
          onPick(id);
        });
        box.appendChild(card);
      }
    };

    const pickFighter = (id) => {
      this.selectedFighter = id;
      localStorage.setItem('ff_fighter', id);
      this._syncFighterSelectionUI();
      if (this.roomState) {
        this.net.send({ type: 'select_fighter', fighterId: id });
      }
    };

    renderGrid('menu-fighter-grid', pickFighter);
    renderGrid('lobby-fighter-grid', pickFighter);
    this._syncFighterSelectionUI();
  }

  _syncFighterSelectionUI() {
    document.querySelectorAll('.fighter-card').forEach((card) => {
      card.classList.toggle('selected', card.dataset.fighterId === this.selectedFighter);
    });
    const f = FIGHTERS[this.selectedFighter];
    $('menu-fighter-detail').innerHTML = `
      <span><b>${f.name} (${f.title}):</b> ${f.description}</span>
      <span><b>SP1:</b> ${f.special1Name} · <b>SP2:</b> ${f.special2Name} · <b>ULT:</b> ${f.ultimateName}</span>
    `;
  }

  _populateStageSelects() {
    for (const selectId of ['create-stage-select', 'offline-stage-select', 'lobby-stage-select']) {
      const sel = $(selectId);
      sel.innerHTML = '';
      for (const id of STAGE_IDS) {
        const st = STAGES[id];
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = `${st.name}`;
        sel.appendChild(opt);
      }
    }
  }

  _populateOfflineP2Select() {
    const sel = $('offline-p2-fighter');
    sel.innerHTML = '';
    for (const id of FIGHTER_IDS) {
      const f = FIGHTERS[id];
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = `${f.name} (${f.title})`;
      if (id === 'pyra') opt.selected = true;
      sel.appendChild(opt);
    }
  }

  _renderTrialsList() {
    const container = $('trials-list');
    container.innerHTML = '';
    for (const trial of FLUID_TRIALS) {
      const cleared = this.records.trialsCleared.has(trial.id);
      const row = document.createElement('div');
      row.className = `trial-row ${cleared ? 'cleared' : ''}`;
      row.innerHTML = `
        <div>
          <div class="trial-title">${cleared ? '★ ' : ''}${trial.title}</div>
          <div class="trial-desc">${trial.desc}</div>
        </div>
        <button class="btn ${cleared ? 'btn-secondary' : 'btn-primary'} btn-sm" type="button">${cleared ? 'REPLAY' : 'START'}</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        this.audio.playUI('ready');
        this._startTrial(trial);
      });
      container.appendChild(row);
    }
  }

  // ==================== SINGLEPLAYER CAMPAIGN / SURVIVAL / TRIALS ====================
  _startArcadeCampaign() {
    this.arcadeRun = {
      playerFighterId: this.selectedFighter,
      ladder: generateArcadeLadder(this.selectedFighter),
      actIndex: 0,
      score: 0,
      continuesUsed: 0,
      completed: false
    };
    this._showArcadeSplash();
  }

  _showArcadeSplash() {
    const run = this.arcadeRun;
    const act = run.ladder[run.actIndex];
    const pDef = FIGHTERS[run.playerFighterId];
    const oDef = FIGHTERS[act.opponentId];
    const stageDef = STAGES[act.stageId];

    $('vs-act-kicker').textContent = `${act.title} (${run.actIndex + 1} / ${run.ladder.length})`;
    $('vs-stage-line').textContent = `${stageDef.name.toUpperCase()} · DIFFICULTY: ${act.difficulty.toUpperCase()}`;

    $('vs-left-box').style.setProperty('--vs-col', pDef.colors.primary);
    $('vs-left-emblem').textContent = pDef.name[0];
    $('vs-left-name').textContent = pDef.name;
    $('vs-left-title').textContent = `${pDef.title} (${pDef.element})`;

    $('vs-right-box').style.setProperty('--vs-col', oDef.colors.primary);
    $('vs-right-emblem').textContent = oDef.isBoss ? '👑' : oDef.name[0];
    $('vs-right-name').textContent = oDef.name;
    $('vs-right-title').textContent = `${oDef.title} (${oDef.element})`;

    $('vs-quote').textContent = `"${act.introLine}"`;
    $('vs-splash-overlay').classList.remove('hidden');
  }

  _launchCurrentArcadeAct() {
    const run = this.arcadeRun;
    if (!run) return;
    const act = run.ladder[run.actIndex];
    this.startLocalMatch('arcade', {
      f0: run.playerFighterId,
      f1: act.opponentId,
      stageId: act.stageId,
      difficulty: act.difficulty,
      roundsToWin: act.roundsToWin,
      fighterMods: [{}, act.oppMods || {}]
    });
  }

  _startSurvivalRun() {
    this.survivalRun = {
      playerFighterId: this.selectedFighter,
      wave: 1,
      score: 0,
      perks: [],
      mods: {
        dmgMult: 1,
        takenMult: 1,
        meterMult: 1,
        lifestealPct: 0,
        maxHpMult: 1,
        maxHpBonus: 0,
        cdMult: 1,
        speedMult: 1
      },
      carryHp: null,
      carryMeter: 25
    };
    this._launchSurvivalWave();
  }

  _launchSurvivalWave() {
    const run = this.survivalRun;
    const wave = run.wave;
    const pool = wave % 5 === 0 ? ['aetheron'] : ['kairo', 'pyra', 'zephyr', 'umbra'];
    const oppId = pool[(wave * 3 + Math.floor(Math.random() * pool.length)) % pool.length];
    const stageId = wave % 5 === 0 ? 'core' : STAGE_IDS[wave % STAGE_IDS.length];
    const diff = wave === 1 ? 'easy' : wave <= 3 ? 'normal' : wave <= 5 ? 'hard' : (wave % 5 === 0 ? 'boss' : 'master');
    const oppScale = 0.85 + Math.min(0.65, (wave - 1) * 0.08);

    this.startLocalMatch('survival', {
      f0: run.playerFighterId,
      f1: oppId,
      stageId,
      difficulty: diff,
      roundsToWin: 1,
      fighterMods: [
        { ...run.mods },
        { maxHpMult: oppScale, dmgMult: 0.85 + (wave - 1) * 0.06 }
      ]
    });

    if (run.carryHp !== null && this.localSim) {
      const f0 = this.localSim.fighters[0];
      f0.hp = Math.min(f0.maxHp, Math.max(120, Math.round(run.carryHp)));
      f0.meter = Math.min(MAX_FLUID_METER, run.carryMeter);
      this.hpTrails[0] = f0.hp;
    }
  }

  _showSurvivalPerkDraft() {
    const run = this.survivalRun;
    $('perk-wave-title').textContent = `CHOOSE A HYDRO BLESSING FOR WAVE ${run.wave + 1}`;
    $('perk-hp-summary').textContent =
      `Current HP: ${Math.ceil(run.carryHp)} · Active Perks: ${run.perks.length ? run.perks.join(', ') : 'None yet'}`;

    const shuffled = [...SURVIVAL_PERKS].sort(() => Math.random() - 0.5).slice(0, 3);
    const row = $('perk-cards-row');
    row.innerHTML = '';

    for (const perk of shuffled) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'perk-card';
      card.innerHTML = `
        <div class="perk-icon">${perk.icon}</div>
        <div class="perk-name">${perk.name}</div>
        <div class="perk-desc">${perk.desc}</div>
      `;
      card.addEventListener('click', () => {
        this.audio.playUI('ready');
        const tempState = { hp: run.carryHp, maxHp: Math.round(FIGHTERS[run.playerFighterId].maxHp + run.mods.maxHpBonus), meter: run.carryMeter };
        perk.apply(run.mods, tempState);
        run.carryHp = tempState.hp;
        run.carryMeter = tempState.meter;
        run.perks.push(perk.name);
        run.wave++;
        $('perk-overlay').classList.add('hidden');
        this._launchSurvivalWave();
      });
      row.appendChild(card);
    }

    $('perk-overlay').classList.remove('hidden');
  }

  _startTrial(trial) {
    this.activeTrial = trial;
    this.startLocalMatch('trial', {
      f0: trial.playerFighterId,
      f1: trial.opponentId,
      stageId: trial.stageId,
      difficulty: trial.difficulty,
      roundsToWin: trial.roundsToWin,
      fighterMods: [{}, trial.oppMods || {}]
    });
  }

  // ==================== NETWORK LISTENERS ====================
  _initNetListeners() {
    this.net.on('status', ({ status }) => {
      this._updateConnPill();
      if (status === 'connected') {
        if (!$('player-name-input').value && this.net.playerName) {
          $('player-name-input').value = this.net.playerName;
        }
        this.net.send({ type: 'list_rooms' });
        if (this.pendingInviteRoom) {
          const code = this.pendingInviteRoom.toUpperCase().trim();
          this.pendingInviteRoom = null;
          this.net.send({ type: 'join_room', code, fighterId: this.selectedFighter });
        }
      }
    });

    this.net.on('welcome', (msg) => {
      if (!$('player-name-input').value) {
        $('player-name-input').value = msg.name;
      }
      this._updateConnPill();
    });

    this.net.on('pong', () => this._updateConnPill());
    this.net.on('server_stats', () => this._updateConnPill());

    this.net.on('rooms_list', (msg) => {
      this._renderPublicRooms(msg.rooms || []);
    });

    this.net.on('queue_status', (msg) => {
      if (msg.inQueue) {
        this._showQueue();
      } else {
        this._hideQueue();
      }
    });

    this.net.on('match_found', (msg) => {
      this._hideQueue();
      this.audio.playUI('ready');
      this.showToast(`Opponent found! Joined Arena ${msg.code}`);
    });

    this.net.on('room_joined', (msg) => {
      this.yourSlot = msg.slot;
      this._hideQueue();
      $('lobby-chat-log').innerHTML = '';
      this._appendChatSystem(`Joined room ${msg.code} as ${msg.slot >= 0 ? `Player ${msg.slot + 1}` : 'Spectator'}.`);
    });

    this.net.on('room_state', (room) => {
      this.roomState = room;
      const foundIdx = room.players.findIndex((p) => p && p.id === this.net.playerId);
      this.yourSlot = foundIdx;
      if (room.status === 'lobby' && this.screen !== 'lobby') {
        this._setScreen('lobby');
      }
      this._renderLobby(room);
    });

    this.net.on('returned_to_lobby', () => {
      $('postmatch-overlay').classList.add('hidden');
      this.matchMode = null;
      this.latestSnap = null;
      this.displayFighters = null;
      this._setScreen('lobby');
    });

    this.net.on('opponent_left', (msg) => {
      $('postmatch-overlay').classList.add('hidden');
      this.showToast(msg.message || 'Opponent left the match.', true);
      this.matchMode = null;
      this.latestSnap = null;
      this.displayFighters = null;
      this._setScreen('lobby');
    });

    this.net.on('chat', (msg) => {
      const log = $('lobby-chat-log');
      const row = document.createElement('div');
      const slotColor = msg.slot === 0 ? '#67e8f9' : msg.slot === 1 ? '#fda4af' : '#c4b5fd';
      row.innerHTML = `<b style="color:${slotColor}">${this._escapeHtml(msg.fromName)}:</b> ${this._escapeHtml(msg.text)}`;
      log.appendChild(row);
      log.scrollTop = log.scrollHeight;
    });

    this.net.on('error', (err) => {
      this.audio.playUI('error');
      this.showToast(err.message || 'Server error', true);
    });

    this.net.on('match_start', (msg) => {
      this._startOnlineMatch(msg);
    });

    this.net.on('snapshot', (msg) => {
      if (this.matchMode !== 'online' || !msg.s) return;
      this._handleOnlineSnapshot(msg.s);
    });

    this.net.on('match_over', (msg) => {
      if (this.matchMode !== 'online') return;
      this._showPostMatch(msg.winnerSlot, msg.stats, msg.reason);
    });

    this.net.on('rematch_status', (msg) => {
      const note = $('rematch-status-note');
      const v0 = msg.votes?.[0];
      const v1 = msg.votes?.[1];
      const count = (v0 === 'rematch' ? 1 : 0) + (v1 === 'rematch' ? 1 : 0);
      note.classList.remove('hidden');
      note.textContent = `Rematch votes: ${count}/2 ready`;
    });
  }

  _updateConnPill() {
    const pill = $('conn-pill');
    const txt = $('conn-text');
    pill.classList.remove('conn-connected', 'conn-connecting', 'conn-disconnected');
    if (this.net.status === 'connected') {
      pill.classList.add('conn-connected');
      const pingPart = this.net.pingMs ? ` · ${this.net.pingMs}ms` : '';
      txt.textContent = `Online · ${this.net.onlineCount} active${pingPart}`;
    } else if (this.net.status === 'offline') {
      pill.classList.add('conn-connected');
      txt.textContent = 'Offline Edition · Ready';
    } else if (this.net.status === 'connecting') {
      pill.classList.add('conn-connecting');
      txt.textContent = 'Connecting to server...';
    } else {
      pill.classList.add('conn-disconnected');
      txt.textContent = 'Reconnecting...';
    }
  }

  _renderPublicRooms(rooms) {
    const list = $('public-rooms-list');
    if (!rooms.length) {
      list.innerHTML = '<div class="empty-rooms">No public arenas open yet — create one or hit Quick Match!</div>';
      return;
    }
    list.innerHTML = '';
    for (const r of rooms) {
      const row = document.createElement('div');
      row.className = 'room-item';
      const label = r.playerCount < 2 ? 'Join (1/2)' : 'Spectate (2/2)';
      row.innerHTML = `
        <span><b>${this._escapeHtml(r.hostName)}</b> · ${this._escapeHtml(r.stageName)} <code>${r.code}</code></span>
        <button class="btn btn-secondary btn-sm" type="button">${label}</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        this.audio.playUI('click');
        this.net.send({ type: 'join_room', code: r.code, fighterId: this.selectedFighter });
      });
      list.appendChild(row);
    }
  }

  _renderLobby(room) {
    $('lobby-room-code').textContent = room.code;
    $('lobby-visibility-badge').textContent = room.isPublic ? 'PUBLIC' : 'PRIVATE';
    $('lobby-spectator-badge').textContent = `${room.spectatorCount || 0} Spectators`;

    for (let i = 0; i < 2; i++) {
      const el = $(`lobby-slot-${i}`);
      const p = room.players[i];
      if (!p) {
        el.className = 'slot-card';
        el.innerHTML = `
          <div>
            <div class="slot-player-name" style="color:var(--muted)">Waiting for Player ${i + 1}...</div>
            <div class="slot-fighter-sub">Share room code <code>${room.code}</code> or invite link!</div>
          </div>
          <span class="ready-badge is-waiting">OPEN</span>
        `;
      } else {
        const f = FIGHTERS[p.fighterId] || FIGHTERS.kairo;
        const isMe = p.id === this.net.playerId;
        const isHost = p.id === room.hostId;
        el.className = `slot-card ${p.ready ? 'ready' : ''}`;
        el.innerHTML = `
          <div>
            <div class="slot-player-name" style="color:${f.colors.primary}">
              ${this._escapeHtml(p.name)} ${isMe ? '(YOU)' : ''} ${isHost ? '★' : ''}
            </div>
            <div class="slot-fighter-sub">${f.name} · ${f.title} (${f.element})</div>
          </div>
          <span class="ready-badge ${p.ready ? 'is-ready' : 'is-waiting'}">${p.ready ? 'READY' : 'CHOOSING'}</span>
        `;
      }
    }

    const isHost = room.hostId === this.net.playerId;
    $('lobby-stage-select').value = room.stageId;
    $('lobby-rounds-select').value = String(room.roundsToWin);
    $('lobby-stage-select').disabled = !isHost;
    $('lobby-rounds-select').disabled = !isHost;
    $('lobby-host-note').textContent = isHost ? '(You are Host)' : '(Host Controls)';

    const mySlotPlayer = this.yourSlot >= 0 ? room.players[this.yourSlot] : null;
    const readyBtn = $('btn-lobby-ready');
    if (this.yourSlot >= 0) {
      readyBtn.classList.remove('hidden');
      readyBtn.textContent = mySlotPlayer?.ready ? 'CANCEL READY' : 'READY UP';
      readyBtn.className = mySlotPlayer?.ready ? 'btn btn-secondary btn-lg' : 'btn btn-primary btn-lg';
    } else {
      readyBtn.classList.add('hidden');
    }

    const startBtn = $('btn-lobby-start');
    if (isHost && room.players[0] && room.players[1]) {
      startBtn.classList.remove('hidden');
    } else {
      startBtn.classList.add('hidden');
    }
  }

  _showQueue() {
    this.inQueue = true;
    this.queueStartTime = Date.now();
    $('queue-overlay').classList.remove('hidden');
    if (this.queueTimerHandle) clearInterval(this.queueTimerHandle);
    const update = () => {
      const sec = Math.floor((Date.now() - this.queueStartTime) / 1000);
      const m = Math.floor(sec / 60);
      const s = String(sec % 60).padStart(2, '0');
      $('queue-timer').textContent = `${m}:${s}`;
    };
    update();
    this.queueTimerHandle = setInterval(update, 500);
  }

  _hideQueue() {
    this.inQueue = false;
    $('queue-overlay').classList.add('hidden');
    if (this.queueTimerHandle) {
      clearInterval(this.queueTimerHandle);
      this.queueTimerHandle = null;
    }
  }

  _setScreen(screen) {
    this.screen = screen;
    $('menu-screen').classList.toggle('hidden', screen !== 'menu');
    $('lobby-screen').classList.toggle('hidden', screen !== 'lobby');
    $('match-hud').classList.toggle('hidden', screen !== 'match');
    $('top-bar').classList.toggle('hidden', screen === 'match');
  }

  // ==================== LOCAL / SINGLEPLAYER / AI / TRAINING MATCH ====================
  startLocalMatch(mode, opts) {
    this.matchMode = mode;
    this.paused = false;
    this.input.setMode(mode === 'local2p' ? 'local2p' : 'single');

    const isTraining = mode === 'training';
    const rounds = opts.roundsToWin || 2;
    this.localSim = new Simulation({
      stageId: opts.stageId || 'sanctum',
      fighterIds: [opts.f0, opts.f1],
      roundsToWin: rounds,
      trainingMode: isTraining,
      infiniteMeter: isTraining,
      fighterMods: opts.fighterMods || [{}, {}],
      useFluidSolver: true
    });

    if (mode === 'local2p') {
      this.bot = null;
    } else if (isTraining) {
      this.bot = new BotController(1, 'normal');
      this.bot.trainingAction = $('train-dummy-select').value || 'stand';
    } else {
      this.bot = new BotController(1, opts.difficulty || 'normal');
    }

    this.visualFluid.clear();
    this.renderer.resetEffects();
    this.hpTrails = [this.localSim.fighters[0].maxHp, this.localSim.fighters[1].maxHp];

    $('postmatch-overlay').classList.add('hidden');
    $('spectator-banner').classList.add('hidden');
    $('perk-overlay').classList.add('hidden');
    $('training-bar').classList.toggle('hidden', !isTraining);
    $('train-meter-btn').textContent = 'Infinite Fluid: ON';
    $('train-meter-btn').classList.add('active');

    const p0Name = this.net.playerName || 'Player 1';
    let p1Name = 'Player 2';
    if (mode === 'arcade') p1Name = `${FIGHTERS[opts.f1].name} (ACT ${this.arcadeRun.actIndex + 1})`;
    else if (mode === 'survival') p1Name = `WAVE ${this.survivalRun.wave} RIVAL`;
    else if (mode === 'trial') p1Name = `${FIGHTERS[opts.f1].name} (TRIAL)`;
    else if (mode === 'ai') p1Name = `AI (${(opts.difficulty || 'normal').toUpperCase()})`;
    else if (isTraining) p1Name = 'DUMMY';

    this._setupHUDMeta(p0Name, p1Name, opts.f0, opts.f1, rounds);

    const modeBadges = {
      arcade: `ARCADE ACT ${this.arcadeRun?.actIndex + 1 || 1}/5`,
      survival: `SURVIVAL WAVE ${this.survivalRun?.wave || 1}`,
      trial: 'FLUID TRIAL',
      ai: `VS AI (${(opts.difficulty || 'normal').toUpperCase()})`,
      local2p: 'LOCAL 1v1',
      training: 'TRAINING'
    };
    $('hud-net-badge').textContent = modeBadges[mode] || 'LOCAL';
    this._updateSingleplayerObjectivePill();
    this._setScreen('match');
  }

  _updateSingleplayerObjectivePill() {
    const pill = $('sp-objective-pill');
    if (!this.localSim) {
      pill.classList.add('hidden');
      return;
    }

    if (this.matchMode === 'arcade' && this.arcadeRun) {
      pill.classList.remove('hidden');
      pill.textContent = `ARCADE SCORE: ${this.arcadeRun.score.toLocaleString()} · ACT ${this.arcadeRun.actIndex + 1}/5`;
    } else if (this.matchMode === 'survival' && this.survivalRun) {
      pill.classList.remove('hidden');
      const perkCount = this.survivalRun.perks.length;
      pill.textContent = `ENDLESS WAVE ${this.survivalRun.wave} · SCORE ${this.survivalRun.score.toLocaleString()} · ${perkCount} PERKS`;
    } else if (this.matchMode === 'trial' && this.activeTrial) {
      pill.classList.remove('hidden');
      const p0 = this.localSim.fighters[0];
      const t = this.activeTrial;
      let val = 0;
      let label = '';
      if (t.metric === 'hydroBoosts') {
        val = p0.hydroBoostsLanded;
        label = `HYDRO-BOOSTS: ${Math.min(val, t.target)} / ${t.target}`;
      } else if (t.metric === 'parries') {
        val = p0.parriesLanded;
        label = `PERFECT PARRIES: ${Math.min(val, t.target)} / ${t.target}`;
      } else if (t.metric === 'maxCombo') {
        val = p0.maxComboDealt;
        label = `MAX COMBO: ${Math.min(val, t.target)} / ${t.target} HITS`;
      } else {
        label = `DEFEAT BOSS AETHERON`;
      }
      pill.textContent = `${t.title.toUpperCase()} · ${label}`;
    } else {
      pill.classList.add('hidden');
    }
  }

  // ==================== ONLINE MATCH ====================
  _startOnlineMatch(msg) {
    this.matchMode = 'online';
    this.paused = false;
    this.input.setMode('single');
    this.yourSlot = msg.yourSlot;
    this.onlinePlayers = msg.players;
    this.onlineStageId = msg.stageId;
    this.onlineRoundsToWin = msg.roundsToWin || 2;
    this.inputSeq = 0;
    this.lastSentMask = -1;

    this.visualFluid.clear();
    this.renderer.resetEffects();
    $('postmatch-overlay').classList.add('hidden');
    $('training-bar').classList.add('hidden');
    $('sp-objective-pill').classList.add('hidden');
    $('rematch-status-note').classList.add('hidden');
    $('spectator-banner').classList.toggle('hidden', this.yourSlot >= 0);

    const p0 = msg.players[0];
    const p1 = msg.players[1];
    this._setupHUDMeta(
      p0?.name || 'Player 1',
      p1?.name || 'Player 2',
      p0?.fighterId || 'kairo',
      p1?.fighterId || 'pyra',
      this.onlineRoundsToWin
    );

    if (msg.initialSnapshot) {
      this.latestSnap = msg.initialSnapshot;
      this.lastSnapTime = performance.now();
      this.displayFighters = msg.initialSnapshot.f.map((f) => this._expandFighter(f));
      this.hpTrails = [this.displayFighters[0].maxHp, this.displayFighters[1].maxHp];
    }

    this._setScreen('match');
  }

  _handleOnlineSnapshot(s) {
    const prevPhase = this.latestSnap?.ph;
    const prevRound = this.latestSnap?.rd;
    this.latestSnap = s;
    this.lastSnapTime = performance.now();

    if (s.fe && s.fe.length) {
      for (const ev of s.fe) {
        this.visualFluid.applyEvent(ev);
      }
    }

    const expanded = s.f.map((f) => this._expandFighter(f));
    if (!this.displayFighters || prevRound !== s.rd || (prevPhase === 'roundOver' && s.ph === 'countdown')) {
      this.displayFighters = expanded;
    }

    if (s.ge && s.ge.length) {
      this._processGameEvents(s.ge, expanded);
    }

    if (prevPhase === 'roundOver' && s.ph === 'countdown') {
      this.visualFluid.clear();
      this.renderer.resetEffects();
      this.hpTrails = [expanded[0].maxHp, expanded[1].maxHp];
    }
  }

  _expandFighter(f) {
    return {
      slot: f.s,
      fighterId: f.id,
      x: f.x,
      y: f.y,
      vx: f.vx,
      vy: f.vy,
      facing: f.fc,
      hp: f.hp,
      maxHp: f.mhp,
      meter: f.mt,
      roundsWon: f.w,
      grounded: Boolean(f.gr),
      crouching: Boolean(f.cr),
      jumpsLeft: f.jl,
      state: f.st,
      stateTick: f.stk,
      moveId: f.mv,
      moveTick: f.mtk,
      moveHitConfirmed: Boolean(f.mhc),
      hitstunTicks: f.hst,
      blockstunTicks: f.bst,
      invulnTicks: f.inv,
      dashCooldown: f.dcd,
      hydroBoosted: Boolean(f.hb),
      special1Cd: f.s1c,
      special2Cd: f.s2c,
      comboCount: f.cc,
      comboDamage: f.cdm,
      comboDisplayTimer: f.cdt,
      fluidPushVx: f.fvX,
      fluidPushVy: f.fvY
    };
  }

  _processGameEvents(events, fighters) {
    this.renderer.handleGameEvents(events, fighters);

    for (const ev of events) {
      if (ev.kind === 'hit') this.audio.playHit(ev.heavy, ev.combo);
      else if (ev.kind === 'parry') this.audio.playParry();
      else if (ev.kind === 'block') this.audio.playBlock();
      else if (ev.kind === 'dash') this.audio.playDash(false);
      else if (ev.kind === 'hydroBoost') this.audio.playDash(true);
      else if (ev.kind === 'jump' || ev.kind === 'doubleJump') this.audio.playJump(ev.kind === 'doubleJump');
      else if (ev.kind === 'swing') this.audio.playSwing(ev.moveId?.includes('heavy'));
      else if (ev.kind === 'ultimate') {
        this.audio.playUltimate();
        const fName = FIGHTERS[ev.fighterId]?.ultimateName || 'ULTIMATE!';
        this._showAnnouncer(fName.toUpperCase(), 900);
      } else if (ev.kind === 'explosion') this.audio.playExplosion();
      else if (ev.kind === 'countdown') {
        this.audio.playAnnounce('tick');
        this._showAnnouncer(`ROUND ${this._currentRoundNum()}`, 700);
        setTimeout(() => this._showAnnouncer(String(ev.value), 550), 350);
      } else if (ev.kind === 'roundStart') {
        this.audio.playAnnounce('go');
        this._showAnnouncer('FLOW!', 800);
      } else if (ev.kind === 'roundEnd') {
        if (ev.reason === 'KO') {
          this.audio.playAnnounce('ko');
          this._showAnnouncer('K.O.!', 1600);
        } else {
          this.audio.playAnnounce('go');
          this._showAnnouncer('TIME OVER!', 1500);
        }
      }
    }
  }

  _currentRoundNum() {
    if (this.matchMode === 'online' && this.latestSnap) return this.latestSnap.rd;
    if (this.localSim) return this.localSim.round;
    return 1;
  }

  _showAnnouncer(text, ms = 900) {
    const el = $('announcer-banner');
    el.textContent = text;
    el.classList.remove('hidden');
    if (this.announcerTimeout) clearTimeout(this.announcerTimeout);
    this.announcerTimeout = setTimeout(() => {
      el.classList.add('hidden');
    }, ms);
  }

  _setupHUDMeta(name0, name1, fid0, fid1, roundsToWin) {
    $('hud-p1-name').textContent = name0;
    $('hud-p2-name').textContent = name1;
    $('hud-p1-tag').textContent = FIGHTERS[fid0]?.name || fid0.toUpperCase();
    $('hud-p2-tag').textContent = FIGHTERS[fid1]?.name || fid1.toUpperCase();

    const makeOrbs = (el) => {
      el.innerHTML = '';
      for (let i = 0; i < roundsToWin; i++) {
        const orb = document.createElement('span');
        orb.className = 'orb';
        el.appendChild(orb);
      }
    };
    makeOrbs($('hud-p1-orbs'));
    makeOrbs($('hud-p2-orbs'));
  }

  _updateHUD(fighters, round, timerTicks) {
    $('hud-round-label').textContent = `ROUND ${round}`;
    $('hud-timer').textContent = String(Math.max(0, Math.ceil(timerTicks / 60))).padStart(2, '0');

    if (this.matchMode === 'online') {
      const code = this.roomState?.code || '';
      const ping = this.net.pingMs ? `${this.net.pingMs}ms` : 'Online';
      $('hud-net-badge').textContent = `${code} · ${ping}`;
    }

    for (let i = 0; i < 2; i++) {
      const f = fighters[i];
      const prefix = i === 0 ? 'hud-p1' : 'hud-p2';
      const pct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
      $(`${prefix}-hp`).style.width = `${pct}%`;
      $(`${prefix}-hp-text`).textContent = `${Math.max(0, Math.ceil(f.hp))}`;

      this.hpTrails[i] = this.hpTrails[i] + (f.hp - this.hpTrails[i]) * 0.08;
      const trailPct = Math.max(pct, Math.min(100, (this.hpTrails[i] / f.maxHp) * 100));
      $(`${prefix}-hp-trail`).style.width = `${trailPct}%`;

      const meterPct = Math.max(0, Math.min(100, (f.meter / MAX_FLUID_METER) * 100));
      const meterEl = $(`${prefix}-meter`);
      meterEl.style.width = `${meterPct}%`;
      meterEl.classList.toggle('ult-ready', f.meter >= 100);
      $(`${prefix}-meter-text`).textContent = f.meter >= 100 ? 'ULTIMATE READY! (O / R)' : `FLUID ${Math.floor(f.meter)}%`;

      const orbs = $(`${prefix}-orbs`).children;
      for (let o = 0; o < orbs.length; o++) {
        orbs[o].classList.toggle('won', o < f.roundsWon);
      }

      const comboBox = $(i === 0 ? 'combo-p1' : 'combo-p2');
      if (f.comboCount >= 2 && f.comboDisplayTimer > 0) {
        comboBox.classList.remove('hidden');
        $(i === 0 ? 'combo-p1-count' : 'combo-p2-count').textContent = f.comboCount;
        $(i === 0 ? 'combo-p1-dmg' : 'combo-p2-dmg').textContent = `FLUID COMBO · ${f.comboDamage} DMG`;
      } else {
        comboBox.classList.add('hidden');
      }
    }
  }

  _handleLocalMatchOver() {
    const sim = this.localSim;
    const p0 = sim.fighters[0];
    const p1 = sim.fighters[1];
    const won = sim.winnerSlot === 0;

    const stats = sim.fighters.map((f, idx) => ({
      slot: idx,
      name: idx === 0 ? (this.net.playerName || 'Player 1') : (this.matchMode === 'local2p' ? 'Player 2' : FIGHTERS[f.fighterId].name),
      fighterId: f.fighterId,
      roundsWon: f.roundsWon,
      totalDamageDealt: f.totalDamageDealt,
      maxComboDealt: f.maxComboDealt,
      parriesLanded: f.parriesLanded
    }));

    // Handle Survival Wave Victory -> Perk Draft!
    if (this.matchMode === 'survival' && this.survivalRun) {
      if (won) {
        const waveScore = 1000 + p0.totalDamageDealt + p0.maxComboDealt * 150 + p0.parriesLanded * 250;
        this.survivalRun.score += waveScore;
        if (this.survivalRun.wave > this.records.survivalWave) {
          this.records.survivalWave = this.survivalRun.wave;
          this._saveRecords();
        }
        this.survivalRun.carryHp = Math.min(p0.maxHp, p0.hp + Math.round(p0.maxHp * 0.28));
        this.survivalRun.carryMeter = p0.meter;
        this._showSurvivalPerkDraft();
        return;
      } else {
        this._showPostMatch(
          1,
          stats,
          `Fell on Wave ${this.survivalRun.wave} · Final Score: ${this.survivalRun.score.toLocaleString()}`
        );
        return;
      }
    }

    // Handle Arcade Act Progression & Final Rank
    if (this.matchMode === 'arcade' && this.arcadeRun) {
      const run = this.arcadeRun;
      if (won) {
        const actScore =
          1800 +
          p0.totalDamageDealt +
          p0.maxComboDealt * 180 +
          p0.parriesLanded * 300 +
          Math.ceil(sim.roundTimerTicks / 60) * 20;
        run.score += actScore;

        if (run.actIndex + 1 < run.ladder.length) {
          run.actIndex++;
          this._showPostMatch(0, stats, `Act ${run.actIndex} Cleared! Total Arcade Score: ${run.score.toLocaleString()}`, {
            kicker: `ACT ${run.actIndex} / 5 COMPLETE`,
            showNextAct: true
          });
          return;
        } else {
          // Beat Final Boss Aetheron!
          run.completed = true;
          const bonus = run.continuesUsed === 0 ? 3000 : 0;
          run.score += bonus;
          const rank = run.score >= 22000 ? 'S' : run.score >= 16500 ? 'A' : run.score >= 12000 ? 'B' : 'C';
          const rankOrder = { S: 4, A: 3, B: 2, C: 1, '—': 0 };
          if ((rankOrder[rank] || 0) >= (rankOrder[this.records.arcadeRank] || 0) && run.score > this.records.arcadeScore) {
            this.records.arcadeRank = rank;
            this.records.arcadeScore = run.score;
          } else if (run.score > this.records.arcadeScore) {
            this.records.arcadeScore = run.score;
          }
          this._saveRecords();
          this._showPostMatch(0, stats, `AETHERON VANQUISHED! Final Score: ${run.score.toLocaleString()}`, {
            kicker: 'ARCADE GAUNTLET CONQUERED!',
            rankBadge: `RANK ${rank}`
          });
          return;
        }
      } else {
        run.continuesUsed++;
        this._showPostMatch(1, stats, `Defeated on Act ${run.actIndex + 1}. Retry this Act to keep your run!`, {
          kicker: 'ACT FAILED',
          rematchLabel: 'RETRY ACT'
        });
        return;
      }
    }

    // Handle Fluid Trials Verification
    if (this.matchMode === 'trial' && this.activeTrial) {
      const t = this.activeTrial;
      let val = 0;
      if (t.metric === 'hydroBoosts') val = p0.hydroBoostsLanded;
      else if (t.metric === 'parries') val = p0.parriesLanded;
      else if (t.metric === 'maxCombo') val = p0.maxComboDealt;
      else if (t.metric === 'win') val = won ? 1 : 0;

      const passed = val >= t.target && (!t.mustWin || won);
      if (passed) {
        this.records.trialsCleared.add(t.id);
        this._saveRecords();
        this._showPostMatch(0, stats, `Objective Complete (${val}/${t.target})!`, {
          kicker: 'TRIAL CLEARED ★',
          rankBadge: 'TRIAL COMPLETE'
        });
      } else {
        this._showPostMatch(sim.winnerSlot, stats, `Objective not yet met (${val}/${t.target} & Victory required).`, {
          kicker: 'TRIAL INCOMPLETE',
          rematchLabel: 'RETRY TRIAL'
        });
      }
      return;
    }

    // Standard VS AI / Local 2P
    this._showPostMatch(sim.winnerSlot, stats);
  }

  _showPostMatch(winnerSlot, stats, reason, extra = {}) {
    const winStats = stats?.[winnerSlot];
    const fName = FIGHTERS[winStats?.fighterId]?.name || `PLAYER ${winnerSlot + 1}`;
    const pName = winStats?.name || `Player ${winnerSlot + 1}`;
    $('postmatch-kicker').textContent = extra.kicker || 'MATCH COMPLETE';
    $('postmatch-winner').textContent = `${pName} (${fName}) WINS!`;
    $('postmatch-reason').textContent = reason || 'Victory in the Fluid Arena';

    const rankEl = $('postmatch-rank-badge');
    if (extra.rankBadge) {
      rankEl.textContent = extra.rankBadge;
      rankEl.classList.remove('hidden');
    } else {
      rankEl.classList.add('hidden');
    }

    const grid = $('postmatch-stats');
    grid.innerHTML = '';
    for (const st of stats || []) {
      const f = FIGHTERS[st.fighterId] || FIGHTERS.kairo;
      const card = document.createElement('div');
      card.className = 'stat-card';
      card.innerHTML = `
        <h4 style="color:${f.colors.primary}">${this._escapeHtml(st.name)} · ${f.name}</h4>
        <div class="stat-line"><span>Rounds Won</span><b>${st.roundsWon}</b></div>
        <div class="stat-line"><span>Total Damage</span><b>${st.totalDamageDealt}</b></div>
        <div class="stat-line"><span>Max Combo</span><b>${st.maxComboDealt} hits</b></div>
        <div class="stat-line"><span>Perfect Parries</span><b>${st.parriesLanded}</b></div>
      `;
      grid.appendChild(card);
    }

    $('btn-next-act').classList.toggle('hidden', !extra.showNextAct);
    const rematchBtn = $('btn-rematch');
    rematchBtn.disabled = false;
    rematchBtn.classList.toggle('hidden', Boolean(extra.showNextAct));
    rematchBtn.textContent = extra.rematchLabel || (this.arcadeRun?.completed ? 'PLAY ARCADE AGAIN' : 'REMATCH');
    $('btn-post-lobby').classList.toggle('hidden', this.matchMode !== 'online');
    $('rematch-status-note').classList.add('hidden');
    $('postmatch-overlay').classList.remove('hidden');
  }

  _toggleVectors() {
    this.renderer.showVectors = !this.renderer.showVectors;
    $('btn-vectors').classList.toggle('active', this.renderer.showVectors);
  }

  _toggleHitboxes() {
    this.renderer.showHitboxes = !this.renderer.showHitboxes;
    $('btn-hitboxes').classList.toggle('active', this.renderer.showHitboxes);
  }

  _togglePauseModal(forceState) {
    const modal = $('pause-modal');
    const nextOpen = forceState !== undefined ? forceState : modal.classList.contains('hidden');
    if (nextOpen) {
      if (this.matchMode !== 'online') this.paused = true;
      $('pause-subtitle').textContent =
        this.matchMode === 'online'
          ? 'Online matches stay live in the background.'
          : 'Simulation paused.';
      modal.classList.remove('hidden');
    } else {
      this.paused = false;
      modal.classList.add('hidden');
    }
  }

  _leaveCurrentMatch(fullToMenu = false) {
    if (this.matchMode === 'online') {
      if (fullToMenu) {
        this.net.send({ type: 'leave_room' });
        this.roomState = null;
        this._setScreen('menu');
      } else {
        this.net.send({ type: 'forfeit' });
        this.net.send({ type: 'leave_room' });
        this.roomState = null;
        this._setScreen('menu');
      }
    } else {
      this.localSim = null;
      this.bot = null;
      this.arcadeRun = null;
      this.survivalRun = null;
      this.activeTrial = null;
      this._setScreen('menu');
    }
    $('sp-objective-pill').classList.add('hidden');
    $('vs-splash-overlay').classList.add('hidden');
    $('perk-overlay').classList.add('hidden');
    this.matchMode = null;
    this.latestSnap = null;
    this.displayFighters = null;
    this.paused = false;
  }

  // ==================== MAIN 60FPS LOOP ====================
  _loop(now) {
    const dt = Math.min(0.08, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    if (this.screen !== 'match') {
      if (Math.random() < 0.045) {
        const f = FIGHTERS[FIGHTER_IDS[Math.floor(Math.random() * FIGHTER_IDS.length)]];
        this.visualFluid.addVortex(
          180 + Math.random() * 920,
          130 + Math.random() * 460,
          (Math.random() > 0.5 ? 1 : -1) * 460,
          110,
          145,
          f.colors.fluidRGB,
          0.5
        );
      }
      this.visualFluid.step(FIXED_DT);
      this.renderer.renderMenuFluid(this.visualFluid);
      requestAnimationFrame((t) => this._loop(t));
      return;
    }

    if (this.matchMode === 'online') {
      this._tickOnlineFrame(now, dt);
    } else if (this.localSim) {
      this._tickLocalFrame(dt);
    }

    requestAnimationFrame((t) => this._loop(t));
  }

  _tickLocalFrame(dt) {
    if (!this.paused && this.localSim.phase !== 'matchOver') {
      this.localAccumulator += dt;
      while (this.localAccumulator >= FIXED_DT) {
        this.localAccumulator -= FIXED_DT;

        const masks = this.input.getMasks();
        if (this.matchMode !== 'local2p') {
          masks[1] = this.bot ? this.bot.computeMask(this.localSim) : 0;
        }

        const prevPhase = this.localSim.phase;
        this.localSim.step(masks);

        for (const fe of this.localSim.fluidEvents) {
          this.visualFluid.applyEvent(fe);
        }
        if (this.localSim.gameEvents.length) {
          this._processGameEvents(this.localSim.gameEvents, this.localSim.fighters);
        }
        if (prevPhase === 'roundOver' && this.localSim.phase === 'countdown') {
          this.visualFluid.clear();
          this.renderer.resetEffects();
          this.hpTrails = [this.localSim.fighters[0].maxHp, this.localSim.fighters[1].maxHp];
        }
        if (this.localSim.phase === 'matchOver') {
          this._handleLocalMatchOver();
          break;
        }
      }
      this.visualFluid.step(dt);
      this._updateSingleplayerObjectivePill();
    }

    const sim = this.localSim;
    const p0Name = this.net.playerName || 'Player 1';
    const p1Name = this.matchMode === 'local2p' ? 'Player 2' : FIGHTERS[sim.fighters[1].fighterId].name;

    this._updateHUD(sim.fighters, sim.round, sim.roundTimerTicks);
    this.renderer.render(
      {
        stageId: sim.stageId,
        tick: sim.tick,
        slowMoTicks: sim.slowMoTicks,
        fighters: sim.fighters,
        projectiles: sim.projectiles.map((p) => ({
          id: p.id, k: p.kind, x: p.x, y: p.y, vx: p.vx, vy: p.vy, r: p.radius, fighterId: p.fighterId
        })),
        vortices: sim.vortices.map((v) => ({
          id: v.id, k: v.kind, x: v.x, y: v.y, r: v.radius, life: v.life, maxLife: v.maxLife, fighterId: v.fighterId
        }))
      },
      this.visualFluid,
      {
        playerNames: [p0Name, p1Name],
        isMirror: sim.fighters[0].fighterId === sim.fighters[1].fighterId
      }
    );
  }

  _tickOnlineFrame(now, dt) {
    if (this.yourSlot >= 0 && this.latestSnap?.ph === 'fighting') {
      this.onlineSendAccumulator += dt;
      while (this.onlineSendAccumulator >= FIXED_DT) {
        this.onlineSendAccumulator -= FIXED_DT;
        const mask = this.input.getMasks()[0];
        this.inputKeepaliveCounter++;
        if (mask !== this.lastSentMask || this.inputKeepaliveCounter >= 4) {
          this.inputSeq++;
          this.lastSentMask = mask;
          this.inputKeepaliveCounter = 0;
          this.net.send({ type: 'input', seq: this.inputSeq, mask });
        }
      }
    }

    this.visualFluid.step(dt);

    if (!this.latestSnap || !this.displayFighters) return;

    const s = this.latestSnap;
    const blend = 1 - Math.exp(-34 * dt);
    const extrap = Math.min(0.025, Math.max(0, (now - this.lastSnapTime) / 1000));

    for (let i = 0; i < 2; i++) {
      const target = this._expandFighter(s.f[i]);
      const disp = this.displayFighters[i];
      const dist = Math.hypot(target.x - disp.x, target.y - disp.y);
      if (dist > 110) {
        this.displayFighters[i] = target;
      } else {
        const goalX = target.x + target.vx * extrap * 0.5;
        const goalY = target.y + target.vy * extrap * 0.5;
        disp.x += (goalX - disp.x) * blend;
        disp.y += (goalY - disp.y) * blend;
        disp.vx = target.vx;
        disp.vy = target.vy;
        disp.facing = target.facing;
        disp.hp = target.hp;
        disp.maxHp = target.maxHp;
        disp.meter = target.meter;
        disp.roundsWon = target.roundsWon;
        disp.grounded = target.grounded;
        disp.crouching = target.crouching;
        disp.state = target.state;
        disp.stateTick = target.stateTick;
        disp.moveId = target.moveId;
        disp.moveTick = target.moveTick;
        disp.invulnTicks = target.invulnTicks;
        disp.hydroBoosted = target.hydroBoosted;
        disp.comboCount = target.comboCount;
        disp.comboDamage = target.comboDamage;
        disp.comboDisplayTimer = target.comboDisplayTimer;
      }
    }

    const projRender = (s.pr || []).map((p) => ({
      ...p,
      x: p.x + p.vx * extrap,
      y: p.y + p.vy * extrap
    }));

    const vortRender = (s.vx || []).map((v) => ({
      id: v.id,
      k: v.k,
      x: v.x,
      y: v.y,
      r: v.r,
      life: v.l,
      maxLife: v.ml,
      fighterId: v.fid
    }));

    this._updateHUD(this.displayFighters, s.rd, s.rt);

    const p0Name = this.onlinePlayers[0]?.name || 'Player 1';
    const p1Name = this.onlinePlayers[1]?.name || 'Player 2';
    this.renderer.render(
      {
        stageId: this.onlineStageId,
        tick: s.t,
        slowMoTicks: s.sm || 0,
        fighters: this.displayFighters,
        projectiles: projRender,
        vortices: vortRender
      },
      this.visualFluid,
      {
        playerNames: [p0Name, p1Name],
        isMirror: this.displayFighters[0].fighterId === this.displayFighters[1].fighterId
      }
    );
  }

  _appendChatSystem(text) {
    const log = $('lobby-chat-log');
    const row = document.createElement('div');
    row.style.color = '#8ea7c7';
    row.textContent = text;
    log.appendChild(row);
  }

  showToast(message, isError = false) {
    const box = $('toast-box');
    const t = document.createElement('div');
    t.className = `toast ${isError ? 'error' : ''}`;
    t.textContent = message;
    box.appendChild(t);
    setTimeout(() => t.remove(), 3400);
  }

  _escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__fluidFightingApp = new FluidFightingApp();
});
