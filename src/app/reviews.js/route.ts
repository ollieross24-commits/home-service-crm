/**
 * One line on any website: <script src="https://APP/reviews.js" data-reviews="BUSINESS" async></script>
 *
 * Puts the reviews right where the line is, in a frame on our address, so the site's own styles can't break them and
 * nothing a customer wrote ever becomes part of the site's own page.
 */
export function GET(req: Request) {
  const origin = new URL(req.url).origin;
  const js = `(function(){
  var ORIGIN=${JSON.stringify(origin)};
  function put(at){
    var slug=at.getAttribute("data-reviews");
    if(!slug||at.__squall)return;at.__squall=true;
    var f=document.createElement("iframe");
    f.src=ORIGIN+"/praise/"+encodeURIComponent(slug)+"?embed=1";
    f.title="Customer reviews";f.loading="lazy";
    f.style.cssText="display:block;width:100%;height:1px;border:0;background:transparent;color-scheme:light";
    window.addEventListener("message",function(e){
      if(e.origin!==ORIGIN||e.source!==f.contentWindow||!e.data)return;
      var h=Number(e.data.squallReviews);
      if(h>=0&&h<20000)f.style.height=Math.ceil(h)+"px";
    });
    at.parentNode.insertBefore(f,at.nextSibling);
  }
  function run(){[].forEach.call(document.querySelectorAll("script[data-reviews]"),put);}
  run();
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",run);
})();`;
  return new Response(js, { headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
}
