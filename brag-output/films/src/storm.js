/*{"w":1080,"h":1920,"dur":17.3,"vol":9,"bpm":114.84,"off":0.025,"bg":"#5f7488","fx":[["impactSoft_medium_001",0.1,0.55],["card-slide-1","b5",0.45],["click2","b7",0.5],["click2","b8",0.5],["click2","b9",0.5],["click2","b10",0.5],["click2","b11",0.5],["click2","b12",0.5],["click2","b13",0.5],["card-slide-3","b17",0.45],["click2","b25",0.7],["impactSoft_medium_004","b28",0.6]]}*/
const GY = 1480;
$("#scene").innerHTML = KIT.scene("snow", W, H, { ground: GY, x: 10 });
KIT.fall($("#flakes"), 80, W, H, "snow", tl, 17.3);
// The walk under the snow, uncovered from the street to the door. Shovelled snow lies along both sides.
const px = 10 + 378 * 1.06; const NS = "http://www.w3.org/2000/svg"; const g = document.createElementNS(NS, "g");
g.innerHTML = `<clipPath id="wipe"><rect id="wr" x="0" y="${H}" width="1080" height="${H - GY + 10}"/></clipPath><g clip-path="url(#wipe)"><path d="M${px - 66} ${GY + 4}L${px - 232} 1920h70L${px - 40} ${GY + 4}Z" fill="#cbd7e0"/><path d="M${px + 66} ${GY + 4}L${px + 212} 1920h-70L${px + 40} ${GY + 4}Z" fill="#cbd7e0"/><path d="M${px - 48} ${GY + 4}h96L${px + 170} 1920H${px - 190}Z" fill="#66717a"/>${[1580, 1690, 1810].map((y) => `<path d="M${px - 48 - (y - GY) * .32} ${y}h${96 + (y - GY) * .6}" stroke="#59646c" stroke-width="6"/>`).join("")}</g>`;
$("#scene").appendChild(g);
say("#h1", .1, B(5));
gsap.set("#dim", { autoAlpha: 0 }); tl.to("#dim", { autoAlpha: .5, duration: .3 }, B(5)); tl.to("#dim", { autoAlpha: 0, duration: .3 }, B(16)); tl.to("#dim", { autoAlpha: .5, duration: .3 }, B(22) - .1);
$("#rows").innerHTML = [["7:00", "227 Belvedere Ave"], ["7:25", "270 Kent St"], ["7:56", "409 Maypoint Rd"], ["8:23", "195 Grafton St"], ["8:57", "392 Belvedere Ave"], ["9:24", "150 Grafton St"], ["9:49", "405 Belvedere Ave"]].map(([t, n]) => `<div class="stop tab"><span class="t">${t}</span><span class="n">${n}</span><span class="check"><i>${KIT.TICK}</i></span></div>`).join("");
say("#h2", B(5), B(16)); show("#run", B(5) + .15, B(16), { y: 300 });
[...document.querySelectorAll(".check i")].forEach((e, i) => { gsap.set(e, { autoAlpha: 0 }); tl.fromTo(e, { autoAlpha: 0, scale: .6 }, { autoAlpha: 1, scale: 1, duration: .18, ease: "power2.out" }, B(7 + i)); });
steps(".cl", [7, 8, 9, 10, 11, 12, 13].map(B));
say("#h3", B(16), B(18)); tl.to("#wr", { attr: { y: GY - 6 }, duration: .9, ease: "power2.inOut" }, B(17)); say("#h3b", B(18), B(22));
say("#h4", B(22), B(28)); show("#bill", B(22) + .1, B(28), { y: 300 }); tap("#t2", B(25)); tl.to("#btn", { scale: .97, duration: .08 }, B(25)); tl.to("#btn", { scale: 1, duration: .2 }, B(25) + .1);
end(B(28) - .1);
