import { FORM_CSS, POPUP_CSS } from "@/lib/form-embed";

/**
 * One-line embed: <div data-crm-form="FORM_ID"></div><script src="https://APP/embed.js" async></script>
 *
 * The form is drawn right on the customer's page, inside a shadow root so the site's CSS can't break it, and is sent
 * with fetch: visitors never leave the site. Add data-mode="iframe" to the div to get the older iframe version.
 *
 * With data-popup the form opens over the page instead: "after:8" (seconds), "scroll:50" (percent), "leave" or "button".
 * data-crm-page="ADDRESS" does the same for a form or landing page made under Outbound, in a frame. Whoever closed one
 * doesn't get it by itself again for data-again days, and whoever sent it in never does. That's kept in the visitor's
 * own browser. Any element with data-open-form="FORM_ID" opens it too.
 */
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const js = `(function(){
  var ORIGIN=${JSON.stringify(origin)};
  var CSS=${JSON.stringify(FORM_CSS)};
  var POPCSS=${JSON.stringify(POPUP_CSS)};
  var MAXP=6;
  var CAM='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>';
  // Phone photos are several MB; redraw each at 1600px max as JPEG so a set fits in one request.
  function shrink(file){
    return new Promise(function(res){
      function fail(){res(file.size<=2621440?file:null)}
      if(!window.createImageBitmap){fail();return;}
      createImageBitmap(file,{imageOrientation:"from-image"}).then(function(b){
        var s=Math.min(1,1600/Math.max(b.width,b.height));var c=document.createElement("canvas");c.width=Math.round(b.width*s);c.height=Math.round(b.height*s);
        c.getContext("2d").drawImage(b,0,0,c.width,c.height);
        c.toBlob(function(bl){if(!bl){fail();return;}try{res(new File([bl],(file.name||"photo").replace(/\.[^.]+$/,"")+".jpg",{type:"image/jpeg"}))}catch(e){res(bl)}},"image/jpeg",0.82);
      }).catch(fail);
    });
  }
  function photoField(f,id,st){
    var list=st.photos[f.id]=[];
    var grid=h("div",{"class":"sqf-photos"});
    var inp=h("input",{type:"file",accept:"image/*,.heic,.heif",multiple:true,id:id,"aria-label":f.label});
    var add=h("label",{"class":"sqf-add"});add.innerHTML=CAM;var addText=h("span",{text:"Add photos"});add.appendChild(addText);add.appendChild(inp);
    var note=h("p",{"class":"sqf-note"});
    var err=h("div",{"class":"sqf-err",role:"alert"});
    function draw(){
      grid.innerHTML="";
      list.forEach(function(p,i){
        var x=h("button",{type:"button","class":"sqf-x","aria-label":"Remove photo "+(i+1),text:"\u00d7"});
        x.addEventListener("click",function(){URL.revokeObjectURL(p.url);list.splice(list.indexOf(p),1);draw();});
        grid.appendChild(h("div",{"class":"sqf-ph"},[h("img",{src:p.url,alt:"Photo "+(i+1)}),x]));
      });
      if(list.length<MAXP){addText.textContent=list.length?"Add more":"Add photos";grid.appendChild(add);}
      note.textContent=list.length?list.length+" of "+MAXP:"Up to "+MAXP+". Take them now or pick from your phone.";
    }
    inp.addEventListener("change",function(){
      var files=[].slice.call(inp.files||[]);var room=MAXP-list.length;var picked=files.slice(0,room);inp.value="";err.textContent="";
      addText.textContent="Adding…";
      Promise.all(picked.map(shrink)).then(function(out){
        var skipped=files.length-picked.length;
        out.forEach(function(file){if(file)list.push({file:file,url:URL.createObjectURL(file)});else skipped++;});
        if(skipped)err.textContent=files.length>room?"Up to "+MAXP+" photos. The rest weren't added.":"Some of those couldn't be added. Try a JPG or PNG.";
        draw();
      });
    });
    draw();
    return h("div",{"class":"sqf-wide","data-q":f.id},[h("p",{"class":"sqf-q",text:f.label+(f.required?" *":"")}),grid,note,err]);
  }
  var TICK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg>';
  function h(tag,attrs,kids){var e=document.createElement(tag);for(var k in attrs){if(attrs[k]==null||attrs[k]===false)continue;if(k==="text")e.textContent=attrs[k];else e.setAttribute(k,attrs[k]===true?"":attrs[k]);}(kids||[]).forEach(function(c){if(c)e.appendChild(c)});return e;}
  function vars(d){
    d=d||{};var dark=d.theme==="dark";var HEX=/^#[0-9a-f]{6}$/i;
    var r=d.corners==="square"?"2px":d.corners==="round"?"14px":"8px";
    var font=d.font==="serif"?"Georgia,'Times New Roman',serif":d.font==="system"?"system-ui,-apple-system,'Segoe UI',Roboto,sans-serif":"inherit";
    var a=HEX.test(d.accentColor||"")?d.accentColor:"#0f766e";
    var bg=d.background==="transparent"?"transparent":HEX.test(d.background||"")?d.background:(dark?"#151a23":"#ffffff");
    var ink=HEX.test(d.textColor||"")?d.textColor:null;
    var gap=d.density==="compact"?"9px":d.density==="roomy"?"20px":"14px";
    var pad=d.density==="compact"?"16px":d.density==="roomy"?"32px":"24px";
    var fs=d.textSize==="small"?"14px":d.textSize==="large"?"17px":"15px";
    var muted=ink?"color-mix(in srgb,var(--sqf-ink) 62%,transparent)":(dark?"#a1a9b8":"#5b6270");
    var line=ink?"color-mix(in srgb,var(--sqf-ink) 24%,transparent)":(dark?"#2e3646":"#d5d9e0");
    var field=d.fieldStyle==="filled"?(ink?"color-mix(in srgb,var(--sqf-ink) 7%,transparent)":(dark?"#1f2633":"#f3f5f8")):"transparent";
    return "--sqf-accent:"+a+";--sqf-radius:"+r+";--sqf-font:"+font+";--sqf-bg:"+bg+";--sqf-ink:"+(ink||(dark?"#eef1f6":"#1a1d24"))+";--sqf-muted:"+muted+";--sqf-line:"+line+";--sqf-field:"+field+";--sqf-danger:"+(dark?"#ff8a80":"#c0362c")+";--sqf-gap:"+gap+";--sqf-pad:"+pad+";--sqf-fs:"+fs;
  }
  function iframe(el,id){
    var f=document.createElement("iframe");
    f.src=ORIGIN+"/f/"+encodeURIComponent(id)+"?embed=1&page="+encodeURIComponent(location.href);
    f.title=el.getAttribute("data-title")||"Request a quote";
    f.style.cssText="width:100%;border:0;min-height:480px;display:block;background:transparent";
    f.setAttribute("loading","lazy");el.appendChild(f);
    window.addEventListener("message",function(e){
      if(e.origin!==ORIGIN||!e.data||e.data.form!==id)return;
      if(e.data.type==="crm-form-height")f.style.height=(e.data.height+8)+"px";
      if(e.data.type==="crm-form-redirect"&&/^https?:\\/\\//.test(e.data.url))window.location.href=e.data.url;
    });
  }
  function field(f,n,st){
    var id="sqf-"+n+"-"+f.id;var input;var wide=f.type==="textarea"||f.type==="checkboxes"||f.type==="address";
    if(f.type==="photos")return photoField(f,id,st);
    var label=h("label",{"class":"sqf-q","for":id},[document.createTextNode(f.label),f.required?h("span",{"class":"sqf-req","aria-hidden":"true",text:"*"}):null]);
    if(f.type==="textarea")input=h("textarea",{id:id,name:f.id,required:f.required,placeholder:f.placeholder||null});
    else if(f.type==="select"){input=h("select",{id:id,name:f.id,required:f.required},[h("option",{value:"",text:"Choose…"})].concat(f.options.map(function(o){return h("option",{value:o,text:o})})));}
    else if(f.type==="checkboxes"){
      var box=h("div",{"class":"sqf-checks",role:"group","aria-label":f.label});
      f.options.forEach(function(o,i){box.appendChild(h("label",{"class":"sqf-check"},[h("input",{type:"checkbox",name:f.id,value:o,id:id+"-"+i}),document.createTextNode(o)]))});
      return h("div",{"class":"sqf-wide","data-q":f.id},[h("p",{"class":"sqf-q",text:f.label+(f.required?" *":"")}),box,h("div",{"class":"sqf-err",role:"alert"})]);
    }
    else{var t={email:"email",phone:"tel",number:"number",date:"date"}[f.type]||"text";input=h("input",{id:id,name:f.id,type:t,required:f.required,placeholder:f.placeholder||null,autocomplete:{email:"email",phone:"tel",address:"street-address"}[f.type]||(/name/i.test(f.label)?"name":null)});}
    return h("div",{"class":wide?"sqf-wide":null,"data-q":f.id},[label,input,h("div",{"class":"sqf-err",role:"alert"})]);
  }
  var CHECK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  // The offer of a landing page. It takes its colour from the page it stands on; only the form has a card of its own.
  function offerBox(o,d,wrap){
    var head=h("div",{"class":"sqo-head"},[o.headline?h("h2",{text:o.headline}):null,o.detail?h("p",{"class":"sqo-detail",text:o.detail}):null]);
    var rest=h("div",{"class":"sqo-rest"});
    if(o.points&&o.points.length)rest.appendChild(h("ul",{role:"list"},o.points.map(function(p){var li=h("li",{});li.innerHTML=CHECK;li.appendChild(h("span",{text:p}));return li;})));
    if(/^https:\\/\\//i.test(o.image||""))rest.appendChild(h("img",{src:o.image,alt:o.imageAlt||""}));
    if(o.phone)rest.appendChild(h("p",{"class":"sqo-call"},[document.createTextNode("Rather talk? Call "),h("a",{href:"tel:"+o.phone.replace(/[^+0-9]/g,""),text:o.phone})]));
    if(o.terms)rest.appendChild(h("p",{"class":"sqo-terms",text:o.terms}));
    return h("div",{"class":"sqo",style:vars(d)},[h("div",{"class":"sqo-in"},[head,h("div",{"class":"sqo-form"},[wrap]),rest])]);
  }
  // A landing page is there for its ad, so the ad's own pixel or tag on this website hears about the lead.
  function tellAds(){
    try{if(window.fbq)window.fbq("track","Lead")}catch(e){}
    try{if(window.gtag)window.gtag("event","generate_lead")}catch(e){}
  }
  function render(el,id,data,n){
    var root=el.attachShadow?el.attachShadow({mode:"open"}):el;
    var style=h("style",{});style.textContent=CSS;root.appendChild(style);
    var d=data.design||{};
    var wrap=h("div",{"class":"sqf","data-field":d.fieldStyle||"outline","data-card":d.card||"plain","data-btn":d.button||"solid","data-bg":d.background==="transparent"?"clear":"fill",style:vars(d)});
    var form=h("form",{novalidate:true});
    if(data.title)form.appendChild(h("h3",{text:data.title}));
    if(data.intro)form.appendChild(h("p",{"class":"sqf-intro",text:data.intro}));
    var grid=h("div",{"class":"sqf-grid"});var st={photos:{}};
    data.fields.forEach(function(f){grid.appendChild(field(f,n,st))});
    if(data.askConsent)grid.appendChild(h("label",{"class":"sqf-check sqf-wide"},[h("input",{type:"checkbox",name:"marketingConsent",value:"on"}),document.createTextNode("Send me offers and seasonal reminders from "+data.orgName+". You can unsubscribe any time.")]));
    form.appendChild(grid);
    form.appendChild(h("div",{"class":"sqf-hp","aria-hidden":"true"},[h("input",{name:"_gotcha",tabindex:"-1",autocomplete:"off"})]));
    var btn=h("button",{type:"submit",text:data.submitLabel||"Send"});form.appendChild(btn);
    var msg=h("div",{"class":"sqf-err",role:"alert"});form.appendChild(msg);
    if(data.popup)wrap.setAttribute("data-popup",data.title?"titled":"plain");
    wrap.appendChild(form);root.appendChild(data.offer&&!data.popup?offerBox(data.offer,d,wrap):wrap);
    form.addEventListener("submit",function(ev){
      ev.preventDefault();msg.textContent="";
      var out={_page:el.getAttribute("data-page")||location.href};var bad=null;
      [].forEach.call(root.querySelectorAll("[data-q] .sqf-err"),function(x){x.textContent=""});
      var pics=[];
      data.fields.forEach(function(f){
        if(f.type==="photos"){
          (st.photos[f.id]||[]).forEach(function(p){pics.push([f.id,p.file])});
          if(f.required&&!(st.photos[f.id]||[]).length){var pq=root.querySelector('[data-q="'+f.id+'"] .sqf-err');if(pq)pq.textContent="Add at least one photo.";bad=bad||root.querySelector('[data-q="'+f.id+'"] input');}
          return;
        }
        var els=root.querySelectorAll('[name="'+f.id+'"]');var v;
        if(f.type==="checkboxes"){v=[].filter.call(els,function(x){return x.checked}).map(function(x){return x.value});}else{v=(els[0]&&els[0].value||"").trim();}
        out[f.id]=v;
        if(f.required&&(!v||(v.length===0))){var q=root.querySelector('[data-q="'+f.id+'"] .sqf-err');if(q)q.textContent="Please fill this in.";bad=bad||els[0];}
      });
      var gc=root.querySelector('[name="_gotcha"]');out._gotcha=gc?gc.value:"";
      var mc=root.querySelector('[name="marketingConsent"]');if(mc&&mc.checked)out.marketingConsent="on";
      if(bad){bad.focus();return;}
      var size=pics.reduce(function(s,p){return s+p[1].size},0);
      if(size>3984588){msg.textContent="Those photos are too big to send together. Remove one or two and try again.";return;}
      var req={method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(out)};
      if(pics.length){
        var fd=new FormData();
        Object.keys(out).forEach(function(k){var v=out[k];if(Array.isArray(v))v.forEach(function(x){fd.append(k+"[]",x)});else fd.append(k,v)});
        pics.forEach(function(p){fd.append(p[0],p[1],p[1].name||"photo.jpg")});
        req={method:"POST",headers:{Accept:"application/json"},body:fd};
      }
      btn.disabled=true;btn.textContent=pics.length?"Sending photos…":"Sending…";
      fetch(ORIGIN+"/api/forms/"+encodeURIComponent(id),req)
        .then(function(r){return r.json()})
        .then(function(r){
          if(r.ok){
            if(data.popup)data.popup();
            if(data.offer)tellAds();
            if(r.redirectUrl&&/^https?:\\/\\//.test(r.redirectUrl)){
              if(window.parent!==window&&el.hasAttribute("data-framed"))window.parent.postMessage({type:"crm-form-redirect",form:id,url:r.redirectUrl},"*");
              // The pixel gets a moment to send the lead before the page goes away.
              else setTimeout(function(){window.location.href=r.redirectUrl},data.offer&&(window.fbq||window.gtag)?400:0);
              return;
            }
            wrap.innerHTML="";var done=h("div",{"class":"sqf-done",role:"status"});done.innerHTML=TICK;done.appendChild(h("p",{text:r.message||"Thanks! We'll be in touch."}));wrap.appendChild(done);
            if(data.offer&&wrap.getBoundingClientRect().top<0)wrap.scrollIntoView({block:"center"});
            try{el.dispatchEvent(new CustomEvent("squall:submitted",{bubbles:true}))}catch(e){}
          }else{
            var fe=r.fieldErrors||{};Object.keys(fe).forEach(function(k){var q=root.querySelector('[data-q="'+k+'"] .sqf-err');if(q)q.textContent=fe[k][0]});
            msg.textContent=r.message||"Something went wrong. Please try again.";btn.disabled=false;btn.textContent=data.submitLabel||"Send";
          }
        })
        .catch(function(){msg.textContent="Couldn't send. Check your connection and try again.";btn.disabled=false;btn.textContent=data.submitLabel||"Send";});
    });
  }
  // A frame can't see the address of the page it's on, so which ad or link brought them goes along.
  function cameFrom(){
    try{
      var had=new URLSearchParams(location.search),out=new URLSearchParams();
      ["utm_source","utm_medium","utm_campaign","gclid","gbraid","wbraid","fbclid"].forEach(function(k){var v=had.get(k);if(v)out.set(k,v.slice(0,500))});
      var q=out.toString();return q?"?"+q:"";
    }catch(e){return "";}
  }
  function num(v,least,most,otherwise){var n=parseInt(v,10);return isNaN(n)?otherwise:Math.min(most,Math.max(least,n));}
  function popup(el,kind,id){
    var KEY="squall-popup-"+id;var how=(el.getAttribute("data-popup")||"").split(":");var days=num(el.getAttribute("data-again"),0,365,14);
    var dlg=null,sent=false,typed=false,loading=false,before="";
    function seen(){try{var v=localStorage.getItem(KEY);return v==="sent"||(!!v&&Date.now()-Number(v)<days*864e5)}catch(e){return false}}
    function keep(v){try{localStorage.setItem(KEY,v)}catch(e){}}
    function done(){sent=true;keep("sent");}
    function build(data){
      var root=el.attachShadow({mode:"open"});var css=h("style",{});css.textContent=POPCSS;root.appendChild(css);
      dlg=h("dialog",{tabindex:"-1","aria-label":(data&&data.title)||el.getAttribute("data-title")||"Form"});
      var x=h("button",{type:"button","class":"x","aria-label":"Close"});x.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      x.addEventListener("click",function(){dlg.close()});
      if(data&&data.design&&data.design.theme==="dark")x.style.color="#eef1f6";
      dlg.appendChild(h("div",{"class":"bar"},[x]));
      if(data){
        // It floats over the page, so it always needs a background of its own.
        var look={};for(var k in data.design)look[k]=data.design[k];if(look.background==="transparent")look.background="";look.card="plain";
        var holder=h("div",{});dlg.appendChild(holder);data.design=look;data.popup=done;render(holder,id,data,++count);
      }else{
        var f=h("iframe",{title:el.getAttribute("data-title")||"Form",src:ORIGIN+"/l/"+encodeURIComponent(id)+cameFrom(),style:"height:"+num(el.getAttribute("data-height"),200,2000,560)+"px"});dlg.appendChild(f);
        window.addEventListener("message",function(e){if(e.origin===ORIGIN&&e.source===f.contentWindow&&e.data&&e.data.squallForm==="sent")done();});
      }
      dlg.addEventListener("input",function(){typed=true});
      // A tap beside it closes it, but never throws away something half written.
      dlg.addEventListener("click",function(e){if(e.target===dlg&&(!typed||sent))dlg.close()});
      dlg.addEventListener("close",function(){window.__squallPopup=false;document.documentElement.style.overflow=before;if(!sent)keep(String(Date.now()));});
      root.appendChild(dlg);
    }
    function show(asked){
      if(dlg&&dlg.open||loading||!window.HTMLDialogElement)return;
      if(!asked&&(window.__squallPopup||seen()))return;
      function go(){if(!asked&&window.__squallPopup)return;window.__squallPopup=true;before=document.documentElement.style.overflow;document.documentElement.style.overflow="hidden";dlg.showModal();dlg.focus();}
      if(dlg){go();return;}
      if(kind==="page"){build(null);go();return;}
      loading=true;
      fetch(ORIGIN+"/api/forms/"+encodeURIComponent(id)).then(function(r){return r.json()}).then(function(d){loading=false;if(d&&d.ok){build(d);go();}else if(asked)sorry(d&&d.message);}).catch(function(){loading=false;if(asked)sorry();});
    }
    function sorry(m){var old=el.previousElementSibling;if(old&&old.getAttribute("role")==="alert")old.remove();el.parentNode.insertBefore(h("p",{role:"alert",text:m||"This form can't open right now. Please try again."}),el);}
    document.addEventListener("click",function(e){var t=e.target&&e.target.closest&&e.target.closest("[data-open-form]");if(t&&t.getAttribute("data-open-form")===id){e.preventDefault();show(true);}});
    if(how[0]==="button"){
      var color=/^#[0-9a-f]{6}$/i.test(el.getAttribute("data-color")||"")?el.getAttribute("data-color"):"#0f766e";
      var b=h("button",{type:"button",text:el.getAttribute("data-button")||"Get in touch",style:"font-family:inherit;font-size:16px;font-weight:600;line-height:1.2;color:#fff;background:"+color+";border:0;border-radius:8px;padding:14px 22px;cursor:pointer"});
      b.addEventListener("click",function(){show(true)});el.parentNode.insertBefore(b,el);return;
    }
    if(seen())return;
    if(how[0]==="scroll"){
      var pct=num(how[1],1,100,50);
      var onScroll=function(){var d=document.documentElement;if((window.scrollY+window.innerHeight)/d.scrollHeight*100>=pct){window.removeEventListener("scroll",onScroll);show(false);}};
      window.addEventListener("scroll",onScroll,{passive:true});
    }else if(how[0]==="leave"){
      // A phone has no mouse to follow out of the window, so there it's a matter of time.
      if(window.matchMedia&&matchMedia("(hover:none)").matches)setTimeout(function(){show(false)},30000);
      else setTimeout(function(){var out=function(e){if(!e.relatedTarget&&e.clientY<=0){document.removeEventListener("mouseout",out);show(false);}};document.addEventListener("mouseout",out);},3000);
    }else setTimeout(function(){show(false)},num(how[1],0,600,8)*1000);
  }
  var count=0;
  function mount(el){
    if(el.getAttribute("data-crm-mounted"))return;
    var id=el.getAttribute("data-crm-form");if(!id)return;
    el.setAttribute("data-crm-mounted","1");
    if(el.hasAttribute("data-popup")){popup(el,"form",id);return;}
    if(el.getAttribute("data-mode")==="iframe"){iframe(el,id);return;}
    var n=++count;
    fetch(ORIGIN+"/api/forms/"+encodeURIComponent(id)).then(function(r){return r.json()}).then(function(d){if(d&&d.ok)render(el,id,d,n);else el.textContent=d&&d.message||"This form isn't available.";}).catch(function(){iframe(el,id)});
  }
  function mountPage(el){
    var id=el.getAttribute("data-crm-page");if(!id||el.getAttribute("data-crm-mounted"))return;
    el.setAttribute("data-crm-mounted","1");popup(el,"page",id);
  }
  function run(){[].forEach.call(document.querySelectorAll("[data-crm-form]"),mount);[].forEach.call(document.querySelectorAll("[data-crm-page]"),mountPage);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();`;
  return new Response(js, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
