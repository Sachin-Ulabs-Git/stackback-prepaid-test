import { createRoot } from "react-dom/client";
import "~/portal/styles/portal.css";
import App from "~/portal/App";

const root = document.getElementById("portal-root");
if (root) {
  createRoot(root).render(<App />);
}
