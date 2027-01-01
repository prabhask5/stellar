/**
 * While a phone lies on its side and the page says "Turn your phone upright", nothing under it can be written in
 * or pressed, by a keyboard either: not the passcode, and no shortcut. The keyboard on the screen goes, which
 * would lie over the words. (WebKit leaves the cursor in a field that becomes inert, so it is taken out; and a
 * key still reaches whoever listens on the whole page, so it is stopped before that.) Turned back, the cursor is
 * where it was.
 */
export const UPRIGHT_SCRIPT = `(function(){try{var d=document,q=matchMedia("(orientation: landscape) and (min-width: 540px) and (max-height: 500px) and (pointer: coarse)"),had,turned=function(){if(q.matches){had=d.activeElement;if(had)had.blur();d.body.inert=true}else{d.body.inert=false;if(had&&had!==d.body&&had.isConnected)had.focus({preventScroll:true});had=null}};q.addEventListener("change",turned);addEventListener("keydown",function(e){if(e.isTrusted&&matchMedia(q.media).matches&&!e.metaKey&&!e.ctrlKey){e.stopImmediatePropagation();e.preventDefault()}},true);if(q.matches)turned()}catch(e){}})()`;
