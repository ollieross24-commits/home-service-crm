/*{"w": 1920, "h": 1080, "dur": 50.9, "bpm": 127, "off": 0, "mv": 0.9, "bg": "#0a0d10", "img": ["desk-light_dashboard.jpg", "desk-light_leads.jpg", "desk-light_calendar.jpg", "desk-light_service-plans.jpg", "desk-dark_dashboard.jpg", "phone-light_calendar_weather.jpg", "phone-light_calendar_route.jpg", "profit.jpg"], "fx": [["buzz", 0.0, 1], ["click2", "b1.5", 0.6], ["click2", "b2.5", 0.6], ["click2", "b3.5", 0.6], ["click2", "b4.50", 0.35], ["click2", "b5.16", 0.35], ["click2", "b5.82", 0.35], ["click2", "b6.48", 0.35], ["click2", "b7.14", 0.35], ["click2", "b7.80", 0.35], ["buzz", "b4.5", 0.8], ["buzz", "b6.5", 0.9], ["impactSoft_medium_001", "b8.5", 0.7], ["impactSoft_medium_004", "b13", 0.9], ["card-slide-1", "b17", 0.3], ["card-slide-2", "b25", 0.3], ["card-slide-1", "b33", 0.3], ["card-slide-3", "b41", 0.3], ["card-place-1", "b49", 0.4], ["card-slide-2", "b57", 0.3], ["switch_002", "b65", 0.5], ["impactSoft_medium_001", "b73", 0.4], ["impactWood_medium_000", "b77", 0.45], ["impactWood_medium_000", "b81", 0.5], ["switch_004", "b89", 0.55], ["impactSoft_medium_004", "b101", 0.6]], "music": "electric-dream-cut.mp3"}*/
const EASE = "expo.out";
// Opening: one missed call fills the frame, then the camera pulls back to everything else that is waiting
const ICON = { call: "M6 3h4l2 5-2.6 1.6a12 12 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2.2 2A17 17 0 0 1 4 5.200A2 2 0 0 1 6 3Z", text: "M4 5h16v11H10l-5 4v-4H4Z", due: "M6 3h12v18l-3-2-3 2-3-2-3 2ZM9 8h6M9 12h6", cal: "M4 6h16v14H4ZM4 10h16M8 3v4M16 3v4" };
const N = [["text", "New lead", "Need a quote for Saturday"], ["due", "Invoice overdue", "21 days, $286.35"], ["text", "Text message", "Are you still coming today?"], ["cal", "Reschedule", "Can we do Thursday?"], ["call", "Missed call", "3 minutes ago"],
  ["text", "Website form", "House wash, 2 storeys"], ["call", "Missed call (2)", "11 minutes ago"], ["text", "Text message", "Did you get my last text?"], ["due", "Payment failed", "Card declined, $401.35"], ["text", "Text message", "How much for gutters?"],
  ["cal", "Rain tomorrow", "4 jobs booked"], ["text", "Alex, crew", "Which house is next?"], ["call", "Missed call (3)", "Just now"], ["due", "Estimate expiring", "Sent 13 days ago"], ["call", "Voicemail", "0:42, new customer"],
  ["due", "Invoice overdue", "34 days, $217.00"], ["text", "Text message", "Can I pay by card?"], ["text", "Mia, crew", "Gate code isn't working"], ["call", "Missed call", "26 minutes ago"], ["cal", "Double booked", "Friday, 10:00 AM"],
  ["text", "New lead", "How soon can you come?"], ["cal", "Payday tomorrow", "Hours not added up"], ["text", "Text message", "You missed a window"], ["call", "Missed call (4)", "1 hour ago"], ["text", "Dylan, crew", "Running 40 minutes late"]];
