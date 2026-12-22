/*{"w":1080,"h":1920,"dur":17.4,"vol":12,"bpm":109.96,"off":0.015,"bg":"#0e1c2f","fx":[["impactWood_medium_000",0.12,0.6],["card-slide-1","b6",0.4],["click2","b7",0.6],["click2","b8",0.6],["click2","b9",0.6],["click2","b10",0.6],["card-slide-3","b13",0.35],["switch_002","b14",0.6],["impactSoft_medium_001","b16",0.6],["switch_004","b18",0.55],["card-place-1","b21",0.5],["impactSoft_medium_004","b26",0.6]]}*/
const S = 1.06, HX = 10, GY = 1560, HY = GY - 640 * S;
const at = ([x, y]) => [HX + x * S, HY + y * S];
const art = { ground: GY, scale: S, x: HX };
$("#dark").innerHTML = KIT.scene("night", W, H, art);
// A ladder against the eave, taken away when the map does the measuring
let lad = ""; for (let i = 0; i < 12; i++) lad += `<path d="M${868 - i * 9} ${1590 - i * 48}h74" stroke="#c9d3dc" stroke-width="9"/>`;
$("#ladder").innerHTML = `<g><path d="M860 1640L748 1030M940 1640L828 1030" stroke="#c9d3dc" stroke-width="12" stroke-linecap="round"/>${lad}</g>`;
tl.to("#ladder", { x: 420, rotation: 12, transformOrigin: "900px 1640px", duration: .5, ease: "power2.in" }, B(5.2));
say("#h1", .1, B(6));
// Roof from above
const R = [[250, 640], [700, 640], [700, 800], [880, 800], [880, 1090], [250, 1090]];
let lawn = ""; const r = KIT.rng(4); for (let i = 0; i < 16; i++) { const e = i % 2; lawn += `<circle cx="${e ? 60 + r() * 100 : 965 + r() * 90}" cy="${560 + i * 74}" r="${40 + r() * 34}" fill="#2f5d47"/>`; }
$("#airmap").innerHTML = `<rect width="1080" height="1920" fill="#3d6f55"/>${lawn}<rect x="0" y="1200" width="1080" height="720" fill="#59656d"/><path d="M0 1560H1080" stroke="#c9cfd3" stroke-width="8" stroke-dasharray="60 50"/><rect x="720" y="1090" width="140" height="130" fill="#97a1a7"/><path d="M430 1090h70v110h-70Z" fill="#a9b2b6"/>
<path d="M250 640H700V1090H250Z" fill="#7a5f55"/><path d="M250 640L475 865L250 1090Z" fill="#8c6f63"/><path d="M700 640L475 865L700 1090Z" fill="#664e46"/><path d="M700 800H880V1090H700Z" fill="#735a50"/><path d="M700 945H880V1090H700Z" fill="#87695e"/>
<g id="tr" fill="none" stroke="#ffe08a" stroke-width="13" stroke-linecap="round"></g><g id="dots"></g>`;
const seg = [[R[5], R[4]], [R[0], R[1]], [R[5], R[0]], [R[1], [700, 800]]];
$("#tr").innerHTML = seg.map(([p, q]) => `<path d="M${p}L${q}"/>`).join("");
$("#dots").innerHTML = seg.map(([p, q]) => `<g><circle cx="${p[0]}" cy="${p[1]}" r="18" fill="#fff" stroke="#0e7490" stroke-width="7"/><circle cx="${q[0]}" cy="${q[1]}" r="18" fill="#fff" stroke="#0e7490" stroke-width="7"/></g>`).join("");
[...$("#tr").children].forEach((p, i) => { const L = p.getTotalLength(); gsap.set(p, { strokeDasharray: L + 20, strokeDashoffset: L + 20, autoAlpha: 0 }); tl.set(p, { autoAlpha: 1 }, B(7 + i)); tl.to(p, { strokeDashoffset: 0, duration: .42, ease: "power2.out" }, B(7 + i)); });
[...$("#dots").children].forEach((g, i) => { gsap.set(g, { opacity: 0 }); tl.to(g, { opacity: 1, duration: .1 }, B(7 + i)); });
steps(".ft", [B(7) + .2, B(8) + .2, B(9) + .2, B(10) + .2]); steps(".pr", [B(7) + .2, B(8) + .2, B(9) + .2, B(10) + .2]);
cut("#air", B(6) - .1, B(13) - .1); say("#h2", B(6), B(13));
// The lights
const pts = [...KIT.along([[92, 376], [370, 158], [648, 376]], 27), ...KIT.along([[672, 404], [764, 330], [936, 462]], 27)];
const MULTI = ["#ff5a4d", "#4ec46a", "#4f8dff", "#ffd65c"];
const bulb = (map) => pts.map((p, i) => { const [x, y] = map(p); return `<g><circle cx="${x}" cy="${y + 8}" r="30" fill="#ffd27a" opacity=".16" class="g"/><circle cx="${x}" cy="${y + 8}" r="16" fill="#ffd27a" opacity=".3" class="g"/><circle cx="${x}" cy="${y + 8}" r="8" fill="#fff0c9" class="c"/></g>`; }).join("");
$("#bulbs").innerHTML = bulb(at);
const gs = [...$("#bulbs").children]; gsap.set(gs, { opacity: 0 });
tl.to(gs, { opacity: 1, duration: .12, stagger: { amount: B(16) - B(14) } }, B(14));
gs.forEach((g, i) => tl.to(g.querySelectorAll("circle"), { fill: MULTI[i % 4], duration: .12 }, B(18) + i * .006));
say("#h3", B(13), B(20));
// Quote with the same picture on top
$("#qhouse").innerHTML = KIT.scene("night", 1080, 960, { ground: 700, scale: .84, x: 120 }) + pts.map(([x, y], i) => `<circle cx="${120 + x * .84}" cy="${700 - 640 * .84 + y * .84 + 6}" r="15" fill="${MULTI[i % 4]}" opacity=".35"/><circle cx="${120 + x * .84}" cy="${700 - 640 * .84 + y * .84 + 6}" r="7" fill="${MULTI[i % 4]}"/>`).join("");
tl.to(["#dark", "#bulbs"], { opacity: .35, duration: .4 }, B(20));
say("#h4", B(20), B(26)); show("#quote", B(20.5), B(26), { y: 300 });
end(B(26) - .1);
