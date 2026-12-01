/**
 * One-line embed: <div data-crm-form="FORM_ID"></div><script src="https://APP/embed.js" async></script>
 * Replaces each placeholder with the hosted form in an iframe that resizes to fit and can redirect the page.
 */
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const js = `(function(){
  var ORIGIN=${JSON.stringify(origin)};
  function mount(el){
    if(el.getAttribute("data-crm-mounted"))return;
    var id=el.getAttribute("data-crm-form");if(!id)return;
    el.setAttribute("data-crm-mounted","1");
    var f=document.createElement("iframe");
    f.src=ORIGIN+"/f/"+encodeURIComponent(id)+"?embed=1&page="+encodeURIComponent(location.href);
    f.title=el.getAttribute("data-title")||"Request a quote";
    f.style.cssText="width:100%;border:0;min-height:480px;display:block;background:transparent";
    f.setAttribute("loading","lazy");
    el.appendChild(f);
    window.addEventListener("message",function(e){
      if(e.origin!==ORIGIN||!e.data||e.data.form!==id)return;
      if(e.data.type==="crm-form-height")f.style.height=(e.data.height+8)+"px";
      if(e.data.type==="crm-form-redirect"&&/^https?:\\/\\//.test(e.data.url))window.location.href=e.data.url;
    });
  }
  function run(){var els=document.querySelectorAll("[data-crm-form]");for(var i=0;i<els.length;i++)mount(els[i]);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);else run();
})();`;
  return new Response(js, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
