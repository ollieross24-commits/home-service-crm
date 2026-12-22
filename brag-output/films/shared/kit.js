// Shared pieces for the Squall films: one house, one street, any weather. Every frame depends only on time.
window.KIT = (() => {
  const THEMES = {
    night: { sky: "#0e1c2f", far: "#152a40", grass: "#14312f", wall: "#43566c", lap: "#394b60", roof: "#1b293b", trim: "#93a5b8", glass: "#f1c67c", door: "#7c3230", path: "#34475a", shrub: "#1b413b" },
    rain: { sky: "#87979f", far: "#76888f", grass: "#58735f", wall: "#cfd5d3", lap: "#c0c8c6", roof: "#48555e", trim: "#eef1f0", glass: "#587380", door: "#0e7490", path: "#9fa9aa", shrub: "#44614e" },
    sun: { sky: "#cbe4ee", far: "#a3c9ba", grass: "#74a873", wall: "#f3eee2", lap: "#e6e0d2", roof: "#565b68", trim: "#ffffff", glass: "#7bb6d2", door: "#0e7490", path: "#dcd6c8", shrub: "#4f8a5b" },
    snow: { sky: "#5f7488", far: "#73889b", grass: "#eef3f7", wall: "#8fa2b1", lap: "#8395a5", roof: "#f4f8fb", trim: "#e6edf2", glass: "#f3d08a", door: "#94403a", path: "#eef3f7", shrub: "#dfe8ee" },
  };
  const ROOF = [[96, 352], [370, 138], [644, 352]], GARAGE = [[600, 436], [764, 306], [932, 436]];
  const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // The house from the street, in a 1000 x 760 box. Ground level is y = 640.
  const house = (k, o = {}) => { const t = THEMES[k];
    const laps = (x, w, y0, y1) => { let s = ""; for (let y = y0; y < y1; y += 22) s += `<path d="M${x} ${y}h${w}" stroke="${t.lap}" stroke-width="3"/>`; return s; };
    const win = (x, y, w, h) => `<rect x="${x - 9}" y="${y - 9}" width="${w + 18}" height="${h + 18}" fill="${t.trim}"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${t.glass}"/><path d="M${x + w / 2} ${y}v${h}M${x} ${y + h / 2}h${w}" stroke="${t.trim}" stroke-width="7"/>`;
    return `<path d="M644 640V420L764 326L888 420V640Z" fill="${t.wall}"/>${laps(646, 240, 436, 640)}<path d="M584 452L764 310L948 452L932 470L764 340L600 470Z" fill="${t.roof}"/>
      <rect x="690" y="492" width="156" height="148" fill="${t.trim}"/><path d="M690 529h156M690 566h156M690 603h156" stroke="${t.lap}" stroke-width="5"/>
      <path d="M140 640V340L370 160L600 340V640Z" fill="${t.wall}"/>${laps(142, 456, 350, 640)}<path d="M74 366L370 134L666 366L646 390L370 174L94 390Z" fill="${t.roof}"/>
      ${win(326, 252, 88, 76)}${win(180, 424, 116, 118)}${win(462, 424, 96, 118)}
      <rect x="332" y="446" width="92" height="194" fill="${t.trim}"/><rect x="343" y="457" width="70" height="183" fill="${t.door}"/><circle cx="400" cy="556" r="6" fill="${t.trim}"/>
      <rect x="306" y="632" width="144" height="16" fill="${t.path}"/>
      <ellipse cx="238" cy="636" rx="72" ry="30" fill="${t.shrub}"/><ellipse cx="516" cy="638" rx="60" ry="26" fill="${t.shrub}"/>${o.extra || ""}`; };
  // A full scene: sky, trees, lawn, walk and the house, for a w x h frame
  const scene = (k, w, h, o = {}) => { const t = THEMES[k], s = o.scale || 1.06, hx = o.x ?? (w - 1000 * s) / 2, gy = o.ground ?? h - 420, hy = gy - 640 * s, r = rng(o.seed || 11);
    let far = ""; for (let i = 0; i < w / 60 + 2; i++) { const x = i * 60 - 20 + r() * 20, q = 90 + r() * 120; far += `<path d="M${x - 48} ${gy + 4}L${x} ${gy - q - 60}L${x + 48} ${gy + 4}Z" fill="${t.far}"/>`; }
    const px = hx + 378 * s;
    return `<rect width="${w}" height="${h}" fill="${t.sky}"/>${far}<rect y="${gy}" width="${w}" height="${h - gy}" fill="${t.grass}"/><path class="walk" d="M${px - 48} ${gy + 4}h96L${px + 170} ${h}H${px - 190}Z" fill="${t.path}"/>${o.under || ""}<g transform="translate(${hx} ${hy}) scale(${s})">${house(k, o)}</g>`; };
  // Points every `gap` along a line
  const along = (pts, gap) => { const out = []; let left = 0; for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], L = Math.hypot(x1 - x0, y1 - y0); let d = left; while (d <= L) { out.push([x0 + (x1 - x0) * d / L, y0 + (y1 - y0) * d / L]); d += gap; } left = d - L; } return out; };
  // Falling rain or snow: each streak is a tween that wraps, so any time can be shown on its own
  const fall = (el, n, w, h, kind, tl, dur, seed = 5) => { const r = rng(seed); let s = ""; const q = []; for (let i = 0; i < n; i++) { const x = r() * w, y = r() * h, z = .5 + r() * .5; q.push([x, y, z]); s += kind === "rain" ? `<path d="M0 0l-9 ${46 * z}" stroke="#eef4f6" stroke-width="${2.6 * z}" opacity="${.35 + .4 * z}" stroke-linecap="round"/>` : `<circle r="${3 + 6 * z}" fill="#fff" opacity="${.55 + .4 * z}"/>`; }
    el.innerHTML = s; const kids = [...el.children]; const v = kind === "rain" ? 1900 : 190; const st = { t: 0 };
    const draw = () => kids.forEach((k, i) => { const [x, y, z] = q[i]; const yy = (y + st.t * v * z) % (h + 80) - 60; const xx = kind === "rain" ? x - (yy * .19) + 100 : x + Math.sin(st.t * .9 + i) * 26; k.setAttribute("transform", `translate(${xx.toFixed(1)} ${yy.toFixed(1)})`); });
    draw(); tl.to(st, { t: dur, duration: dur, ease: "none", onUpdate: draw }, 0); };
  const helpers = (tl) => ({
    say: (id, a, b, o = {}) => { gsap.set(id, { autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, a); tl.fromTo(id + " span", { y: 60, opacity: 0 }, { y: 0, opacity: 1, duration: .5, ease: "expo.out", stagger: .09 }, a); if (b) tl.to(id, { autoAlpha: 0, y: -30, duration: .2, ease: "power2.in" }, b - .2); },
    show: (id, a, b, o = {}) => { gsap.set(id, { autoAlpha: 0 }); tl.fromTo(id, { autoAlpha: 0, y: o.y ?? 90 }, { autoAlpha: 1, y: 0, duration: o.d ?? .6, ease: "expo.out" }, a); if (b) tl.to(id, { autoAlpha: 0, y: o.outY ?? -40, duration: .25, ease: "power2.in" }, b - .25); },
    cut: (id, a, b) => { gsap.set(id, { autoAlpha: 0 }); tl.to(id, { autoAlpha: 1, duration: .3, ease: "none" }, a); if (b) tl.to(id, { autoAlpha: 0, duration: .3, ease: "none" }, b); },
    tap: (id, t) => { gsap.set(id, { autoAlpha: 0 }); tl.fromTo(id, { autoAlpha: 0, scale: 1.4 }, { autoAlpha: 1, scale: 1, duration: .18, ease: "power2.out" }, t - .18); tl.to(id, { autoAlpha: 0, scale: .8, duration: .24 }, t + .08); },
    // Swap one figure for the next inside a holder with stacked children
    steps: (sel, times) => { const el = [...document.querySelectorAll(sel)]; el.forEach((e, i) => { if (i) gsap.set(e, { autoAlpha: 0 }); if (i) tl.set(e, { autoAlpha: 1 }, times[i - 1]); if (i < el.length - 1) tl.set(e, { autoAlpha: 0 }, times[i]); }); },
    end: (a) => { gsap.set(".end", { autoAlpha: 0 }); tl.to(".end", { autoAlpha: 1, duration: .35, ease: "none" }, a); tl.fromTo(".end > *", { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: .6, ease: "expo.out", stagger: .14 }, a + .2);
      // Everything under the end card goes once it is covered
      tl.set([...document.querySelectorAll("#root > *:not(.end):not(audio)")], { autoAlpha: 0 }, a + .4); },
  });
  const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  return { THEMES, ROOF, GARAGE, rng, house, scene, along, fall, helpers, TICK };
})();
