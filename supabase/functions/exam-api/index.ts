import { authRoute } from "./auth.ts";
import { adminRoute } from "./admin.ts";
import { ApiError, authenticate } from "./core.ts";
import { studentRoute } from "./student.ts";
import { teacherRoute } from "./teacher.ts";

Deno.serve(async (request) => {
  try {
    const route = new URL(request.url).pathname.replace(/^\/(?:functions\/v1\/)?exam-api(?=\/|$)/, "");
    if (route === "/health" && request.method === "GET") return Response.json({ status: "ok" });
    const match = /^\/api\/auth\/(login|register|me|password)$/.exec(route);
    if (match) {
      const response = await authRoute(request, match[1]);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    const admin = /^\/api\/admin\/users(?:\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})(?:\/(disable|reset-password))?)?$/i.exec(route);
    if (admin) {
      const response = await adminRoute(request, await authenticate(request), admin[1], admin[2]);
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (route.startsWith("/api/student/")) {
      const response = await studentRoute(request, await authenticate(request), route.slice("/api/student/".length).split("/"));
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    if (route.startsWith("/api/teacher/")) {
      const response = await teacherRoute(request, await authenticate(request), route.slice("/api/teacher/".length).split("/"));
      response.headers.set("Cache-Control", "no-store");
      return response;
    }
    throw new ApiError(404, "NOT_FOUND", "Page not found.");
  } catch (error) {
    if (error instanceof ApiError) {
      return Response.json(
        { code: error.code, message: error.message, fieldErrors: error.fieldErrors },
        { status: error.status, headers: { "Cache-Control": "no-store" } },
      );
    }
    console.error("Exam API request failed", error instanceof Error ? error.name : typeof error);
    return Response.json({ code: "INTERNAL_ERROR", message: "Could not complete the request." }, { status: 500 });
  }
});
