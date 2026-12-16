// Fixture server for e2e testing. MODE=healthy|broken node test/e2e-server.js <port>
const http = require("http");

const MODE = process.env.MODE || "healthy";
const port = Number(process.argv[2] || 4870);

const page = (title, extra = "") =>
  `<!doctype html><html><head><title>${title}</title>${extra}</head><body>${title}</body></html>`;

const healthy = {
  "/robots.txt": { body: "User-agent: *\nDisallow: /admin\n", type: "text/plain" },
  "/": {
    body: page(
      "Home",
      `<meta name="robots" content="index,follow">
       <link rel="canonical" href="http://localhost:${port}/">
       <script type="application/ld+json">{"@type":"Organization","name":"Acme"}</script>`
    ),
  },
  "/products/widget": {
    body: page(
      "Widget",
      `<link rel="canonical" href="http://localhost:${port}/products/widget">
       <link rel="alternate" hreflang="en" href="http://localhost:${port}/products/widget">
       <link rel="alternate" hreflang="de" href="http://localhost:${port}/de/products/widget">
       <script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer"}}</script>`
    ),
  },
  "/blog/launch": {
    body: page("Launch", `<link rel="canonical" href="http://localhost:${port}/blog/launch">`),
  },
  "/about": { body: page("About") },
};

const broken = {
  // Failure 1: robots.txt lockout
  "/robots.txt": { body: "User-agent: *\nDisallow: /\n", type: "text/plain" },
  // Failure 2: noindex leak via meta + structured data lost (Organization dropped)
  "/": {
    body: page(
      "Home",
      `<meta name="robots" content="noindex,nofollow">
       <link rel="canonical" href="http://localhost:${port}/">`
    ),
  },
  // Failure 3: canonical now points at the homepage (templating bug) + hreflang de dropped
  "/products/widget": {
    body: page(
      "Widget",
      `<link rel="canonical" href="http://localhost:${port}/">
       <link rel="alternate" hreflang="en" href="http://localhost:${port}/products/widget">
       <script type="application/ld+json">{"@type":"Product","offers":{"@type":"Offer"}}</script>`
    ),
  },
  // Failure 4: page now redirects (trailing-slash middleware bug)
  "/blog/launch": { redirect: "/blog/launch/" },
  "/blog/launch/": {
    body: page("Launch", `<link rel="canonical" href="http://localhost:${port}/blog/launch/">`),
  },
  // Failure 5: 200 -> 404 regression, plus noindex via header elsewhere
  "/about": { status: 404, body: "not found" },
};

const routes = MODE === "broken" ? broken : healthy;

http
  .createServer((req, res) => {
    const route = routes[req.url];
    if (!route) {
      res.writeHead(404);
      return res.end("nope");
    }
    if (route.redirect) {
      res.writeHead(308, { location: route.redirect });
      return res.end();
    }
    res.writeHead(route.status || 200, { "content-type": route.type || "text/html" });
    res.end(route.body);
  })
  .listen(port, () => console.log(`e2e fixture server (${MODE}) on :${port}`));
