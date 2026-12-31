// Runs before the app does, and so before Next's router listens for Back (see lib/client/back.ts).
import "@/lib/client/back";
// And before anything on the page hears a press (see lib/client/twice.ts).
import "@/lib/client/twice";
