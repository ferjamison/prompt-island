import type { HitRegion, IslandApi } from './contracts';

// Match the painted outline, including the outer concave arcs. Transparent
// margins and the cut-out corners must not catch clicks intended for other apps.
export function syncHitRegions(root: HTMLElement, api: IslandApi) {
  if (!api.setHitRegions) return () => {};
  let frame = 0;
  let until = 0;
  let previous = '';
  const inset = (radius: number, distance: number) => radius <= 0 || distance >= radius
    ? 0 : radius - Math.sqrt(Math.max(0, radius * radius - (radius - distance) ** 2));

  function sample() {
    frame = 0;
    const box = root.getBoundingClientRect();
    const css = getComputedStyle(root);
    const topRadius = Math.min(parseFloat(css.borderTopLeftRadius) || 0, box.width / 2, box.height / 2);
    const bottomRadius = Math.min(parseFloat(css.borderBottomLeftRadius) || 0, box.width / 2, box.height / 2);
    const arc = root.classList.contains('open') ? 0 : 10;
    const regions: HitRegion[] = [];
    for (let y = Math.max(0, Math.floor(box.top)); y < Math.min(innerHeight, Math.ceil(box.bottom)); y++) {
      const localY = y + .5 - box.top;
      const cut = Math.max(inset(topRadius, localY), inset(bottomRadius, box.height - localY));
      const wing = localY >= 0 && localY < arc
        ? arc - Math.sqrt(Math.max(0, arc * arc - (arc - localY) ** 2)) : 0;
      const left = Math.max(0, Math.floor(box.left + cut - wing));
      const right = Math.min(innerWidth, Math.ceil(box.right - cut + wing));
      if (right <= left) continue;
      const last = regions.at(-1);
      if (last && last.x === left && last.width === right - left && last.y + last.height === y) last.height++;
      else regions.push({ x: left, y, width: right - left, height: 1 });
    }
    const serialized = JSON.stringify(regions);
    if (serialized !== previous) { previous = serialized; api.setHitRegions!(regions); }
    if (performance.now() < until) frame = requestAnimationFrame(sample);
  }
  function schedule(track = false) {
    if (track) until = performance.now() + 500;
    if (!frame) frame = requestAnimationFrame(sample);
  }
  const resize = new ResizeObserver(() => schedule());
  resize.observe(root);
  const changes = new MutationObserver(() => schedule(true));
  changes.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
  const windowResize = () => schedule(true);
  window.addEventListener('resize', windowResize);
  schedule(true);
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    changes.disconnect();
    window.removeEventListener('resize', windowResize);
  };
}
