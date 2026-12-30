/**
 * Runs before the page is painted, and before any other script is there.
 *
 * An app opened from the Home Screen can start with a window shorter than the screen by the height of
 * the status bar (iOS lets the page under the status bar after its first layout, and tells nobody).
 * Everything at the bottom then hangs too high, and stays there on a page that fits the short window
 * exactly, such as Home; a page taller than the window makes WebKit measure again.
 *
 * So while the window is shorter than the screen the document is a little taller than the screen
 * (`html.sp-short-viewport`), and that is undone once the window is right. It cannot wait for React: on
 * a slow first start iOS 27 then measured in the middle of things, left the page a status bar too low
 * and let taps through the bar at the bottom.
 */
export const SETTLE_SCRIPT = `(function(){try{var n=navigator;if(!(matchMedia("(display-mode: standalone)").matches||n.standalone===true)||!/iPhone|iPad|iPod|Macintosh/.test(n.userAgent))return;var h=document.documentElement,look=function(){var w=screen.width,t=screen.height,full=matchMedia("(orientation: landscape)").matches?Math.min(w,t):Math.max(w,t),short=innerHeight<full-1;if(short)h.style.setProperty("--screen-h",full+"px");h.classList.toggle("sp-short-viewport",short)};look();[50,150,400,1000,2500].forEach(function(ms){setTimeout(look,ms)});["resize","pageshow","orientationchange"].forEach(function(e){addEventListener(e,look)});document.addEventListener("visibilitychange",look)}catch(e){}})()`;
