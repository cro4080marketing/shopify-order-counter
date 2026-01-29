import "dotenv/config";
import { authenticate } from "./auth.js";
import { paginatedQuery } from "./shopify.js";
import type { Config } from "./types.js";

function parseArgs(): { from?: string; to?: string } {
  const args = process.argv.slice(2);
  let from: string | undefined;
  let to: string | undefined;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--from" && args[i + 1]) {
      from = args[++i];
    } else if (args[i] === "--to" && args[i + 1]) {
      to = args[++i];
    }
  }

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  if (from && !dateRegex.test(from)) {
    console.error(`Error: --from date must be YYYY-MM-DD format, got "${from}"`);
    process.exit(1);
  }
  if (to && !dateRegex.test(to)) {
    console.error(`Error: --to date must be YYYY-MM-DD format, got "${to}"`);
    process.exit(1);
  }

  return { from, to };
}

function loadEnvConfig(): Omit<Config, "accessToken"> & { clientId: string; clientSecret: string } {
  const shopDomain = process.env.SHOPIFY_STORE;
  const clientId = process.env.SHOPIFY_CLIENT_ID;
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET;
  const apiVersion = process.env.SHOPIFY_API_VERSION || "2026-01";
  const metafieldNamespace = process.env.METAFIELD_NAMESPACE;
  const metafieldKey = process.env.METAFIELD_KEY;
  const secondaryNamespace = process.env.SECONDARY_NAMESPACE;
  const secondaryKey = process.env.SECONDARY_KEY;

  const missing: string[] = [];
  if (!shopDomain) missing.push("SHOPIFY_STORE");
  if (!clientId) missing.push("SHOPIFY_CLIENT_ID");
  if (!clientSecret) missing.push("SHOPIFY_CLIENT_SECRET");
  if (!metafieldNamespace) missing.push("METAFIELD_NAMESPACE");
  if (!metafieldKey) missing.push("METAFIELD_KEY");

  if (missing.length > 0) {
    console.error("\nError: Missing required environment variables:");
    missing.forEach((v) => console.error(`  - ${v}`));
    console.error("\nCopy .env.example to .env and fill in the values.\n");
    process.exit(1);
  }

  const { from, to } = parseArgs();

  return {
    shopDomain: shopDomain!,
    clientId: clientId!,
    clientSecret: clientSecret!,
    apiVersion,
    metafieldNamespace: metafieldNamespace!,
    metafieldKey: metafieldKey!,
    secondaryNamespace: secondaryNamespace || undefined,
    secondaryKey: secondaryKey || undefined,
    dateFrom: from,
    dateTo: to,
  };
}

async function main(): Promise<void> {
  const env = loadEnvConfig();

  // Authenticate via OAuth (opens browser on first run, reuses saved token after)
  const accessToken = await authenticate(env.shopDomain, env.clientId, env.clientSecret);

  const config: Config = {
    ...env,
    accessToken,
  };

  const dateRange = config.dateFrom || config.dateTo
    ? `${config.dateFrom || "start"} to ${config.dateTo || "now"}`
    : "all time";

  const hasSecondary = !!(config.secondaryNamespace && config.secondaryKey);

  console.log("\nShopify Order Metafield Counter");
  console.log("================================");
  console.log(`Store:      ${config.shopDomain}`);
  console.log(`Primary:    ${config.metafieldNamespace}.${config.metafieldKey}`);
  if (hasSecondary) {
    console.log(`Secondary:  ${config.secondaryNamespace}.${config.secondaryKey}`);
  }
  console.log(`Date range: ${dateRange}`);
  console.log(`API:        ${config.apiVersion}`);
  console.log();

  // Use paginated query (works reliably for all date ranges)
  console.log("Fetching orders...");
  const counts = await paginatedQuery(config);

  // Output results
  console.log("\n================================");
  console.log("Results");
  console.log("================================");
  console.log(`Date range:                ${dateRange}`);
  console.log(`Total orders:              ${counts.totalOrders.toLocaleString()}`);
  console.log(`Primary (${counts.primaryField}):`);
  console.log(`  Value = "true":          ${counts.ordersWithPrimaryTrue.toLocaleString()} (${counts.primaryPercentage} of total)`);
  if (hasSecondary) {
    console.log(`Secondary (${counts.secondaryField}):`);
    console.log(`  Also = "yes":            ${counts.ordersWithBothTrue.toLocaleString()} (${counts.crossPercentage} of primary)`);
  }
  console.log("================================\n");
}

main().catch((err) => {
  console.error(`\nFatal error: ${err.message}`);
  process.exit(1);
});
