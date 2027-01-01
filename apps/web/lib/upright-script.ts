/**
 * While a phone lies on its side and the page says "Turn your phone upright", nothing reaches what is under it: no
 * key (so neither the passcode, nor a shortcut, nor the browser's own undo) and no tap, and no field there keeps the
 * cursor, so no text either. The keyboard on the screen goes with it, which would lie over the words. The page hears
 * nothing of that: an editor that closes when it is left stays open. Turned back, the cursor is where it was; where
 * something else took its place meanwhile, or lies over its field, the field is told now that it was left. The page is
 * not `inert`: a journey of the demo would stumble.
 * (When a phone counts as lying on its side stands in the style sheet and in the demo's player too, and its opposite
 * where a script asks how wide the page is: look for 500px.)
 */
export const UPRIGHT_SCRIPT = `(function(){try{var d=document,q=matchMedia("(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)"),had,owed,quiet,on=function(w,f){w.split(" ").forEach(function(t){addEventListener(t,f,true)})},side=function(){return matchMedia(q.media).matches},field=function(e){return e&&e.matches&&(e.isContentEditable||e.matches("input,textarea"))},say=function(e,t,b){e.dispatchEvent(new Event(t,{bubbles:b}))},put=function(e,f){quiet=1;e[f]({preventScroll:true});quiet=0},takes=function(e){had=e;put(e,"blur")};on("blur focusout change focus focusin",function(e){var t=e.type,a=e.target;if(quiet){if(t=="change")owed=a;e.stopImmediatePropagation()}else if(t=="focusin"&&field(a)&&side())takes(a);else if(a===owed&&/blur|change/.test(t)){owed=0;if(t=="blur")say(a,"change",true)}});on("keydown pointerdown mousedown touchstart click",function(e){if(e.isTrusted&&side()){e.stopImmediatePropagation();if(e.type!="touchstart")e.preventDefault()}});q.addEventListener("change",function(){var a=d.activeElement,f=had,r,o;if(q.matches){if(field(a))takes(a);return}had=0;if(!f||!f.isConnected)return;r=f.getBoundingClientRect();o=d.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(field(a)||o&&!o.contains(f)&&!f.contains(o)){say(f,"blur");say(f,"focusout",true)}else put(f,"focus")})}catch(e){}})()`;
