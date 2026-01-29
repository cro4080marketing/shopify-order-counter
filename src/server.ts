import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { paginatedQuery } from "./shopify.js";
import type { Config } from "./types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const port = parseInt(process.env.PORT || "3000", 10);

// Load saved token from .token file, env var, or null
function loadSavedToken(): string | null {
  if (process.env.SHOPIFY_ACCESS_TOKEN) return process.env.SHOPIFY_ACCESS_TOKEN;
  const tokenPath = path.join(__dirname, "..", ".token");
  try {
    const raw = fs.readFileSync(tokenPath, "utf-8");
    const data = JSON.parse(raw);
    return data.accessToken || null;
  } catch {
    return null;
  }
}

function saveToken(token: string): void {
  const tokenPath = path.join(__dirname, "..", ".token");
  fs.writeFileSync(tokenPath, JSON.stringify({ accessToken: token }, null, 2));
}

let accessToken: string | null = loadSavedToken();

// Env config
const shopDomain = process.env.SHOPIFY_STORE!;
const clientId = process.env.SHOPIFY_CLIENT_ID!;
const clientSecret = process.env.SHOPIFY_CLIENT_SECRET!;
const apiVersion = process.env.SHOPIFY_API_VERSION || "2026-01";
const metafieldNamespace = process.env.METAFIELD_NAMESPACE!;
const metafieldKey = process.env.METAFIELD_KEY!;
const secondaryNamespace = process.env.SECONDARY_NAMESPACE || undefined;
const secondaryKey = process.env.SECONDARY_KEY || undefined;

// Validate required env vars
const missing: string[] = [];
if (!shopDomain) missing.push("SHOPIFY_STORE");
if (!clientId) missing.push("SHOPIFY_CLIENT_ID");
if (!clientSecret) missing.push("SHOPIFY_CLIENT_SECRET");
if (!metafieldNamespace) missing.push("METAFIELD_NAMESPACE");
if (!metafieldKey) missing.push("METAFIELD_KEY");
if (missing.length > 0) {
  console.error("Missing env vars:", missing.join(", "));
  process.exit(1);
}

// Store OAuth nonce for verification
let oauthNonce: string | null = null;

// ── Serve static HTML ──
app.get("/", (_req, res) => {
  if (!accessToken) {
    // Redirect to OAuth
    res.redirect("/auth");
    return;
  }
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

// ── OAuth start ──
app.get("/auth", (_req, res) => {
  oauthNonce = crypto.randomBytes(16).toString("hex");
  const baseUrl = process.env.APP_URL || `http://localhost:${port}`;
  const redirectUri = `${baseUrl}/auth/callback`;
  const scopes = "read_orders";

  const authUrl =
    `https://${shopDomain}/admin/oauth/authorize` +
    `?client_id=${clientId}` +
    `&scope=${scopes}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    `&state=${oauthNonce}`;

  res.redirect(authUrl);
});

// ── OAuth callback ──
app.get("/auth/callback", async (req, res) => {
  try {
    const { code, state } = req.query;

    if (state !== oauthNonce) {
      res.status(403).send("OAuth state mismatch. Please try again.");
      return;
    }

    const tokenUrl = `https://${shopDomain}/admin/oauth/access_token`;
    const response = await fetch(tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      res.status(500).send(`Token exchange failed: ${text}`);
      return;
    }

    const data = await response.json();
    accessToken = (data as any).access_token;
    saveToken(accessToken!);
    console.log("OAuth complete — access token acquired and saved.");

    res.redirect("/");
  } catch (err: any) {
    res.status(500).send(`OAuth error: ${err.message}`);
  }
});

// ── API: Run query ──
app.get("/api/query", async (req, res) => {
  if (!accessToken) {
    res.status(401).json({ error: "Not authenticated. Visit / to connect." });
    return;
  }

  const { from, to } = req.query;

  const config: Config = {
    shopDomain,
    accessToken,
    clientId,
    clientSecret,
    apiVersion,
    metafieldNamespace,
    metafieldKey,
    secondaryNamespace,
    secondaryKey,
    dateFrom: typeof from === "string" ? from : undefined,
    dateTo: typeof to === "string" ? to : undefined,
  };

  try {
    const result = await paginatedQuery(config);
    res.json(result);
  } catch (err: any) {
    console.error("Query error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Start server ──
app.listen(port, () => {
  console.log(`\nShopify Order Counter running at http://localhost:${port}`);
  console.log(`Store: ${shopDomain}`);
  console.log(`Primary: ${metafieldNamespace}.${metafieldKey}`);
  if (secondaryNamespace && secondaryKey) {
    console.log(`Secondary: ${secondaryNamespace}.${secondaryKey}`);
  }
  if (accessToken) {
    console.log("Access token: loaded");
  } else {
    console.log(`Access token: not set — visit http://localhost:${port} to authorize`);
  }
  console.log();
});
