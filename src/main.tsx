import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { Net } from "./net/net";
import { RaceSession } from "./net/race";
import { Tracker, getTracks } from "./game/tracks";

if (window.location.hash.includes("headless")) {
  // Test hook: the multiplayer layer without the 3D game, so many instances can run side by side.
  const net = new Net();
  (window as unknown as { __h: unknown }).__h = { net, race: new RaceSession(net), tracks: getTracks(), Tracker };
} else {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
