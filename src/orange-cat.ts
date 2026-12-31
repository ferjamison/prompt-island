type CatFace = 'sleep' | 'awake';

// The reference's action order and five-second clock. Hidden windows keep the
// remaining delay instead of running a background interval or skipping poses.
export function createOrangeCat(cat: SVGSVGElement, face: (state: CatFace) => void) {
  const acts = ['sleep', 'walk', 'sleep', 'sit', 'sleep', 'hang'] as const;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let step = 0;
  let atRight = false;
  let active = false;
  let nativeVisible = true;
  let timer: number | undefined;
  let remaining = 5000;
  let deadline = 0;
  let paused: Animation[] = [];

  function act() {
    if (!active || !nativeVisible || document.hidden || calm.matches) return;
    const now = acts[step++ % acts.length];
    cat.classList.remove('walk', 'hang');
    if (now === 'walk') {
      atRight = !atRight;
      cat.classList.add('walk');
      cat.classList.toggle('left', !atRight);
      cat.style.left = atRight ? '118px' : '12px';
    }
    if (now === 'hang') cat.classList.add('hang');
    face(now === 'sleep' ? 'sleep' : 'awake');
  }
  function sync() {
    const running = active && nativeVisible && !document.hidden && !calm.matches;
    if (!running) {
      if (timer !== undefined) {
        remaining = Math.max(0, deadline - performance.now());
        clearTimeout(timer);
        timer = undefined;
      }
      for (const animation of cat.getAnimations({ subtree: true })) {
        if (animation.playState === 'running') { animation.pause(); paused.push(animation); }
      }
      return;
    }
    for (const animation of paused) {
      if (animation.playState === 'paused') animation.play();
    }
    paused = [];
    if (timer === undefined) {
      deadline = performance.now() + remaining;
      timer = window.setTimeout(() => {
        timer = undefined;
        remaining = 5000;
        act();
        sync();
      }, remaining);
    }
  }
  document.addEventListener('visibilitychange', sync);
  calm.addEventListener('change', sync);
  return {
    setActive(value: boolean) {
      if (!value && active) {
        cat.classList.remove('walk', 'hang', 'left');
        cat.style.left = '12px';
        atRight = false;
      }
      active = value;
      sync();
    },
    setVisible(value: boolean) { nativeVisible = value; sync(); },
    dispose() {
      clearTimeout(timer);
      paused = [];
      document.removeEventListener('visibilitychange', sync);
      calm.removeEventListener('change', sync);
    },
  };
}
