// Keyboard + mouse. Works with pointer lock, and degrades to plain mouse-move look without it.
export class Input {
  constructor(el) {
    this.el = el;
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered, cleared once per frame
    this.dx = 0;
    this.dy = 0;
    this.enabled = false;
    this.onUnlock = () => {};

    addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || (this.enabled && e.code === 'Space')) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousedown', (e) => {
      if (!this.enabled) return;
      if (e.button === 1) e.preventDefault();
      if (!this.locked) this.lock();
      this.pressed.add('Mouse' + e.button);
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (!this.enabled) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked && this.enabled) this.onUnlock();
    });
  }

  get locked() { return document.pointerLockElement === this.el; }

  lock() {
    // Rejected when the browser denies it (e.g. right after Esc); the game stays playable unlocked.
    try { this.el.requestPointerLock()?.catch?.(() => {}); } catch { /* unsupported */ }
  }

  enable() { this.enabled = true; this.dx = this.dy = 0; this.pressed.clear(); this.lock(); }

  disable() {
    this.enabled = false;
    this.keys.clear();
    if (this.locked) document.exitPointerLock();
  }

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }
  endFrame() { this.pressed.clear(); this.dx = this.dy = 0; }
}
