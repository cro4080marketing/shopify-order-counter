import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import type { CountResult } from "./types.js";

export async function downloadAndCount(
  url: string,
  namespace: string,
  key: string
): Promise<CountResult> {
  const response = await fetch(url);

  if (!response.ok || !response.body) {
    throw new Error(`Failed to download JSONL: ${response.status}`);
  }

  const nodeStream = Readable.fromWeb(response.body as any);
  const rl = createInterface({ input: nodeStream });

  let totalOrders = 0;
  const ordersWithTrueMetafield = new Set<string>();

  for await (const line of rl) {
    if (!line.trim()) continue;

    const obj = JSON.parse(line);

    if (!obj.__parentId) {
      // Top-level object = an order
      totalOrders++;
    } else {
      // Child object = a metafield
      if (
        obj.namespace === namespace &&
        obj.key === key &&
        typeof obj.value === "string" &&
        obj.value.toLowerCase() === "true"
      ) {
        ordersWithTrueMetafield.add(obj.__parentId);
      }
    }
  }

  const count = ordersWithTrueMetafield.size;
  const pct =
    totalOrders > 0 ? ((count / totalOrders) * 100).toFixed(2) : "0.00";

  return {
    totalOrders,
    ordersWithMetafieldTrue: count,
    percentage: `${pct}%`,
    metafieldChecked: `${namespace}.${key}`,
  };
}
