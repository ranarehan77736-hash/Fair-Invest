const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");

const env = require("../config/env");
const db = require("../db/knex");
const { insertReturningId } = require("../utils/dbHelpers");

function canAccessRoom(room, user) {
  if (!room || !user) return false;
  if (user.role === "admin") return true;
  return Number(room.user_id) === Number(user.id);
}

function initializeSocket(server) {
  const io = new Server(server, {
    cors: {
      origin(origin, callback) {
        if (!origin || env.isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Not allowed by socket CORS: ${origin}`));
      },
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers.authorization?.replace("Bearer ", "");
    if (!token) return next(new Error("Unauthorized"));
    try {
      const payload = jwt.verify(token, env.jwtAccessSecret);
      const user = await db("users")
        .where({ id: payload.id })
        .select("id", "is_blocked as isBlocked")
        .first();
      if (!user) return next(new Error("Unauthorized"));
      if (user.isBlocked) return next(new Error("Account is blocked"));
      socket.user = payload;
      return next();
    } catch (_error) {
      return next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    socket.on("chat:join", async ({ roomKey } = {}) => {
      try {
        if (!roomKey) return;
        const room = await db("chat_rooms").where({ room_key: roomKey }).first();
        if (room && canAccessRoom(room, socket.user)) {
          socket.join(roomKey);
        }
      } catch (_error) {
        // ignore transient join errors
      }
    });

    socket.on("chat:message", async ({ roomKey, content } = {}) => {
      try {
        const trimmed = String(content || "").trim();
        if (!roomKey || !trimmed) return;
        const room = await db("chat_rooms").where({ room_key: roomKey }).first();
        if (!room || !canAccessRoom(room, socket.user)) return;
        if (room.status === "closed" && socket.user.role !== "admin") return;

        const id = await insertReturningId(db, "chat_messages", {
          room_id: room.id,
          sender_id: socket.user.id,
          sender_role: socket.user.role === "admin" ? "admin" : "user",
          content: trimmed,
        });
        await db("chat_rooms")
          .where({ id: room.id })
          .update({
            updated_at: db.fn.now(),
            ...(socket.user.role === "admin" ? { admin_last_read_at: db.fn.now() } : {}),
          });
        const saved = await db("chat_messages")
          .where({ id })
          .select(
            "id",
            "content",
            "sender_role as senderRole",
            "sender_id as senderId",
            "created_at as createdAt",
          )
          .first();
        io.to(roomKey).emit("chat:new-message", saved);
      } catch (_error) {
        // ignore transient message errors
      }
    });
  });

  return io;
}

module.exports = { initializeSocket };
