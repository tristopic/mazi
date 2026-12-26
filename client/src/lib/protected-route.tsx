import type { ComponentType } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Redirect, Route } from "wouter";
import { signInPath } from "@/lib/auth-return";
import { LogoLoader } from "@/components/brand/LogoLoader";

// DEMO MODE: Set to true to bypass auth for all pages
const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === "true";

// Read when it is drawn: `path` is the pattern of the route («/proposals/:id»), not the page someone asked for.
const ToSignIn = () => <Redirect to={signInPath(window.location)} />;

export function ProtectedRoute({
  path,
  component: Component,
}: {
  path: string;
  component: ComponentType;
}) {
  const { user, isLoading } = useAuth();

  if (DEMO_MODE) {
    // Bypass auth in demo mode
    return <Route path={path} component={Component as ComponentType<any>} />;
  }

  if (isLoading) {
    return (
      <Route path={path}>
        <div className="flex items-center justify-center min-h-screen">
          <LogoLoader className="h-12 w-auto text-kyanos" />
        </div>
      </Route>
    );
  }

  if (!user) {
    return (
      <Route path={path}>
        <ToSignIn />
      </Route>
    );
  }

  return <Route path={path} component={Component as ComponentType<any>} />;
}