$("#wall").innerHTML = N.map(([k, a, b], i) => `<div class="nt ${k}" style="left:${(i % 5) * 465}px;top:${Math.floor(i / 5) * 189 + 200}px"><u><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="${ICON[k]}"/></svg></u><div><b>${a}</b><span>${b}</span></div></div>`).join("");
const nts = [...document.querySelectorAll(".nt")]; const away = (i) => Math.hypot((i % 5) - 2, (Math.floor(i / 5) - 2) * .8) + (i * 7 % 5) * .06; const order = nts.map((_, i) => i).sort((x, y) => away(x) - away(y));
// Slow at first, then all at once
order.forEach((i, k) => { if (!k) return; gsap.set(nts[i], { autoAlpha: 0 }); const t = k < 4 ? B(k * 1.0 + .5) : B(4 + (k - 4) * .165 + .5); tl.fromTo(nts[i], { autoAlpha: 0, scale: 1.18 }, { autoAlpha: 1, scale: 1, duration: .16, ease: "power3.out" }, t); });
gsap.set("#wall", { scale: 3.7 }); tl.fromTo(nts[12], { rotation: -1.4 }, { rotation: 1.4, duration: .05, repeat: 11, yoyo: true, ease: "none" }, 0); tl.set(nts[12], { rotation: 0 }, .62);
tl.to("#wall", { scale: 1.9, duration: B(4) - B(1), ease: "power2.inOut" }, B(1)); tl.to("#wall", { scale: 1.06, duration: B(8) - B(4), ease: "power2.inOut" }, B(4));
tl.to("#wall", { opacity: .13, duration: .12, ease: "none" }, B(8.5)); gsap.set("#still", { autoAlpha: 0 }); tl.set("#still", { autoAlpha: 1 }, B(8.5)); tl.fromTo("#still i", { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: .35, ease: EASE, stagger: .12 }, B(8.5));
tl.set("#still", { autoAlpha: 0 }, B(13)); tl.set("#wall", { autoAlpha: 0 }, B(13));
gsap.set("#brand", { autoAlpha: 0 }); tl.set("#brand", { autoAlpha: 1 }, B(13)); tl.fromTo("#brand img", { scale: 1.35 }, { scale: 1, duration: .9, ease: EASE }, B(13));
gsap.set("#stage", { autoAlpha: 0 }); tl.to("#stage", { autoAlpha: 1, duration: .3, ease: "none" }, B(17) - .15);
tl.set("#open", { autoAlpha: 0 }, B(17) + .2); tl.set("#brand", { autoAlpha: 0 }, B(17) + .2);
// A screen: the headline settles, the product rises under it and keeps moving a little closer
const scr = (id, a, b, from = { y: 420 }, zoom = 1.05) => { gsap.set(id, { autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, a); tl.fromTo(`${id} > h1`, { opacity: 0, y: 44 }, { opacity: 1, y: 0, duration: .6, ease: EASE, stagger: .15 }, a);
  const el = [...document.querySelectorAll(id + " .win, " + id + " .phone, " + id + " .card")]; tl.fromTo(el, { ...from, opacity: 0 }, { x: 0, y: 0, opacity: 1, duration: .9, ease: EASE, stagger: .15 }, a + .1); if (zoom) tl.fromTo(el, { scale: 1 }, { scale: zoom, duration: b - a, ease: "none" }, a); if (b) tl.to(id, { autoAlpha: 0, duration: .22, ease: "none" }, b - .22); };
gsap.set(".side .win", { transformOrigin: "0% 40%" }); gsap.set("#s1 .win, #s2 .win, #s7 .win", { transformOrigin: "50% 0%" });
scr("#s1", B(17), B(25)); scr("#s2", B(25), B(33)); scr("#s3", B(33), B(41), { x: 500 }, 1.04); scr("#s4", B(41), B(49), { y: 700 }, 1.02); scr("#s5", B(49), B(57), { y: 300 }, 1.04); scr("#s6", B(57), B(65), { x: 500 }, 1.04);
// Night: the lights go on along the roof
const S1 = 1.16, HX = 760, GY = 930, m = ([x, y]) => [HX + x * S1, GY - 640 * S1 + y * S1];
$("#night").innerHTML = KIT.scene("night", W, H, { ground: GY, scale: S1, x: HX });
const pts = [...KIT.along([[92, 376], [370, 158], [648, 376]], 25), ...KIT.along([[672, 404], [764, 330], [936, 462]], 25)].map(m); const C = ["#ff5a4d", "#4ec46a", "#4f8dff", "#ffd65c"];
$("#nb").innerHTML = pts.map(([x, y]) => `<g><circle cx="${x}" cy="${y + 8}" r="30" fill="#ffd27a" opacity=".16"/><circle cx="${x}" cy="${y + 8}" r="16" fill="#ffd27a" opacity=".3"/><circle cx="${x}" cy="${y + 8}" r="8" fill="#fff0c9"/></g>`).join("");
cut("#night", B(65) - .1, B(77)); gsap.set("#nb", { autoAlpha: 0 }); tl.set("#nb", { autoAlpha: 1 }, B(65)); tl.set("#nb", { autoAlpha: 0 }, B(73) + .15);
const gs = [...$("#nb").children]; gsap.set(gs, { opacity: 0 }); tl.to(gs, { opacity: 1, duration: .1, stagger: { amount: 1.2 } }, B(66)); gs.forEach((g, i) => tl.to(g.children, { fill: C[i % 4], duration: .12 }, B(69) + i * .005));
const over = (id, a, b) => { gsap.set(id, { autoAlpha: 0 }); tl.set(id, { autoAlpha: 1 }, a); tl.fromTo(id + " i", { opacity: 0, y: 50 }, { opacity: 1, y: 0, duration: .6, ease: EASE, stagger: .1 }, a); tl.to(id, { autoAlpha: 0, duration: .15 }, b - .15); };
over("#o1", B(65), B(73)); over("#o2", B(73), B(77));
$("#snow").innerHTML = KIT.scene("snow", W, H, { ground: GY, scale: S1, x: HX }); KIT.fall($("#flakes"), 90, W, H, "snow", tl, 45.8);
cut("#snow", B(73) - .1, B(77)); cut("#flakes", B(73) - .1, B(77) - .2);
// The goal
gsap.set("#goal", { autoAlpha: 0 }); tl.to("#goal", { autoAlpha: 1, duration: .2, ease: "none" }, B(77) - .1); gsap.set(".g2", { autoAlpha: 0 }); tl.fromTo(".g1", { scale: .96 }, { scale: 1, duration: .8, ease: EASE }, B(77)); tl.set(".g1", { autoAlpha: 0 }, B(81)); tl.set(".g2", { autoAlpha: 1 }, B(81)); tl.fromTo(".g2", { scale: .96 }, { scale: 1, duration: .8, ease: EASE }, B(81)); tl.to("#goal", { autoAlpha: 0, duration: .25 }, B(85) - .25);
// Day turns to night across the same screen
scr("#s7", B(85), B(93), { y: 420 }, 1.03); const w = { p: 0 }; const wipe = () => { $("#dk").style.clipPath = `inset(0 0 0 ${100 - w.p * 100}%)`; const edge = W * (1 - w.p), l = Math.max(0, Math.min(1, (edge - 250) / 1420)); $("#darkimg").style.clipPath = `inset(0 0 0 ${l * 100}%)`; }; wipe();
gsap.set("#s7 .b", { autoAlpha: 0 }); tl.to(w, { p: 1, duration: .9, ease: "power2.inOut", onUpdate: wipe }, B(89)); tl.set("#s7 .a", { autoAlpha: 0 }, B(89) + .45); tl.set("#s7 .b", { autoAlpha: 1 }, B(89) + .45);
// Everything else, by name
const F = ["Door-knocking map", "Online booking", "Missed-call text back", "Estimates", "E-signatures", "Service plans", "Day routes", "Weather warnings", "Job checklists", "Before and after photos", "Card payments", "Tips", "Gift certificates", "Referral cards", "Review requests", "Automations", "Team chat", "Commission pay", "Time tracking", "Leaderboard", "Staff agreements", "Lighting mockups", "Snow runs", "Customer portal"];
$("#cols").innerHTML = F.map((f) => `<span>${f}</span>`).join("");
cut("#list", B(93) - .1, 0); tl.fromTo("#cols span", { opacity: 0 }, { opacity: 1, duration: .2, ease: "none", stagger: .055 }, B(93));
end(B(101));
