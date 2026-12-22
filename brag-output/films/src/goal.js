/*{"w":1080,"h":1920,"dur":16.4,"vol":1,"bpm":120.19,"off":0.025,"mv":0.42,"bg":"#f4f5f7","fx":[["impactSoft_medium_001",0.1,0.6],["card-slide-1","b5",0.4],["card-place-1","b10",0.5],["card-place-2","b15",0.5],["impactWood_medium_000","b20",0.6],["impactSoft_medium_004","b27",0.6]]}*/
say("#h1", .1, B(5)); say("#h2", B(5), B(10)); show("#know", B(6), B(10), { y: 200 });
// Every figure is drawn as exactly that many things
const home = (x, y, s, c) => `<path d="M${x} ${y + s * .46}L${x + s / 2} ${y}L${x + s} ${y + s * .46}V${y + s}H${x}Z" fill="${c}"/>`;
let a = ""; for (let i = 0; i < 55; i++) a += `<g class="c1">${home(76 + (i % 8) * 118, 830 + Math.floor(i / 8) * 128, 84, "#0e7490")}</g>`;
let b = ""; for (let i = 0; i < 42; i++) { const x = 76 + (i % 7) * 134, y = 830 + Math.floor(i / 7) * 146; b += `<g class="c2"><rect x="${x}" y="${y}" width="96" height="118" rx="10" fill="#0e7490"/><path d="M${x + 20} ${y + 34}h56M${x + 20} ${y + 58}h56M${x + 20} ${y + 82}h30" stroke="#fff" stroke-width="8" stroke-linecap="round"/></g>`; }
const day = [0, 1, 2, 3].map((i) => { const x = i % 2 ? 562 : 72, y = i > 1 ? 1290 : 850, s = .46; const g = (k) => `<g transform="translate(${x} ${y}) scale(${s})">${KIT.house(k)}</g>`; return i < 3 ? `<g class="c3">${g("sun")}</g>` : `<g class="c3"><g opacity=".16">${g("sun")}</g><clipPath id="third"><rect x="${x + 34}" y="${y}" width="${394 * .3}" height="360"/></clipPath><g clip-path="url(#third)">${g("sun")}</g></g>`; }).join("");
$("#art").innerHTML = `<g id="a1">${a}</g><g id="a2">${b}</g><g id="a3">${day}</g>`;
const part = (n, t, out, total) => { gsap.set([`#a${n}`, `#n${n}`], { autoAlpha: 0 }); tl.set([`#a${n}`, `#n${n}`], { autoAlpha: 1 }, t); tl.fromTo(`#n${n} > *`, { opacity: 0, y: 60 }, { opacity: 1, y: 0, duration: .5, ease: "expo.out", stagger: .08 }, t); tl.fromTo(`.c${n}`, { opacity: 0, y: 36 }, { opacity: 1, y: 0, duration: .35, ease: "power3.out", stagger: { amount: total } }, t + .1); if (out) tl.to([`#a${n}`, `#n${n}`], { autoAlpha: 0, duration: .2 }, out - .2); };
part(1, B(10), B(15), 1.2); part(2, B(15), B(20), 1); part(3, B(20), 0, .75);
end(B(27) - .1);
