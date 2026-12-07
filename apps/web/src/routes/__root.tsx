import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Link, Outlet } from "@tanstack/react-router";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
});

function Root() {
  return (
    <>
      <nav>
        <Link to="/">Home</Link> ·{" "}
        <Link to="/ticks" search={{ rate: 5 }}>
          Ticks
        </Link>
      </nav>
      <main>
        <Outlet />
      </main>
    </>
  );
}
