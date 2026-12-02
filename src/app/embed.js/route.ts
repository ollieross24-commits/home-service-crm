import { FORM_CSS } from "@/lib/form-embed";

/**
 * One-line embed: <div data-crm-form="FORM_ID"></div><script src="https://APP/embed.js" async></script>
 *
 * The form is drawn right on the customer's page, inside a shadow root so the site's CSS can't break it, and is sent
 * with fetch: visitors never leave the site. Add data-mode="iframe" to the div to get the older iframe version.
 */
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const js = `(function(){
  var ORIGIN=${JSON.stringify(origin)};
  var CSS=${JSON.stringify(FORM_CSS)};
  var TICK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/></svg>';
  function h(tag,attrs,kids){var e=document.createElement(tag);for(var k in attrs){if(attrs[k]==null||attrs[k]===false)continue;if(k==="text")e.textContent=attrs[k];else e.setAttribute(k,attrs[k]===true?"":attrs[k]);}(kids||[]).forEach(function(c){if(c)e.appendChild(c)});return e;}
  function vars(d){
    d=d||{};var dark=d.theme==="dark";
    var r=d.corners==="square"?"2px":d.corners==="round"?"14px":"8px";
    var font=d.font==="serif"?"Georgia,'Times New Roman',serif":d.font==="system"?"system-ui,-apple-system,'Segoe UI',Roboto,sans-serif":"inherit";
    var a=/^#[0-9a-f]{6}$/i.test(d.accentColor||"")?d.accentColor:"#0f766e";
    return "--sqf-accent:"+a+";--sqf-radius:"+r+";--sqf-font:"+font+";--sqf-bg:"+(dark?"#151a23":"#ffffff")+";--sqf-ink:"+(dark?"#eef1f6":"#1a1d24")+";--sqf-muted:"+(dark?"#a1a9b8":"#5b6270")+";--sqf-line:"+(dark?"#2e3646":"#d5d9e0")+";--sqf-field:"+(d.fieldStyle==="filled"?(dark?"#1f2633":"#f3f5f8"):"transparent")+";--sqf-danger:"+(dark?"#ff8a80":"#c0362c");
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
  function field(f,n){
    var id="sqf-"+n+"-"+f.id;var input;var wide=f.type==="textarea"||f.type==="checkboxes"||f.type==="address";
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
  function render(el,id,data,n){
    var root=el.attachShadow?el.attachShadow({mode:"open"}):el;
    var style=h("style",{});style.textContent=CSS;root.appendChild(style);
    var d=data.design||{};
    var wrap=h("div",{"class":"sqf","data-field":d.fieldStyle||"outline",style:vars(d)});
    var form=h("form",{novalidate:true});
    if(data.title)form.appendChild(h("h3",{text:data.title}));
    if(data.intro)form.appendChild(h("p",{"class":"sqf-intro",text:data.intro}));
    var grid=h("div",{"class":"sqf-grid"});
    data.fields.forEach(function(f){grid.appendChild(field(f,n))});
    if(data.askConsent)grid.appendChild(h("label",{"class":"sqf-check sqf-wide"},[h("input",{type:"checkbox",name:"marketingConsent",value:"on"}),document.createTextNode("Send me offers and seasonal reminders from "+data.orgName+". You can unsubscribe any time.")]));
    form.appendChild(grid);
    form.appendChild(h("div",{"class":"sqf-hp","aria-hidden":"true"},[h("input",{name:"_gotcha",tabindex:"-1",autocomplete:"off"})]));
    var btn=h("button",{type:"submit",text:data.submitLabel||"Send"});form.appendChild(btn);
    var msg=h("div",{"class":"sqf-err",role:"alert"});form.appendChild(msg);
    wrap.appendChild(form);root.appendChild(wrap);
    form.addEventListener("submit",function(ev){
      ev.preventDefault();msg.textContent="";
      var out={_page:location.href};var bad=null;
      [].forEach.call(root.querySelectorAll("[data-q] .sqf-err"),function(x){x.textContent=""});
      data.fields.forEach(function(f){
        var els=root.querySelectorAll('[name="'+f.id+'"]');var v;
        if(f.type==="checkboxes"){v=[].filter.call(els,function(x){return x.checked}).map(function(x){return x.value});}else{v=(els[0]&&els[0].value||"").trim();}
        out[f.id]=v;
        if(f.required&&(!v||(v.length===0))){var q=root.querySelector('[data-q="'+f.id+'"] .sqf-err');if(q)q.textContent="Please fill this in.";bad=bad||els[0];}
      });
      var gc=root.querySelector('[name="_gotcha"]');out._gotcha=gc?gc.value:"";
      var mc=root.querySelector('[name="marketingConsent"]');if(mc&&mc.checked)out.marketingConsent="on";
      if(bad){bad.focus();return;}
      btn.disabled=true;btn.textContent="Sending…";
      fetch(ORIGIN+"/api/forms/"+encodeURIComponent(id),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(out)})
        .then(function(r){return r.json()})
        .then(function(r){
          if(r.ok){
            if(r.redirectUrl&&/^https?:\\/\\//.test(r.redirectUrl)){window.location.href=r.redirectUrl;return;}
            wrap.innerHTML="";var done=h("div",{"class":"sqf-done",role:"status"});done.innerHTML=TICK;done.appendChild(h("p",{text:r.message||"Thanks! We'll be in touch."}));wrap.appendChild(done);
            try{el.dispatchEvent(new CustomEvent("squall:submitted",{bubbles:true}))}catch(e){}
          }else{
            var fe=r.fieldErrors||{};Object.keys(fe).forEach(function(k){var q=root.querySelector('[data-q="'+k+'"] .sqf-err');if(q)q.textContent=fe[k][0]});
            msg.textContent=r.message||"Something went wrong. Please try again.";btn.disabled=false;btn.textContent=data.submitLabel||"Send";
          }
        })
        .catch(function(){msg.textContent="Couldn't send. Check your connection and try again.";btn.disabled=false;btn.textContent=data.submitLabel||"Send";});
    });
  }
  var count=0;
  function mount(el){
    if(el.getAttribute("data-crm-mounted"))return;
    var id=el.getAttribute("data-crm-form");if(!id)return;
    el.setAttribute("data-crm-mounted","1");
    if(el.getAttribute("data-mode")==="iframe"){iframe(el,id);return;}
    var n=++count;
    fetch(ORIGIN+"/api/forms/"+encodeURIComponent(id)).then(function(r){return r.json()}).then(function(d){if(d&&d.ok)render(el,id,d,n);else el.textContent=d&&d.message||"This form isn't available.";}).catch(function(){iframe(el,id)});
  }
  function run(){var els=document.querySelectorAll("[data-crm-form]");for(var i=0;i<els.length;i++)mount(els[i]);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();`;
  return new Response(js, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
