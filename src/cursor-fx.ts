export function cursorFx(panel: HTMLElement, color = '0, 220, 255'): () => void {
  const doc = panel.ownerDocument;
  const view = doc.defaultView!;
  const oldPosition = panel.style.position;
  if (view.getComputedStyle(panel).position === 'static') panel.style.position = 'relative';

  const layer = doc.createElement('div');
  layer.className = 'cursor-fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;border-radius:inherit;z-index:2147483647';
  const glow = doc.createElement('div');
  glow.className = 'cursor-fx-glow';
  glow.style.cssText = `position:absolute;left:0;top:0;width:300px;height:300px;margin:-150px 0 0 -150px;opacity:0;background:radial-gradient(circle,rgba(${color},.28),transparent 65%)`;
  layer.append(glow);
  panel.append(layer);

  const calm = view.matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set<Animation>();
  let mouse: { x: number; y: number } | null = null;
  let disposed = false;

  const local = (x: number, y: number) => {
    const bounds = panel.getBoundingClientRect();
    const scaleX = bounds.width > 0 ? panel.offsetWidth / bounds.width : 1;
    const scaleY = bounds.height > 0 ? panel.offsetHeight / bounds.height : 1;
    return {
      x: (x - bounds.left) * scaleX - panel.clientLeft,
      y: (y - bounds.top) * scaleY - panel.clientTop,
    };
  };

  const burst = ({ x, y }: { x: number; y: number }) => {
    if (calm.matches || disposed) return;
    const ring = doc.createElement('div');
    ring.className = 'cursor-fx-ring';
    ring.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:60px;height:60px;margin:-30px 0 0 -30px;box-sizing:border-box;border-radius:50%;border:3px solid rgb(${color})`;
    layer.append(ring);
    const animation = ring.animate(
      [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(4)', opacity: 0 }],
      { duration: 600, easing: 'ease-out' },
    );
    animations.add(animation);
    const removeRing = () => {
      animations.delete(animation);
      ring.remove();
    };
    animation.onfinish = removeRing;
    animation.oncancel = removeRing;
  };

  const move = (event: PointerEvent) => {
    mouse = local(event.clientX, event.clientY);
    glow.style.transform = `translate(${mouse.x}px,${mouse.y}px)`;
    glow.style.opacity = '1';
  };
  const leave = () => { mouse = null; glow.style.opacity = '0'; };
  const down = (event: PointerEvent) => burst(local(event.clientX, event.clientY));
  const key = (event: KeyboardEvent) => {
    if (event.repeat || event.isComposing || event.keyCode === 229) return;
    if (mouse) return burst(mouse);
    burst({ x: panel.clientWidth / 2, y: panel.clientHeight / 2 });
  };
  const stopRings = () => {
    if (calm.matches) animations.forEach((animation) => animation.cancel());
  };

  panel.addEventListener('pointermove', move, true);
  panel.addEventListener('pointerleave', leave);
  panel.addEventListener('pointerdown', down, true);
  panel.addEventListener('keydown', key, true);
  calm.addEventListener('change', stopRings);

  return () => {
    if (disposed) return;
    disposed = true;
    panel.removeEventListener('pointermove', move, true);
    panel.removeEventListener('pointerleave', leave);
    panel.removeEventListener('pointerdown', down, true);
    panel.removeEventListener('keydown', key, true);
    calm.removeEventListener('change', stopRings);
    animations.forEach((animation) => animation.cancel());
    layer.remove();
    panel.style.position = oldPosition;
  };
}
