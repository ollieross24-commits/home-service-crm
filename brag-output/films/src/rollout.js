/*{"w":1920,"h":1080,"dur":45.8,"vol":1,"bpm":120.19,"off":0.025,"mv":0.55,"bg":"#0a0d10","img":["desk-light_dashboard.jpg","desk-light_leads.jpg","desk-light_calendar.jpg","desk-light_service-plans.jpg","desk-dark_dashboard.jpg","phone-light_calendar_weather.jpg","phone-light_calendar_route.jpg","profit.jpg"],"fx":[["impactSoft_medium_004","b10",0.6],["impactSoft_medium_001","b13",0.45],["card-slide-1","b16",0.3],["card-slide-2","b23",0.3],["card-slide-1","b30",0.3],["card-slide-3","b37",0.3],["card-place-1","b44",0.4],["card-slide-2","b50",0.3],["switch_002","b57",0.5],["impactSoft_medium_001","b63",0.4],["impactWood_medium_000","b69",0.45],["impactWood_medium_000","b72",0.5],["switch_004","b79",0.55],["impactSoft_medium_004","b87",0.6]]}*/
const EASE = "expo.out";
// Opening: one word a beat and a half, then the name
const ws = [...document.querySelectorAll(".word")]; const wt = [0, 2, 4, 6, 8, 10].map((n) => n ? B(n) : .02);
ws.forEach((w, i) => { gsap.set(w, { autoAlpha: 0 }); tl.set(w, { autoAlpha: 1 }, wt[i]); tl.fromTo(w.firstChild, { scale: .96, opacity: i ? 0 : 1 }, { scale: 1, opacity: 1, duration: .4, ease: EASE }, wt[i]); if (i < 5) tl.set(w, { autoAlpha: 0 }, wt[i + 1]); });
cut("#brand", B(13), 0); tl.fromTo("#brand img", { scale: .94 }, { scale: 1, duration: 1.4, ease: EASE }, B(13));
gsap.set("#stage", { autoAlpha: 0 }); tl.to("#stage", { autoAlpha: 1, duration: .3, ease: "none" }, B(16) - .15);
tl.set("#open", { autoAlpha: 0 }, B(16) + .2); tl.set("#brand", { autoAlpha: 0 }, B(16) + .2);
// A screen: the headline settles, the product rises under it and keeps moving a little closer
const scr = (id, a, b, from = { y: 420 }, zoom = 1.05) => { gsap.set(id, { autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, a); tl.fromTo(`${id} > h1`, { opacity: 0, y: 44 }, { opacity: 1, y: 0, duration: .6, ease: EASE, stagger: .15 }, a);
  const el = [...document.querySelectorAll(id + " .win, " + id + " .phone, " + id + " .card")]; tl.fromTo(el, { ...from, opacity: 0 }, { x: 0, y: 0, opacity: 1, duration: .9, ease: EASE, stagger: .15 }, a + .1); if (zoom) tl.fromTo(el, { scale: 1 }, { scale: zoom, duration: b - a, ease: "none" }, a); if (b) tl.to(id, { autoAlpha: 0, duration: .22, ease: "none" }, b - .22); };
gsap.set(".side .win", { transformOrigin: "0% 40%" }); gsap.set("#s1 .win, #s2 .win, #s7 .win", { transformOrigin: "50% 0%" });
scr("#s1", B(16), B(23)); scr("#s2", B(23), B(30)); scr("#s3", B(30), B(37), { x: 500 }, 1.04); scr("#s4", B(37), B(44), { y: 700 }, 1.02); scr("#s5", B(44), B(50), { y: 300 }, 1.04); scr("#s6", B(50), B(57), { x: 500 }, 1.04);
// Night: the lights go on along the roof
const S1 = 1.16, HX = 760, GY = 930, m = ([x, y]) => [HX + x * S1, GY - 640 * S1 + y * S1];
$("#night").innerHTML = KIT.scene("night", W, H, { ground: GY, scale: S1, x: HX });
const pts = [...KIT.along([[92, 376], [370, 158], [648, 376]], 25), ...KIT.along([[672, 404], [764, 330], [936, 462]], 25)].map(m); const C = ["#ff5a4d", "#4ec46a", "#4f8dff", "#ffd65c"];
$("#nb").innerHTML = pts.map(([x, y]) => `<g><circle cx="${x}" cy="${y + 8}" r="30" fill="#ffd27a" opacity=".16"/><circle cx="${x}" cy="${y + 8}" r="16" fill="#ffd27a" opacity=".3"/><circle cx="${x}" cy="${y + 8}" r="8" fill="#fff0c9"/></g>`).join("");
cut("#night", B(57) - .1, B(69)); gsap.set("#nb", { autoAlpha: 0 }); tl.set("#nb", { autoAlpha: 1 }, B(57)); tl.set("#nb", { autoAlpha: 0 }, B(63) + .15);
const gs = [...$("#nb").children]; gsap.set(gs, { opacity: 0 }); tl.to(gs, { opacity: 1, duration: .1, stagger: { amount: 1.2 } }, B(58)); gs.forEach((g, i) => tl.to(g.children, { fill: C[i % 4], duration: .12 }, B(61) + i * .005));
const over = (id, a, b) => { gsap.set(id, { autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, a); tl.fromTo(id + " i", { opacity: 0, y: 50 }, { opacity: 1, y: 0, duration: .6, ease: EASE, stagger: .1 }, a); tl.to(id, { autoAlpha: 0, duration: .15 }, b - .15); };
over("#o1", B(57), B(63)); over("#o2", B(63), B(69));
$("#snow").innerHTML = KIT.scene("snow", W, H, { ground: GY, scale: S1, x: HX }); KIT.fall($("#flakes"), 90, W, H, "snow", tl, 45.8);
cut("#snow", B(63) - .1, B(69)); cut("#flakes", B(63) - .1, B(69) - .2);
// The goal
gsap.set("#goal", { autoAlpha: 0 }); tl.to("#goal", { autoAlpha: 1, duration: .2, ease: "none" }, B(69) - .1); gsap.set(".g2", { autoAlpha: 0 }); tl.fromTo(".g1", { scale: .96 }, { scale: 1, duration: .8, ease: EASE }, B(69)); tl.set(".g1", { autoAlpha: 0 }, B(72)); tl.set(".g2", { autoAlpha: 1 }, B(72)); tl.fromTo(".g2", { scale: .96 }, { scale: 1, duration: .8, ease: EASE }, B(72)); tl.to("#goal", { autoAlpha: 0, duration: .25 }, B(76) - .25);
// Day turns to night across the same screen
scr("#s7", B(76), B(82), { y: 420 }, 1.03); const w = { p: 0 }; const wipe = () => { $("#dk").style.clipPath = `inset(0 0 0 ${100 - w.p * 100}%)`; const edge = W * (1 - w.p), l = Math.max(0, Math.min(1, (edge - 250) / 1420)); $("#darkimg").style.clipPath = `inset(0 0 0 ${l * 100}%)`; }; wipe();
gsap.set("#s7 .b", { autoAlpha: 0 }); tl.to(w, { p: 1, duration: .9, ease: "power2.inOut", onUpdate: wipe }, B(79)); tl.set("#s7 .a", { autoAlpha: 0 }, B(79) + .45); tl.set("#s7 .b", { autoAlpha: 1 }, B(79) + .45);
// Everything else, by name
const F = ["Door-knocking map", "Online booking", "Missed-call text back", "Estimates", "E-signatures", "Service plans", "Day routes", "Weather warnings", "Job checklists", "Before and after photos", "Card payments", "Tips", "Gift certificates", "Referral cards", "Review requests", "Automations", "Team chat", "Commission pay", "Time tracking", "Leaderboard", "Staff agreements", "Lighting mockups", "Snow runs", "Customer portal"];
$("#cols").innerHTML = F.map((f) => `<span>${f}</span>`).join("");
cut("#list", B(82) - .1, 0); tl.fromTo("#cols span", { opacity: 0 }, { opacity: 1, duration: .2, ease: "none", stagger: .055 }, B(82));
end(B(87));
