import { createAppShellMarkup } from "./app/app-shell";
import "./app/styles.css";

const root = document.getElementById("app");

if (root) {
    root.innerHTML = createAppShellMarkup();
}
