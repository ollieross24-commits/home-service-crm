/**
 * One line on any website: <script src="https://APP/chat.js" data-chat="BUSINESS" async></script>
 *
 * Draws a chat button in a corner, inside a shadow root so the site's own styles can't break it. The window itself is
 * a frame on our address, loaded on the first tap, or straight away for somebody who already has a chat going.
 */
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const js = `(function(){
  var ORIGIN=${JSON.stringify(origin)};
  var me=document.currentScript||document.querySelector("script[data-chat]");
  var slug=me&&me.getAttribute("data-chat");
  if(!slug||window.__squallChat)return;window.__squallChat=true;
  var KEY="squall-chat-"+slug;
  function saved(){try{return localStorage.getItem(KEY)==="1"}catch(e){return false}}
  var OPEN='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-8 8H4l2-3.2A8 8 0 1 1 21 12z"/></svg>';
  var SHUT='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  function draw(d){
    var host=document.createElement("div");host.style.cssText="position:fixed;z-index:2147483000;bottom:0;"+d.side+":0;width:0;height:0";
    var root=host.attachShadow({mode:"open"});
    var css=document.createElement("style");
    css.textContent="button{all:unset;box-sizing:border-box;position:fixed;bottom:max(20px,env(safe-area-inset-bottom));"+d.side+":20px;width:56px;height:56px;border-radius:50%;display:grid;place-items:center;cursor:pointer;background:"+d.color+";color:"+d.ink+";box-shadow:0 2px 10px rgba(0,0,0,.22);transition:transform .12s ease}button:active{transform:scale(.96)}button:focus-visible{outline:3px solid "+d.color+";outline-offset:3px}svg{width:26px;height:26px}.n{position:absolute;top:-2px;right:-2px;min-width:20px;height:20px;box-sizing:border-box;padding:0 5px;border-radius:10px;background:#c0362c;color:#fff;font:600 12px/20px system-ui,sans-serif;text-align:center}.n[hidden]{display:none}iframe{position:fixed;bottom:88px;"+d.side+":20px;width:372px;height:min(580px,calc(100dvh - 112px));border:0;border-radius:14px;background:#fff;box-shadow:0 10px 40px rgba(0,0,0,.24)}iframe[hidden]{display:none}@media(max-width:480px){iframe{inset:0;width:100%;height:100dvh;border-radius:0}button.on{display:none}}@media(prefers-reduced-motion:reduce){button{transition:none}}";
    var btn=document.createElement("button");btn.type="button";
    var icon=document.createElement("span");icon.style.display="contents";var badge=document.createElement("span");badge.className="n";badge.hidden=true;
    btn.appendChild(icon);btn.appendChild(badge);root.appendChild(css);root.appendChild(btn);
    var frame=null,open=false;
    function tell(){if(frame&&frame.contentWindow)frame.contentWindow.postMessage({squallChat:open?"open":"closed"},ORIGIN);}
    function load(){
      if(frame)return;
      frame=document.createElement("iframe");frame.title=d.title;frame.hidden=true;
      frame.src=ORIGIN+"/chat/"+encodeURIComponent(slug)+"?page="+encodeURIComponent(location.origin+location.pathname);
      root.appendChild(frame);
    }
    function show(v){
      open=v;if(v)load();if(frame)frame.hidden=!v;
      icon.innerHTML=v?SHUT:OPEN;btn.className=v?"on":"";btn.setAttribute("aria-expanded",String(v));btn.setAttribute("aria-label",v?"Close chat":d.title);
      if(v)badge.hidden=true;tell();
      if(v)frame.focus();
    }
    btn.addEventListener("click",function(){show(!open)});
    window.addEventListener("message",function(e){
      if(e.origin!==ORIGIN||!frame||e.source!==frame.contentWindow||!e.data)return;
      var m=e.data.squallChat;
      if(m==="ready")tell();
      else if(m==="close"){show(false);btn.focus();}
      else if(m==="started"){try{localStorage.setItem(KEY,"1")}catch(x){}}
      else if(m==="ended"){try{localStorage.removeItem(KEY)}catch(x){}}
      else if(m==="new"&&!open){badge.textContent=String(Math.min(9,Number(e.data.count)||1));badge.hidden=false;btn.setAttribute("aria-label",d.title+", new message");}
    });
    show(false);document.body.appendChild(host);
    if(saved())load();
  }
  function run(){fetch(ORIGIN+"/api/chat/"+encodeURIComponent(slug)).then(function(r){return r.json()}).then(function(d){if(d&&d.ok&&/^#[0-9a-f]{6}$/i.test(d.color)&&/^#[0-9a-f]{6}$/i.test(d.ink)&&(d.side==="left"||d.side==="right"))draw(d)}).catch(function(){});}
  if(document.body)run();else document.addEventListener("DOMContentLoaded",run);
})();`;
  return new Response(js, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
