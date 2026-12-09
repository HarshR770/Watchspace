const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);
require("dotenv").config();

const cors = require("cors");
const express = require("express");
const http = require("http");
const mongoose = require("mongoose");
const { Server } = require("socket.io");
const { connectDatabase } = require("./config/db");
const { attachSocketHandlers } = require("./socket");
const authRoutes = require("./routes/auth.routes");
const titleRoutes = require("./routes/title.routes");
const watchSpaceRoutes = require("./routes/watchSpace.routes");
const interactionRoutes = require("./routes/interaction.routes");
const recommendationRoutes = require("./routes/recommendation.routes");
const variationRoutes = require("./routes/variation.routes");
const analyticsRoutes = require("./routes/analytics.routes");
const friendRoutes = require("./routes/friend.routes");
const roomInviteRoutes = require("./routes/roomInvite.routes");

const app = express();
const httpServer = http.createServer(app);
const port = Number(process.env.PORT) || 5000;
const allowedOrigin = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const allowedOrigins = new Set([
  allowedOrigin,
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);
const corsOptions = {
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(
      new Error("This browser origin is not allowed by the API."),
    );
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.use(express.json({ limit: "1mb" }));

const io = new Server(httpServer, {
  cors: corsOptions,
});

app.get("/api/health", (_req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? "ok" : "degraded",
    service: "netflix-watchspace-api",
    database: databaseConnected ? "connected" : "disconnected",
  });
});

app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/titles", titleRoutes);
app.use("/api/v1/watch-spaces", watchSpaceRoutes);
app.use("/api/v1/interactions", interactionRoutes);
app.use("/api/v1/recommendations", recommendationRoutes);
app.use("/api/v1/watch-spaces", variationRoutes);
app.use("/api/v1/watch-spaces", analyticsRoutes);
app.use("/api/v1/watch-spaces", roomInviteRoutes);
app.use("/api/v1/friends", friendRoutes);
app.set("io", io);

app.use((_req, res) => res.status(404).json({ error: "Route not found." }));
app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.status || 500).json({
    error: error.status ? error.message : "Internal server error.",
  });
});

attachSocketHandlers(io);

async function start() {
  try {
    await connectDatabase();
    httpServer.listen(port, () => {
      console.log(`API:         http://localhost:${port}`);
      console.log(`Health:      http://localhost:${port}/api/health`);
    });
  } catch (error) {
    console.error("Could not start the API:", error.message);
    process.exitCode = 1;
  }
}

async function shutdown() {
  httpServer.close(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start();
