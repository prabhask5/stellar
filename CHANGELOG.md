# Changelog

What changed for whoever uses Stellar or builds on it. The newest is on top; versions before 1.5.1 are in the history of this repository.

## 1.5.1, 1 January 2027

- While Supabase starts, or something in front of it answers in its place, nothing is taken for done that is not. A change sent through the API says "try again" and no longer "saved" or "not found", an export is never empty by mistake, and the lists of devices and tokens say that Supabase could not be reached.
- Stopping a token, signing a device out, signing out here or everywhere, and choosing a new passcode after `RESET_PASSCODE` say that they are done only when they are. Where a part of it failed, trying again does the rest.
- A browser that is signed out, from wherever, gets no more notifications. They come back with the next sign-in there.
- A new passcode after `RESET_PASSCODE` also takes the devices that it signs out off the list.
