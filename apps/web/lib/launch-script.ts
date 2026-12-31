/** Frames can be long in coming. So long after the first one the page is there all the same. */
const MOST_MS = 400;
/**
 * The first moment of an app from an iPhone's Home Screen. iOS shows the launch picture, and takes it
 * away as soon as a page has something in it, without waiting until that is shown: what was not painted
 * by then was a black screen between the picture and the app, or a white one. A ground alone is nothing
 * in its eyes, and is painted at once. So the page is the picture's own ground for its first frames, and
 * comes up out of it (`data-comes`). An app that is all on the phone can start before the first of them:
 * it calls `spComes` (instrumentation-client.ts), and the page is laid out from then on, still unseen,
 * because nothing can measure a page that is not laid out.
 */
export const LAUNCH_SCRIPT = `(function(){try{var d=document,h=d.documentElement,n=0;if(navigator.standalone!==true||d.visibilityState!=="visible")return;h.dataset.comes="";var comes=function(){if(n===99)return;n=99;h.dataset.comes="on";d.body.animate([{opacity:0},{opacity:1}],{duration:160,easing:"ease-out"}).onfinish=function(){delete h.dataset.comes}},next=function(){if(n===99)return;if(++n===1)setTimeout(comes,${MOST_MS});if(n<4)requestAnimationFrame(next);else comes()};window.spComes=function(){if(h.dataset.comes==="")h.dataset.comes="laid"};requestAnimationFrame(next)}catch(e){}})()`;
