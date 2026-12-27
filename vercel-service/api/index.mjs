import { handle } from "../lib/index.mjs";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const route = url.searchParams.get("route");
    if (route) {
      if (!/^(status|generate|murf\/(clone|status|voices|last)|fish\/(clone|status)|ttsai\/(voice|result))$/.test(route))
        return Response.json({ error: "Page not found." }, { status: 404 });
      url.pathname = "/api/" + route;
      url.searchParams.delete("route");
    }
    const options = { method: request.method, headers: request.headers };
    if (request.method !== "GET" && request.method !== "HEAD") {
      options.body = request.body;
      options.duplex = "half";
    }
    return handle(new Request(url, options), process.env);
  }
};
