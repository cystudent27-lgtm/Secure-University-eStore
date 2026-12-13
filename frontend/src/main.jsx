
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import ResetPassword from "./ResetPassword.jsx";

const isResetPasswordPage =
  window.location.pathname.replace(/\/+$/, "") === "/reset-password";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    {isResetPasswordPage ? <ResetPassword /> : <App />}
  </StrictMode>
);
