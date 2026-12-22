/*{"w":1080,"h":1920,"dur":17.3,"vol":11,"bpm":114.84,"off":0.032,"bg":"#87979f","img":["phone-light_calendar_weather.jpg"],"fx":[["impactSoft_medium_001",0.1,0.6],["card-slide-1","b6",0.45],["click2","b13",0.7],["card-slide-3","b14",0.4],["card-slide-2","b19",0.35],["switch_002","b22",0.5],["impactSoft_medium_004","b28",0.6]]}*/
$("#wet").innerHTML = KIT.scene("rain", W, H, { ground: 1560, x: 10 });
KIT.fall($("#drops"), 90, W, H, "rain", tl, 8);
say("#h1", .1, B(6)); say("#h2", B(6), B(14));
gsap.set("#ph", { y: 1500 }); tl.to("#ph", { y: 0, duration: .7, ease: "expo.out" }, B(6)); tl.to("#ph", { y: 1500, duration: .4, ease: "power2.in" }, B(14) - .3);
tap("#t1", B(13));
// The same house on a dry day
$("#dry").innerHTML = KIT.scene("sun", W, H, { ground: 1560, x: 10, under: '<circle cx="880" cy="720" r="86" fill="#fff6d8"/>' });
cut("#dry", B(14), B(19)); say("#h3", B(14), B(19));
// Seven stops on a street grid: the order they were booked, then the shortest order, worked out here
const X = [150, 345, 540, 735, 930], Y = [720, 890, 1060, 1230, 1400, 1570];
const P = [[0, 5], [3, 0], [1, 4], [4, 3], [0, 1], [3, 5], [1, 2]].map(([a, b]) => [X[a], Y[b]]);
const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
let best = null; const walk = (done, left, d) => { if (best && d >= best.d) return; if (!left.length) { best = { d, o: done }; return; } left.forEach((i) => walk([...done, i], left.filter((j) => j !== i), d + far(P[done[done.length - 1]], P[i]))); };
walk([0], [1, 2, 3, 4, 5, 6], 0);
const path = (o) => o.map((i, k) => k ? `V${P[i][1]}H${P[i][0]}` : `M${P[i]}`).join("");
let blocks = ""; const r = KIT.rng(9); for (let i = -1; i < 6; i++) for (let j = -5; j < 9; j++) { const x = 150 + i * 195, y = 720 + j * 170; for (let q = 0; q < 2; q++) blocks += `<rect x="${x + 34 + q * 68}" y="${y + 34}" width="${46 + r() * 10}" height="${36 + r() * 10}" rx="4" fill="#cfd8d6"/><rect x="${x + 34 + q * 68}" y="${y + 100}" width="${46 + r() * 10}" height="${34 + r() * 8}" rx="4" fill="#cfd8d6"/>`; }
let roads = ""; for (let i = -1; i < 7; i++) roads += `<path d="M${150 + i * 195} 0V1920" stroke="#fff" stroke-width="26"/>`; for (let j = -5; j < 9; j++) roads += `<path d="M0 ${720 + j * 170}H1080" stroke="#fff" stroke-width="26"/>`;
const num = (i, n, c) => `<g class="${c}"><circle cx="${P[i][0]}" cy="${P[i][1]}" r="42" fill="${c === "old" ? "#5b626e" : "#0e7490"}" stroke="#fff" stroke-width="8"/><text x="${P[i][0]}" y="${P[i][1] + 15}" text-anchor="middle" font-size="42" font-weight="600" fill="#fff" font-family="Geist">${n + 1}</text></g>`;
$("#map").innerHTML = `<rect width="1080" height="1920" fill="#e4eae8"/>${blocks}${roads}<rect width="1080" height="600" fill="#e4eae8"/><path id="p0" d="${path([0, 1, 2, 3, 4, 5, 6])}" fill="none" stroke="#8c949e" stroke-width="12" stroke-linejoin="round"/><path id="p1" d="${path(best.o)}" fill="none" stroke="#0e7490" stroke-width="18" stroke-linejoin="round" stroke-linecap="round"/>${P.map((_, i) => num(i, i, "old")).join("")}${best.o.map((i, n) => num(i, n, "new")).join("")}`;
cut("#map", B(19), 0); say("#h4", B(19), B(28));
const draw = (id, t, d) => { const L = $(id).getTotalLength(); gsap.set(id, { strokeDasharray: L + 40, strokeDashoffset: L + 40, autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, t); tl.to(id, { strokeDashoffset: 0, duration: d, ease: "power1.inOut" }, t); };
draw("#p0", B(19) + .2, 1.1); tl.to("#p0", { opacity: 0, duration: .3 }, B(22)); tl.to(".old", { autoAlpha: 0, duration: .2 }, B(22));
gsap.set(".new", { autoAlpha: 0 }); draw("#p1", B(22) + .1, 1.5); tl.to(".new", { autoAlpha: 1, duration: .2, stagger: .24 }, B(22) + .1);
end(B(28) - .1);
