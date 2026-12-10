import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

const host = document.getElementById("app");
if (!host) throw new Error("missing #app element");

host.classList.remove("loading");
host.replaceChildren();
createRoot(host).render(<App />);
