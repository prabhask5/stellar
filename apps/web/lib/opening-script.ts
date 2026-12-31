/** The app has been opened in this tab: what comes after that is getting about in it. */
const OPENED_KEY = "sp-opened";
/** An app that is here within this shows nothing while it comes. */
const PATIENT_MS = 700;
/** Whatever goes wrong with it, the opening is over this long after it began. */
const MOST_MS = 4000;
/** The app and its galaxy may start under the empty night for so long at most. */
const START_MS = 1200;
/** Pictures in a row that the page was in time for: it is through with starting. */
const CALM = 5;
/** Drawn is not shown yet: Safari shows what a worker draws when the page has a moment for it. The ground
 * under the first picture stays for so long, or there would be a hole; it is seen through much later. */
const SHOWN_MS = 400;

/**
 * Runs before the page is painted, and before any other script is there.
 *
 * The opening: started from its icon or in a new tab, and not come back to, loaded again or led to
 * by a link, the app opens. A canvas over the page is drawn on by a worker; the page under it is
 * ready as early as without it. A tap or a key ends it. In the demo a journey shows it.
 *
 * It begins with an empty night, which is there at once. The film goes on from it when the app under
 * it and the galaxy have started: a browser may show what a worker draws only when the page has a
 * moment for it (Safari does), and the graphics card is one for all. `data-film` says how far it is:
 * "night", then "on", while the galaxy stands still and nothing else is begun.
 *
 * Both stand in an element of the page that React leaves alone: one it does not know would make it
 * draw the whole page a second time.
 *
 * The way: when the whole app is not there after the opening, or after a moment without one,
 * planets go round their sun in the middle of the screen until it is.
 */
export const OPENING_SCRIPT = `(function(){try{var d=document,h=d.documentElement,s=sessionStorage,q=matchMedia("(prefers-reduced-motion:reduce)").matches,demo=/^\\/demo(\\/|$)/.test(location.pathname),n=performance.getEntriesByType("navigation")[0],b=s.getItem("${OPENED_KEY}"),dense=Math.min(2,devicePixelRatio||1);s.setItem("${OPENED_KEY}","1");
var over=d.getElementById("sp-over"),on=function(kind,el){var c=d.createElement("canvas");el.append(c);var w=new Worker((demo?"/demo":"")+"/opening-worker.js"),o=c.transferControlToOffscreen();w.postMessage({kind:kind,canvas:o,width:innerWidth,height:innerHeight,dense:dense},[o]);return w};
var way=function(){if("ready"in h.dataset||q)return;var e=d.createElement("div");e.className="sp-way";e.ariaHidden="true";over.append(e);var w=on("way",e);new MutationObserver(function(_,m){if(!("ready"in h.dataset))return;m.disconnect();e.style.opacity="0";setTimeout(function(){w.terminate();e.remove()},360)}).observe(h,{attributes:true})};
if(!HTMLCanvasElement.prototype.transferControlToOffscreen)return;
if(b||demo||location.pathname!=="/"||location.search||location.hash||!n||n.type!=="navigate"||d.visibilityState!=="visible"||q)return void setTimeout(way,${PATIENT_MS});
h.dataset.film="night";var e=d.createElement("div");e.className="sp-opening";e.style.setProperty("--far",Math.hypot(innerWidth,innerHeight)/2+"px");e.ariaHidden="true";over.append(e);var w=on("opening",e),k=["keydown","pointerdown"],end=function(){clearTimeout(t);w.terminate();e.remove();delete h.dataset.film;k.forEach(function(x){removeEventListener(x,end,true)});way()},t=setTimeout(end,${START_MS + MOST_MS}),row=0,last=0,from=performance.now(),calm=function(now){row="ready"in h.dataset&&h.dataset.sky&&last&&now-last<34?row+1:0;last=now;if(row<${CALM}&&performance.now()-from<${START_MS})requestAnimationFrame(calm);else{h.dataset.film="on";w.postMessage("go")}};w.onerror=end;w.onmessage=function(m){if(m.data==="set")calm(0);else if(m.data==="drawn")setTimeout(function(){e.style.background="none"},${SHOWN_MS});else end()};k.forEach(function(x){addEventListener(x,end,true)})}catch(e){}})()`;
