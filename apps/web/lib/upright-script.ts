/**
 * While a phone lies on its side and the page says "Turn your phone upright", a keyboard writes and presses nothing
 * under it: not the passcode, and no shortcut. The keyboard on the screen goes, which would lie over the words; so the
 * cursor is taken out of its field, and the page hears nothing of that: an editor that closes when it is left stays
 * open. Turned back, the cursor is where it was. Fingers meet the words, so the page need not be `inert`, which a
 * journey of the demo would stumble over.
 */
export const UPRIGHT_SCRIPT = `(function(){try{var d=document,q=matchMedia("(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)"),had,quiet,on=function(t,f){addEventListener(t,f,true)},hush=function(e){if(quiet)e.stopImmediatePropagation()},turned=function(){var f=had,a=d.activeElement;had=0;quiet=1;if(q.matches){had=a;if(a)a.blur()}else if(f&&f.isConnected&&a===d.body)f.focus({preventScroll:true});quiet=0};["blur","focusout","change","focus","focusin"].forEach(function(t){on(t,hush)});q.addEventListener("change",turned);on("keydown",function(e){if(e.isTrusted&&matchMedia(q.media).matches){e.stopImmediatePropagation();if(!e.metaKey&&!e.ctrlKey)e.preventDefault()}});if(q.matches)turned()}catch(e){}})()`;
