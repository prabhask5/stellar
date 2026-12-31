/** Frames can be long in coming. So long after the first one the page is there all the same. */
const MOST_MS = 400;
/**
 * The first moment of an app from an iPhone's Home Screen. iOS shows the launch picture, and takes it
 * away without waiting until the page is shown: what was not painted by then was a black screen between
 * the picture and the app, or a white one. So the page is the picture's own ground for its first frames,
 * and comes up out of it (`data-comes`).
 *
 * Safari holds back what it paints until a page counts as having something in it, which takes 200
 * letters, and only then takes the picture away. `FIRST` is those letters, in no colour, there with the
 * page's first bytes: the ground is on the screen before the picture goes, and not a white one for a moment.
 *
 * An app that is all on the phone can start before the first of these frames: it calls `spComes`
 * (instrumentation-client.ts), and the page is laid out from then on, still unseen, because nothing can
 * measure a page that is not laid out. The ground stays under it until the app is ready: without the
 * opening (the lock, a page of the demo) a slow line showed black in between.
 */
export const LAUNCH_SCRIPT = `(function(){try{var d=document,h=d.documentElement,n=0;if(navigator.standalone!==true||d.visibilityState!=="visible")return;h.dataset.comes="";var comes=function(){if(n===99)return;n=99;h.dataset.comes="on";d.body.animate([{opacity:0},{opacity:1}],{duration:160,easing:"ease-out"}).onfinish=function(){var o,gone=function(){if(!("ready"in h.dataset))return;o.disconnect();delete h.dataset.comes};o=new MutationObserver(gone);o.observe(h,{attributes:true});gone()}},next=function(){if(n===99)return;if(++n===1)setTimeout(comes,${MOST_MS});if(n<4)requestAnimationFrame(next);else comes()};window.spComes=function(){if(h.dataset.comes==="")h.dataset.comes="laid"};requestAnimationFrame(next)}catch(e){}})()`;

/** What makes a page of nothing but its ground a page to Safari (`LAUNCH_SCRIPT`). They count from the first bytes
 * on, before the styles are there, and are then one word: small (app/layout.tsx), or it is wider than a phone. */
export const FIRST = ".".repeat(260);
