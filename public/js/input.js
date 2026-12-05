import { INPUT_BITS } from '../shared/constants.js';

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.touchMask = 0;
    this.mode = 'single'; // 'single' | 'local2p'

    window.addEventListener('keydown', (e) => {
      // Do not intercept typing in text inputs
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
        return;
      }
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchMask = 0;
    });
  }

  setMode(mode) {
    this.mode = mode === 'local2p' ? 'local2p' : 'single';
  }

  setTouchBit(bit, active) {
    if (active) this.touchMask |= bit;
    else this.touchMask &= ~bit;
  }

  _hasAny(...codes) {
    for (const c of codes) {
      if (this.keys.has(c)) return true;
    }
    return false;
  }

  _sampleGamepad(padIndex = 0) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    if (!pads) return 0;
    const gp = pads[padIndex];
    if (!gp) return 0;

    let mask = 0;
    const axX = gp.axes[0] || 0;
    const axY = gp.axes[1] || 0;
    const btn = (idx) => Boolean(gp.buttons[idx]?.pressed);

    if (axX < -0.35 || btn(14)) mask |= INPUT_BITS.LEFT;
    if (axX > 0.35 || btn(15)) mask |= INPUT_BITS.RIGHT;
    if (axY < -0.5 || btn(12)) mask |= INPUT_BITS.UP;
    if (axY > 0.5 || btn(13)) mask |= INPUT_BITS.DOWN;

    if (btn(2) || btn(0)) mask |= INPUT_BITS.LIGHT;     // X / A
    if (btn(3)) mask |= INPUT_BITS.HEAVY;                // Y
    if (btn(1)) mask |= INPUT_BITS.GUARD;                // B
    if (btn(4)) mask |= INPUT_BITS.SPECIAL1;             // LB
    if (btn(5)) mask |= INPUT_BITS.SPECIAL2;             // RB
    if (btn(6) || btn(7)) mask |= INPUT_BITS.DASH;       // LT / RT
    if (btn(4) && btn(5)) mask |= INPUT_BITS.ULTIMATE;   // LB + RB

    return mask;
  }

  getMasks() {
    if (this.mode === 'single') {
      let m = this.touchMask | this._sampleGamepad(0);

      if (this._hasAny('KeyA', 'ArrowLeft')) m |= INPUT_BITS.LEFT;
      if (this._hasAny('KeyD', 'ArrowRight')) m |= INPUT_BITS.RIGHT;
      if (this._hasAny('KeyW', 'ArrowUp')) m |= INPUT_BITS.UP;
      if (this._hasAny('KeyS', 'ArrowDown')) m |= INPUT_BITS.DOWN;

      if (this._hasAny('KeyJ', 'KeyZ')) m |= INPUT_BITS.LIGHT;
      if (this._hasAny('KeyK', 'KeyX')) m |= INPUT_BITS.HEAVY;
      if (this._hasAny('KeyL', 'KeyC')) m |= INPUT_BITS.GUARD;
      if (this._hasAny('ShiftLeft', 'ShiftRight', 'Space')) m |= INPUT_BITS.DASH;
      if (this._hasAny('KeyU', 'KeyQ')) m |= INPUT_BITS.SPECIAL1;
      if (this._hasAny('KeyI', 'KeyE')) m |= INPUT_BITS.SPECIAL2;
      if (this._hasAny('KeyO', 'KeyR')) m |= INPUT_BITS.ULTIMATE;

      return [m, 0];
    }

    // Local 2P shared keyboard + optional 2 controllers
    let m0 = this._sampleGamepad(0);
    if (this._hasAny('KeyA')) m0 |= INPUT_BITS.LEFT;
    if (this._hasAny('KeyD')) m0 |= INPUT_BITS.RIGHT;
    if (this._hasAny('KeyW')) m0 |= INPUT_BITS.UP;
    if (this._hasAny('KeyS')) m0 |= INPUT_BITS.DOWN;
    if (this._hasAny('KeyF')) m0 |= INPUT_BITS.LIGHT;
    if (this._hasAny('KeyG')) m0 |= INPUT_BITS.HEAVY;
    if (this._hasAny('KeyH')) m0 |= INPUT_BITS.GUARD;
    if (this._hasAny('ShiftLeft', 'Space')) m0 |= INPUT_BITS.DASH;
    if (this._hasAny('KeyQ', 'KeyT')) m0 |= INPUT_BITS.SPECIAL1;
    if (this._hasAny('KeyE', 'KeyY')) m0 |= INPUT_BITS.SPECIAL2;
    if (this._hasAny('KeyR')) m0 |= INPUT_BITS.ULTIMATE;

    let m1 = this._sampleGamepad(1);
    if (this._hasAny('ArrowLeft')) m1 |= INPUT_BITS.LEFT;
    if (this._hasAny('ArrowRight')) m1 |= INPUT_BITS.RIGHT;
    if (this._hasAny('ArrowUp')) m1 |= INPUT_BITS.UP;
    if (this._hasAny('ArrowDown')) m1 |= INPUT_BITS.DOWN;
    if (this._hasAny('KeyJ', 'Numpad1')) m1 |= INPUT_BITS.LIGHT;
    if (this._hasAny('KeyK', 'Numpad2')) m1 |= INPUT_BITS.HEAVY;
    if (this._hasAny('KeyL', 'Numpad3')) m1 |= INPUT_BITS.GUARD;
    if (this._hasAny('ShiftRight', 'Slash', 'Numpad0')) m1 |= INPUT_BITS.DASH;
    if (this._hasAny('KeyU', 'Numpad4')) m1 |= INPUT_BITS.SPECIAL1;
    if (this._hasAny('KeyI', 'Numpad5')) m1 |= INPUT_BITS.SPECIAL2;
    if (this._hasAny('KeyO', 'Numpad6')) m1 |= INPUT_BITS.ULTIMATE;

    return [m0, m1];
  }
}
