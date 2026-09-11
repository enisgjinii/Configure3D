import type { HeadersFunction } from "react-router";
import {
  Outlet,
  useLoaderData,
  useNavigation,
  useRouteError,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import "../admin-resource.css";

export const loader = async () => {
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export const shouldRevalidate = () => false;

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const navigating = navigation.state !== "idle";
  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Studio</s-link>
        <s-link href="/app/products">Products</s-link>
        <s-link href="/app/models">Models</s-link>
        <s-link href="/app/materials">Materials</s-link>
        <s-link href="/app/configurations">Configurations</s-link>
        <s-link href="/app/activity">Activity</s-link>
        <s-link href="/app/health">Health</s-link>
        <s-link href="/app/performance">Performance</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>
      <div
        className={`c3d-route-progress${navigating ? " is-active" : ""}`}
        aria-hidden="true"
      >
        <span />
      </div>
      <div className="c3d-app-route" aria-busy={navigating}>
        <Outlet />
      </div>
    </AppProvider>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) =>
  boundary.headers(headersArgs);
