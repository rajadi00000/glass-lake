// Drop-down menus in the top-right controls: one open at a time; Escape or a click elsewhere closes them.
// `pairs` is a list of [toggle button, list element].
export function createMenus(container, pairs, { onOutsideGesture } = {}) {
  function show(list, open) {
    for (const [btn, l] of pairs) {
      const o = open && l === list;
      btn.setAttribute('aria-expanded', String(o));
      l.hidden = !o;
    }
  }
  for (const [btn, list] of pairs) btn.addEventListener('click', () => show(list, list.hidden));
  document.addEventListener('keydown', (e) => {
    const open = pairs.find(([, list]) => !list.hidden);
    if (e.key === 'Escape' && open) {
      // tells the game this Escape is taken, so it doesn't also pause
      e.preventDefault();
      show(null, false);
      open[0].focus();
    }
  });
  const outside = (e) => {
    if (!(e.target instanceof Node && container.contains(e.target))) {
      show(null, false);
      onOutsideGesture?.();
    }
  };
  for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, outside, true);

  return {
    close: () => show(null, false),
  };
}
