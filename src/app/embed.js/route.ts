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
    wrap.appendChild(form);root.appendChild(wrap);
    form.addEventListener("submit",function(ev){
      ev.preventDefault();msg.textContent="";
      var out={_page:location.href};var bad=null;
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
