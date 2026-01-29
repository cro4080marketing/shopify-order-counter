import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";

const TOKEN_FILE = path.join(
  new URL(".", import.meta.url).pathname,
  "..",
  ".token"
);

interface TokenData {
  accessToken: string;
  shop: string;
}

export async function getSavedToken(): Promise<string | null> {
  try {
    const raw = await fs.readFile(TOKEN_FILE, "utf-8");
    const data: TokenData = JSON.parse(raw);
    return data.accessToken;
  } catch {
    return null;
  }
}

async function saveToken(accessToken: string, shop: string): Promise<void> {
  const data: TokenData = { accessToken, shop };
  await fs.writeFile(TOKEN_FILE, JSON.stringify(data, null, 2));
}

export async function authenticate(
  shopDomain: string,
  clientId: string,
  clientSecret: string
): Promise<string> {
  // Check for saved token first
  const existing = await getSavedToken();
  if (existing) {
    console.log("Using saved access token.");
    return existing;
  }

  console.log("\nNo saved token found. Starting OAuth flow...");
  console.log("Your browser will open to authorize the app.\n");

  const token = await runOAuthFlow(shopDomain, clientId, clientSecret);
  await saveToken(token, shopDomain);
  console.log("Access token saved for future runs.\n");
  return token;
}

function runOAuthFlow(
  shopDomain: string,
  clientId: string,
  clientSecret: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const app = express();
    const port = 3000;
    const redirectUri = `http://localhost:${port}/auth/callback`;
    const nonce = crypto.randomBytes(16).toString("hex");
    const scopes = "read_orders";

    const authUrl =
      `https://${shopDomain}/admin/oauth/authorize` +
      `?client_id=${clientId}` +
      `&scope=${scopes}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&state=${nonce}`;

    let server: ReturnType<typeof app.listen>;

    app.get("/auth/callback", async (req, res) => {
      try {
        const { code, state } = req.query;

        if (state !== nonce) {
          res.status(403).send("State mismatch. OAuth failed.");
          reject(new Error("OAuth state mismatch"));
          return;
        }

        // Exchange code for access token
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
          res.status(500).send("Token exchange failed.");
          reject(new Error(`Token exchange failed: ${text}`));
          return;
        }

        const data = await response.json();
        const accessToken = (data as any).access_token;

        res.send(
          "<html><body><h2>Authorized!</h2><p>You can close this tab and return to the terminal.</p></body></html>"
        );

        // Shut down the server after a short delay
        setTimeout(() => {
          server.close();
          resolve(accessToken);
        }, 500);
      } catch (err) {
        res.status(500).send("Something went wrong.");
        reject(err);
      }
    });

    server = app.listen(port, async () => {
      console.log(`Local server running on http://localhost:${port}`);
      console.log(`Opening browser for authorization...\n`);

      // Dynamically import 'open' (ESM-only package)
      const { default: open } = await import("open");
      await open(authUrl);
    });

    // Timeout after 2 minutes
    setTimeout(() => {
      server.close();
      reject(new Error("OAuth timed out. Please try again."));
    }, 120_000);
  });
}
