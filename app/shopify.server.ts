import "@shopify/shopify-app-react-router/adapters/node";
import { setAbstractFetchFunc } from "@shopify/shopify-api/runtime";
import {
  ApiVersion,
  AppDistribution,
  BillingInterval,
  BillingReplacementBehavior,
  shopifyApp,
} from "@shopify/shopify-app-react-router/server";
import prisma from "./db.server";
import { withAdminAuthDeadline } from "./lib/admin-auth-deadline.server";
import { createTimedShopifyFetch } from "./lib/shopify-http.server";
import { FastPrismaSessionStorage } from "./lib/fast-prisma-session-storage.server";
import { PLAN_GROWTH, PLAN_SCALE, PLAN_STARTER } from "./saas/plans";

setAbstractFetchFunc(createTimedShopifyFetch());

const shopify = shopifyApp({
  apiKey: process.env.SHOPIFY_API_KEY,
  apiSecretKey: process.env.SHOPIFY_API_SECRET || "",
  apiVersion: ApiVersion.July26,
  scopes: process.env.SCOPES?.split(","),
  appUrl: process.env.SHOPIFY_APP_URL || "",
  authPathPrefix: "/auth",
  sessionStorage: new FastPrismaSessionStorage(prisma),
  distribution: AppDistribution.AppStore,
  billing: {
    [PLAN_STARTER]: {
      trialDays: 7,
      replacementBehavior: BillingReplacementBehavior.Standard,
      lineItems: [
        {
          amount: 49,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [PLAN_GROWTH]: {
      trialDays: 7,
      replacementBehavior: BillingReplacementBehavior.Standard,
      lineItems: [
        {
          amount: 99,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
    [PLAN_SCALE]: {
      trialDays: 7,
      replacementBehavior: BillingReplacementBehavior.Standard,
      lineItems: [
        {
          amount: 299,
          currencyCode: "USD",
          interval: BillingInterval.Every30Days,
        },
      ],
    },
  },
  future: {
    expiringOfflineAccessTokens: true,
  },
  ...(process.env.SHOP_CUSTOM_DOMAIN
    ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
    : {}),
});

export default shopify;
export const apiVersion = ApiVersion.July26;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
const rawAuthenticate = shopify.authenticate;
const boundedAdminAuthenticate: typeof rawAuthenticate.admin = (request) =>
  withAdminAuthDeadline(rawAuthenticate.admin(request));

export const authenticate = {
  ...rawAuthenticate,
  admin: boundedAdminAuthenticate,
};
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
