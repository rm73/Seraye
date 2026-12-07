import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import AdminApp from "./AdminApp.jsx";
import App from "./App.jsx";
import { LoginApp, RegisterApp, ResetPasswordApp } from "./AuthApp.jsx";
import AccountApp from "./AccountApp.jsx";
import PhotographerApp from "./PhotographerApp.jsx";
import FeedbackApp from "./FeedbackApp.jsx";
import PaymentApp from "./PaymentApp.jsx";
import "./styles.css";

const path = window.location.pathname.replace(/\/$/, "") || "/";
const pages = {
  "/admin": AdminApp,
  "/feedback": FeedbackApp,
  "/masuk": LoginApp,
  "/fotografer": PhotographerApp,
  "/daftar": RegisterApp,
  "/ganti-sandi": ResetPasswordApp,
  "/payment": PaymentApp,
};
const Page = path === "/akun" || path.startsWith("/akun/") ? AccountApp : pages[path] ?? App;

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Page />
  </StrictMode>,
);
