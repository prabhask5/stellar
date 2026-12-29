/** Told to the window when another page of Settings is open: they are told apart by the `#` alone. */
export const SETTINGS_PAGE = "sp-settings-page";

/** From one of the pages of Settings to their list. A link to where one is already would do nothing. */
export function toSettingsList(): void {
  if (window.location.hash === "") return;
  const { pathname, search } = window.location;
  window.history.pushState(window.history.state, "", pathname + search);
  window.dispatchEvent(new Event(SETTINGS_PAGE));
}
