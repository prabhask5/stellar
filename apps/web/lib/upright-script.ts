/**
 * While a phone lies on its side and the page says "Turn your phone upright", nothing reaches what is under it: no
 * key (so neither the passcode, nor a shortcut, nor the browser's own undo), no text, no tap. The keyboard on the
 * screen goes, which would lie over the words; so the cursor is taken out of its field, and the page hears nothing of
 * that: an editor that closes when it is left stays open. Turned back, the cursor is where it was, and a `change` that
 * was held back is told when the field is really left. The page is not `inert`: a journey of the demo would stumble.
 * (When a phone counts as lying on its side stands in the style sheet and in the demo's player too: change all three.)
 */
export const UPRIGHT_SCRIPT = `(function(){try{var d=document,q=matchMedia("(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)"),had,owed,quiet,on=function(w,f){w.split(" ").forEach(function(t){addEventListener(t,f,{capture:true,passive:false})})},field=function(e){return e&&(e.isContentEditable||e.matches("input,textarea"))};on("blur focusout change focus focusin",function(e){var t=e.type,a=e.target;if(quiet){if(t=="change")owed=a;e.stopImmediatePropagation()}else if(a===owed&&/blur|change/.test(t)){owed=0;if(t=="blur")a.dispatchEvent(new Event("change",{bubbles:true}))}});on("keydown beforeinput pointerdown mousedown touchstart click",function(e){if(e.isTrusted&&matchMedia(q.media).matches){e.stopImmediatePropagation();e.preventDefault()}});q.addEventListener("change",function(){var a=d.activeElement;quiet=1;if(q.matches){had=a;if(field(a))a.blur()}else if(field(had)&&had.isConnected&&!field(a))had.focus({preventScroll:true});quiet=0})}catch(e){}})()`;
