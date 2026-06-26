import { createCookieSessionStorage } from "@remix-run/node";

// Session cookie for internal team members accessing /admin/* routes.
// Deliberately separate from the customer __customer_session cookie.
const { getSession, commitSession, destroySession } = createCookieSessionStorage({
  cookie: {
    name: "__admin_session",
    httpOnly: true,
    maxAge: 60 * 60 * 24, // 24 hours
    path: "/",
    sameSite: "lax",
    secrets: [process.env.SESSION_SECRET || "change-this-in-production"],
    secure: process.env.NODE_ENV === "production",
  },
});

export { getSession, commitSession, destroySession };
