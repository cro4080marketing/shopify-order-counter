export interface Config {
  shopDomain: string;
  accessToken: string;
  clientId: string;
  clientSecret: string;
  apiVersion: string;
  metafieldNamespace: string;
  metafieldKey: string;
  secondaryNamespace?: string;
  secondaryKey?: string;
  dateFrom?: string;
  dateTo?: string;
}

export type BulkOperationStatus =
  | "CREATED"
  | "RUNNING"
  | "COMPLETED"
  | "CANCELING"
  | "CANCELED"
  | "FAILED"
  | "EXPIRED";

export interface BulkOperationResult {
  id: string;
  status: BulkOperationStatus;
  errorCode: string | null;
  objectCount: string;
  url: string | null;
}

export interface CountResult {
  totalOrders: number;
  ordersWithMetafieldTrue: number;
  percentage: string;
  metafieldChecked: string;
}
