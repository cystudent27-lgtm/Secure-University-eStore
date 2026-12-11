
const http = require("http");

const HOST = "0.0.0.0";
const PORT = Number(process.env.PORT || 4000);

const server = http.createServer((req, res) => {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200);
    res.end(JSON.stringify({
      success: true,
      service: "estore-internal-service",
      status: "healthy"
    }));
    return;
  }

  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200);
    res.end(JSON.stringify({
      success: true,
      message: "Internal service is running."
    }));
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({
    success: false,
    message: "Not found"
  }));
});

server.listen(PORT, HOST, () => {
  console.log(`Internal service running on ${HOST}:${PORT}`);
});
