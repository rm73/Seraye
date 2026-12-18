import { handleApi } from "../server/handle.mjs";

export default function handler(req, res) {
  const slug = req.query?.slug;
  const parts = Array.isArray(slug) ? slug : slug ? [slug] : [];
  const path = `/api/${parts.join("/")}`.replace(/\/$/, "") || "/api";
  return handleApi(req, res, path);
}