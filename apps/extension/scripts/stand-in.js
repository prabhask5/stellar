// Demo mode shows the extension's own pages in a frame of the planner, where there is no
// browser around them. This is what they get instead: the frame's owner holds the storage and
// answers the messages (apps/web/components/demo/extension.tsx). It is never part of the
// extension itself; `publish-zips.mjs` puts it into the copies that the planner serves.
(() => {
  const owner = window.parent !== window && window.parent.stellarExtension;
  if (!owner) return;
  const quiet = { addListener() {}, removeListener() {}, hasListener: () => false };
  const all = () => owner.storage;
  const pick = (names) =>
    Object.fromEntries(names.filter((n) => n in all()).map((n) => [n, all()[n]]));
  const value = {
    runtime: {
      id: "demo",
      // These pages are two folders deep in the demo, which has the other files too.
      getURL: (path) => new URL(`../..${path}`, window.location.href).href,
      getManifest: () => ({ version: "%VERSION%" }),
      sendMessage: (message) => owner.send(message),
      onMessage: quiet,
    },
    storage: {
      local: {
        get: async (names) => (names == null ? { ...all() } : pick([names].flat())),
        set: async (change) => owner.store(change),
        remove: async (names) =>
          owner.store(Object.fromEntries([names].flat().map((n) => [n, undefined]))),
        clear: async () => owner.store(Object.fromEntries(Object.keys(all()).map((n) => [n]))),
      },
      onChanged: {
        addListener: (listen) => owner.listeners.add(listen),
        removeListener: (listen) => owner.listeners.delete(listen),
      },
    },
    permissions: { request: async () => true, contains: async () => true },
  };
  Object.defineProperty(window, "browser", { value });
  // Time is the planner's: when a journey stands still, so does what is in the frame.
  const { clock } = owner;
  for (const name of [
    "setTimeout",
    "clearTimeout",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ])
    window[name] = (...with_) => clock[name](...with_);
  performance.now = () => clock.performance.now();
  Date.now = () => clock.Date.now();
  window.fetch = (url, init) => owner.fetch(String(url?.url ?? url), init);
})();
