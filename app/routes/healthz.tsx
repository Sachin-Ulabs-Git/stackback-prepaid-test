// healthz.tsx - Health check endpoint for ECS health checks

import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  // Basic health check - you can add more sophisticated checks here
  const health = {
    status: "healthy",
    timestamp: new Date().toISOString(),
    version: process.env.npm_package_version || "unknown",
    environment: process.env.NODE_ENV || "unknown",
  };

  // Optional: Add database connectivity check
  // try {
  //   await db.query('SELECT 1');
  //   health.database = "connected";
  // } catch (error) {
  //   health.database = "disconnected";
  //   health.status = "unhealthy";
  // }

  // Optional: Add Redis connectivity check
  // try {
  //   await redis.ping();
  //   health.redis = "connected";
  // } catch (error) {
  //   health.redis = "disconnected";
  //   health.status = "unhealthy";
  // }

  const statusCode = health.status === "healthy" ? 200 : 503;
  
  return json(health, { 
    status: statusCode,
    headers: {
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Pragma": "no-cache",
      "Expires": "0"
    }
  });
};