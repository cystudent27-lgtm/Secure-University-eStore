require("dotenv").config();
const http = require("http");
const app = require("./app");
const { attachOrderSocket } = require("./order-socket");
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "127.0.0.1";
const server = http.createServer(app);
attachOrderSocket(server);
server.listen(PORT, HOST, () => console.log(`Server running at http://${HOST}:${PORT}`));
