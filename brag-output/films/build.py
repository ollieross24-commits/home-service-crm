"""Puts each film together from src/<name>.html and src/<name>.js. Usage: python3 build.py [name ...]"""
import json, pathlib, re, shutil, subprocess, sys
here = pathlib.Path(__file__).parent; src = here / "src"; base = here.parent / "composition" / "assets"
brag = next(pathlib.Path("/root/.claude/plugins/synced").glob("*/brag/skills/brag/assets"))
def dur(p): return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)]))
for name in sys.argv[1:] or [p.stem for p in src.glob("*.js")]:
    js = (src / f"{name}.js").read_text(); meta = json.loads(re.match(r"/\*(.*?)\*/", js, re.S).group(1))
    out = here / name; a = out / "assets"; (a / "sfx").mkdir(parents=True, exist_ok=True); (a / "fonts").mkdir(exist_ok=True)
    for f in (base / "fonts").iterdir(): shutil.copy(f, a / "fonts")
    shutil.copy(base / "gsap.min.js", a); shutil.copy(base / "squall-logo-white.svg", a)
    for f in ("kit.js", "kit.css"): shutil.copy(here / "shared" / f, a)
    shutil.copy(here / "shared" / "music" / meta["music"] if "music" in meta else next((brag / "music").glob(f"*vol-{meta['vol']}-*.mp3")), a / "music.mp3")
    for f in meta.get("img", []): shutil.copy(here / "shared" / "img" / f, a)
    B = lambda n: meta["off"] + n * 60 / meta["bpm"]
    tags = [f'<audio id="music" src="assets/music.mp3" data-start="0" data-duration="{meta["dur"]}" data-track-index="10" data-volume="{meta.get("mv", .5)}" data-fade-out="1.6"></audio>']
    for i, (f, t, v) in enumerate(meta["fx"]):
        p = next(iter([*(here / "shared" / "sfx").glob(f"{f}.ogg"), *(brag / "sfx").glob(f"*/{f}.ogg")])); shutil.copy(p, a / "sfx"); at = B(float(t[1:])) if isinstance(t, str) else t
        tags.append(f'<audio id="fx{i}" src="assets/sfx/{f}.ogg" data-start="{at:.3f}" data-duration="{int(dur(p) * 100) / 100}" data-track-index="{11 + i % 6}" data-volume="{v}"></audio>')
    w, h = meta["w"], meta["h"]
    (out / "index.html").write_text(f'''<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width={w}, height={h}" /><title>Squall: {name}</title>
<script src="assets/gsap.min.js"></script><script src="assets/kit.js"></script><link rel="stylesheet" href="assets/kit.css" />
<style>html, body, #root {{ width: {w}px; height: {h}px; background: {meta["bg"]}; }}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="{meta["dur"]}" data-width="{w}" data-height="{h}" data-fps="30">
{(src / f"{name}.html").read_text()}
{chr(10).join(tags)}
</div>
<script>
(() => {{
const W = {w}, H = {h}, DUR = {meta["dur"]}, B = (n) => {meta["off"]} + n * 60 / {meta["bpm"]};
const tl = gsap.timeline({{ paused: true }}); const $ = (s) => document.querySelector(s);
const {{ say, show, cut, tap, steps, end }} = KIT.helpers(tl);
{js}
window.__timelines = window.__timelines || {{}}; window.__timelines["main"] = tl;
}})();
</script></body></html>''')
    (out / "hyperframes.json").write_text((here.parent / "composition" / "hyperframes.json").read_text())
    print("built", name)
