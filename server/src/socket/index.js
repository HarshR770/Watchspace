const jwt = require("jsonwebtoken");
const ChatMessage = require("../models/ChatMessage");
const User = require("../models/User");
const Title = require("../models/Title");
const WatchSpace = require("../models/WatchSpace");

function acknowledge(callback, result) {
  if (typeof callback === "function") callback(result);
}

function attachSocketHandlers(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token || !process.env.JWT_SECRET)
        return next(new Error("Authentication required."));
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.sub).select("_id name role");
      if (!user) return next(new Error("Account not found."));
      socket.user = user;
      next();
    } catch (_error) {
      next(new Error("Invalid or expired authentication token."));
    }
  });

  io.on("connection", (socket) => {
    console.log(`Socket connected for user ${socket.user.id}`);
    socket.join(`user:${socket.user.id}`);

    socket.on("room:join", async ({ watchSpaceId } = {}, callback) => {
      try {
        const space = await WatchSpace.findById(watchSpaceId);
        if (!space)
          return acknowledge(callback, {
            ok: false,
            error: "Watch Space not found.",
          });
        const member =
          space.hostUserId.equals(socket.user.id) ||
          space.participants.some((p) => p.userId.equals(socket.user.id));
        if (!member)
          return acknowledge(callback, {
            ok: false,
            error: "Join the Watch Space through the API first.",
          });
        socket.join(String(space.id));
        socket.emit("room.playback.update", {
          watchSpaceId: String(space.id),
          playback: space.playback,
        });
        socket
          .to(String(space.id))
          .emit("room.presence.update", {
            participantId: socket.user.id,
            action: "joined",
          });
        acknowledge(callback, {
          ok: true,
          watchSpaceId: String(space.id),
          playback: space.playback,
          mediaMode: space.mediaMode,
          youtubeVideoId: space.youtubeVideoId,
        });
      } catch (_error) {
        acknowledge(callback, {
          ok: false,
          error: "Could not join Watch Space.",
        });
      }
    });

    socket.on("room.playback.update", async (payload = {}, callback) => {
      try {
        const { watchSpaceId, state, positionSeconds } = payload;
        const position = Number(positionSeconds);
        if (
          !["playing", "paused", "seeking", "buffering"].includes(state) ||
          !Number.isFinite(position) ||
          position < 0
        ) {
          return acknowledge(callback, {
            ok: false,
            error: "Invalid playback state or position.",
          });
        }
        const space = await WatchSpace.findById(watchSpaceId);
        if (!space)
          return acknowledge(callback, {
            ok: false,
            error: "Watch Space not found.",
          });
        if (!space.hostUserId.equals(socket.user.id))
          return acknowledge(callback, {
            ok: false,
            error: "Only the host can control playback.",
          });
        if (!socket.rooms.has(String(space.id)))
          return acknowledge(callback, {
            ok: false,
            error: "Join the room socket first.",
          });
        space.playback = {
          state,
          positionSeconds: position,
          updatedAt: new Date(),
        };
        await space.save();
        const event = {
          watchSpaceId: String(space.id),
          playback: space.playback,
          issuedBy: socket.user.id,
        };
        io.to(String(space.id)).emit("room.playback.update", event);
        acknowledge(callback, { ok: true });
      } catch (_error) {
        acknowledge(callback, {
          ok: false,
          error: "Could not update playback.",
        });
      }
    });

    socket.on("room.media.update", async (payload = {}, callback) => {
      try {
        const { watchSpaceId, mediaMode, youtubeVideoId = "" } = payload;
        const videoId =
          typeof youtubeVideoId === "string" ? youtubeVideoId.trim() : "";
        if (
          !["youtube", "netflix", "file"].includes(mediaMode) ||
          (mediaMode === "youtube" &&
            videoId &&
            !/^[A-Za-z0-9_-]{11}$/.test(videoId)) ||
          (mediaMode !== "youtube" && videoId)
        ) {
          return acknowledge(callback, {
            ok: false,
            error: "Choose a supported room video mode.",
          });
        }

        const space = await WatchSpace.findById(watchSpaceId);
        if (!space)
          return acknowledge(callback, {
            ok: false,
            error: "Watch Space not found.",
          });
        if (!space.hostUserId.equals(socket.user.id))
          return acknowledge(callback, {
            ok: false,
            error: "Only the host can change the room video.",
          });
        if (!socket.rooms.has(String(space.id)))
          return acknowledge(callback, {
            ok: false,
            error: "Join the room before changing its video.",
          });
        if (mediaMode === "file") {
          const title = await Title.findById(space.titleId).select(
            "videoAssetUrl",
          );
          if (!title?.videoAssetUrl)
            return acknowledge(callback, {
              ok: false,
              error: "This title has no local video asset.",
            });
        }

        space.mediaMode = mediaMode;
        space.youtubeVideoId = mediaMode === "youtube" ? videoId : "";
        space.playback = {
          state: "paused",
          positionSeconds: 0,
          updatedAt: new Date(),
        };
        await space.save();

        io.to(String(space.id)).emit("room.media.update", {
          watchSpaceId: String(space.id),
          mediaMode: space.mediaMode,
          youtubeVideoId: space.youtubeVideoId,
          changedBy: socket.user.id,
        });
        io.to(String(space.id)).emit("room.playback.update", {
          watchSpaceId: String(space.id),
          playback: space.playback,
          issuedBy: socket.user.id,
        });
        acknowledge(callback, { ok: true });
      } catch (_error) {
        acknowledge(callback, {
          ok: false,
          error: "Could not change the room video.",
        });
      }
    });

    socket.on("room.chat.message", async (payload = {}, callback) => {
      try {
        const { watchSpaceId, body, tsSeconds = 0 } = payload;
        const text = typeof body === "string" ? body.trim() : "";
        if (
          !text ||
          text.length > 1000 ||
          !Number.isFinite(Number(tsSeconds)) ||
          Number(tsSeconds) < 0
        ) {
          return acknowledge(callback, {
            ok: false,
            error: "Message must be 1–1000 characters with a valid timestamp.",
          });
        }
        const space = await WatchSpace.findById(watchSpaceId);
        if (!space)
          return acknowledge(callback, {
            ok: false,
            error: "Watch Space not found.",
          });
        const member =
          space.hostUserId.equals(socket.user.id) ||
          space.participants.some((p) => p.userId.equals(socket.user.id));
        if (!member || !socket.rooms.has(String(space.id)))
          return acknowledge(callback, {
            ok: false,
            error: "Join the room before chatting.",
          });
        const message = await ChatMessage.create({
          watchSpaceId: space.id,
          userId: socket.user.id,
          body: text,
          tsSeconds: Number(tsSeconds),
        });
        const event = {
          messageId: message.id,
          userId: socket.user.id,
          name: socket.user.name,
          body: message.body,
          tsSeconds: message.tsSeconds,
          createdAt: message.createdAt,
        };
        io.to(String(space.id)).emit("room.chat.message", event);
        acknowledge(callback, { ok: true, message: event });
      } catch (_error) {
        acknowledge(callback, { ok: false, error: "Could not send message." });
      }
    });

    socket.on("disconnect", () =>
      console.log(`Socket disconnected for user ${socket.user.id}`),
    );
  });
}

module.exports = { attachSocketHandlers };
