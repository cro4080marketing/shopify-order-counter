import type { Config, BulkOperationResult, BulkOperationStatus, CountResult } from "./types.js";

export async function graphqlRequest(config: Config, query: string): Promise<any> {
  const url = `https://${config.shopDomain}/admin/api/${config.apiVersion}/graphql.json`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "X-Shopify-Access-Token": config.accessToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Shopify API error ${response.status}: ${text}`);
  }

  const json = await response.json();

  if (json.errors) {
    throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
  }

  return json.data;
}

export interface QueryResult {
  totalOrders: number;
  ordersWithPrimaryTrue: number;
  ordersWithBothTrue: number;
  primaryPercentage: string;
  crossPercentage: string;
  primaryField: string;
  secondaryField: string;
  secondaryBreakdown: Record<string, number>;
  totalBreakdown: Record<string, number>;
  totalOwnBusiness: number;
  totalDontOwnBusiness: number;
}

export async function paginatedQuery(config: Config): Promise<QueryResult> {
  const ns = config.metafieldNamespace;
  const key = config.metafieldKey;
  const ns2 = config.secondaryNamespace;
  const key2 = config.secondaryKey;
  const hasSecondary = !!(ns2 && key2);

  // Compute Pacific Time offset (handles PST -08:00 vs PDT -07:00 automatically)
  function getPacificOffset(dateStr: string): string {
    const d = new Date(dateStr + "T12:00:00Z"); // noon UTC to avoid edge cases
    const utc = d.getTime();
    const pacific = new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
    const offsetMin = (pacific.getTime() - utc) / 60000;
    const sign = offsetMin >= 0 ? "+" : "-";
    const absMin = Math.abs(offsetMin);
    const h = String(Math.floor(absMin / 60)).padStart(2, "0");
    const m = String(absMin % 60).padStart(2, "0");
    return `${sign}${h}:${m}`;
  }

  const queryParts: string[] = [];
  if (config.dateFrom) {
    const offset = getPacificOffset(config.dateFrom);
    queryParts.push(`created_at:>=${config.dateFrom}T00:00:00${offset}`);
  }
  if (config.dateTo) {
    const offset = getPacificOffset(config.dateTo);
    queryParts.push(`created_at:<=${config.dateTo}T23:59:59${offset}`);
  }
  const queryFilter = queryParts.length > 0 ? queryParts.join(" AND ") : "";

  let totalOrders = 0;
  let ordersWithPrimaryTrue = 0;
  let ordersWithBothTrue = 0;
  let totalOwnBusiness = 0;
  let totalDontOwnBusiness = 0;
  let hasNextPage = true;
  let cursor: string | null = null;
  const secondaryValues = new Map<string, number>();
  const totalSecondaryValues = new Map<string, number>();

  while (hasNextPage) {
    const afterClause = cursor ? `, after: "${cursor}"` : "";
    const queryArg = queryFilter ? `, query: "${queryFilter}"` : "";

    const secondaryField = hasSecondary
      ? `secondaryMeta: metafield(namespace: "${ns2}", key: "${key2}") { value }`
      : "";

    const gql = `
      {
        orders(first: 250${queryArg}${afterClause}) {
          edges {
            cursor
            node {
              id
              name
              primaryMeta: metafield(namespace: "${ns}", key: "${key}") {
                value
              }
              ${secondaryField}
            }
          }
          pageInfo {
            hasNextPage
          }
        }
      }
    `;

    const data = await graphqlRequest(config, gql);
    const edges = data.orders.edges;
    hasNextPage = data.orders.pageInfo.hasNextPage;

    for (const edge of edges) {
      totalOrders++;
      cursor = edge.cursor;

      const primary = edge.node.primaryMeta;
      const primaryIsTrue = primary && typeof primary.value === "string" && primary.value.toLowerCase() === "true";

      // Track secondary for ALL orders
      if (hasSecondary) {
        const secondary = edge.node.secondaryMeta;
        if (secondary && typeof secondary.value === "string") {
          const val = secondary.value.toLowerCase().trim();
          totalSecondaryValues.set(val, (totalSecondaryValues.get(val) || 0) + 1);
          if (val !== "" && val !== "no") {
            totalOwnBusiness++;
          } else if (val === "no") {
            totalDontOwnBusiness++;
          }
        }
      }

      if (primaryIsTrue) {
        ordersWithPrimaryTrue++;

        if (hasSecondary) {
          const secondary = edge.node.secondaryMeta;
          if (secondary && typeof secondary.value === "string") {
            const val = secondary.value.toLowerCase().trim();
            secondaryValues.set(val, (secondaryValues.get(val) || 0) + 1);
            if (val !== "" && val !== "no") {
              ordersWithBothTrue++;
            }
          }
        }
      }
    }
  }

  const primaryPct = totalOrders > 0
    ? ((ordersWithPrimaryTrue / totalOrders) * 100).toFixed(2)
    : "0.00";

  const crossPct = ordersWithPrimaryTrue > 0
    ? ((ordersWithBothTrue / ordersWithPrimaryTrue) * 100).toFixed(2)
    : "0.00";

  // Convert maps to sorted objects
  const breakdown: Record<string, number> = {};
  for (const [val, count] of [...secondaryValues.entries()].sort((a, b) => b[1] - a[1])) {
    breakdown[val] = count;
  }

  const totalBd: Record<string, number> = {};
  for (const [val, count] of [...totalSecondaryValues.entries()].sort((a, b) => b[1] - a[1])) {
    totalBd[val] = count;
  }

  return {
    totalOrders,
    ordersWithPrimaryTrue,
    ordersWithBothTrue,
    primaryPercentage: `${primaryPct}%`,
    crossPercentage: `${crossPct}%`,
    primaryField: `${ns}.${key}`,
    secondaryField: hasSecondary ? `${ns2}.${key2}` : "none",
    secondaryBreakdown: breakdown,
    totalBreakdown: totalBd,
    totalOwnBusiness,
    totalDontOwnBusiness,
  };
}
