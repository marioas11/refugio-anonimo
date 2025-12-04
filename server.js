const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
  },
});

// Servir estáticos
app.use(express.static(path.join(__dirname, "public")));

// ======== CHAT 1 A 1 ========

const sessions = new Map(); // socketId -> { alias, mode, roomId }
let waitingQueue = []; // socket.id esperando pareja

function findPartner(socketId) {
  const idx = waitingQueue.findIndex((id) => id !== socketId);
  if (idx === -1) return null;
  const partnerId = waitingQueue[idx];
  waitingQueue.splice(idx, 1);
  return partnerId;
}

function createRoom(socketA, socketB) {
  const roomId = `room-${socketA.id}-${socketB.id}`;
  socketA.join(roomId);
  socketB.join(roomId);

  const sA = sessions.get(socketA.id);
  const sB = sessions.get(socketB.id);
  if (!sA || !sB) return;

  sA.roomId = roomId;
  sB.roomId = roomId;

  socketA.emit("match:found", {
    roomId,
    partnerAlias: sB.alias,
    partnerMode: sB.mode,
  });

  socketB.emit("match:found", {
    roomId,
    partnerAlias: sA.alias,
    partnerMode: sA.mode,
  });
}

// ======== MURO DE DESAHOGOS EFÍMERO ========
// { id, text, alias, emotion, reactions, clientId, createdAt }

let wallPosts = [];
const WALL_TTL_MS = 24 * 60 * 60 * 1000; // 24h

function cleanExpiredPosts() {
  const now = Date.now();
  wallPosts = wallPosts.filter((post) => now - post.createdAt < WALL_TTL_MS);
}

// Mapa de clientId (navegador) -> socket.id actual
const wallClients = new Map();

// ================= SOCKET.IO =================

io.on("connection", (socket) => {
  console.log("Nuevo cliente conectado:", socket.id);

  // ---- REGISTRO CLIENTE DEL MURO ----
  socket.on("wall:registerClient", (clientId) => {
    if (!clientId) return;
    wallClients.set(clientId, socket.id);
  });

  // ---- CHAT 1 A 1 BÁSICO ----

  socket.on("session:init", ({ alias, mode }) => {
    sessions.set(socket.id, {
      alias: alias || "Anónimo",
      mode: mode || "hablar",
      roomId: null,
    });

    waitingQueue = waitingQueue.filter((id) => id !== socket.id);
    waitingQueue.push(socket.id);

    const partnerId = findPartner(socket.id);
    if (partnerId) {
      const partnerSocket = io.sockets.sockets.get(partnerId);
      if (partnerSocket) {
        createRoom(socket, partnerSocket);
      }
    }
  });

  socket.on("chat:message", ({ text }) => {
    const session = sessions.get(socket.id);
    if (!session || !session.roomId) return;
    const now = Date.now();
    const alias = session.alias || "Anónimo";

    socket.emit("chat:message", {
      text,
      fromSelf: true,
      fromAlias: alias,
      createdAt: now,
    });

    socket.to(session.roomId).emit("chat:message", {
      text,
      fromSelf: false,
      fromAlias: alias,
      createdAt: now,
    });
  });

  socket.on("chat:typing", () => {
    const session = sessions.get(socket.id);
    if (!session || !session.roomId) return;
    socket.to(session.roomId).emit("chat:typing");
  });

  socket.on("chat:leave", () => {
    const session = sessions.get(socket.id);
    if (!session) return;

    const roomId = session.roomId;
    if (roomId) {
      const room = io.sockets.adapter.rooms.get(roomId);
      if (room) {
        for (const id of room) {
          const s = sessions.get(id);
          if (s) {
            s.roomId = null;
          }
          const sock = io.sockets.sockets.get(id);
          if (sock) {
            sock.leave(roomId);
            if (id !== socket.id) {
              sock.emit("chat:system", {
                text: "La otra persona ha salido de la sesión. Puedes buscar a alguien nuevo.",
                createdAt: Date.now(),
              });
            }
          }
        }
      }
    }

    waitingQueue = waitingQueue.filter((id) => id !== socket.id);
    waitingQueue.push(socket.id);
    session.roomId = null;

    const partnerId = findPartner(socket.id);
    if (partnerId) {
      const partnerSocket = io.sockets.sockets.get(partnerId);
      if (partnerSocket) {
        createRoom(socket, partnerSocket);
      }
    }
  });

  // ---- MURO: POSTS, REACCIONES Y CHAT DESDE EL MURO ----

  socket.on("wall:getAll", () => {
    cleanExpiredPosts();
    socket.emit("wall:init", wallPosts);
  });

  socket.on("wall:newPost", ({ text, alias, emotion, clientId }) => {
    const trimmed = (text || "").trim();
    if (!trimmed) return;
    cleanExpiredPosts();

    const safeEmotion = (emotion || "").toString().trim();
    const now = Date.now();

    const post = {
      id: "post-" + now + "-" + Math.floor(Math.random() * 1e6),
      text: trimmed,
      alias: alias || "Anónimo",
      emotion: safeEmotion || "",
      reactions: {
        heart: 0,
        hug: 0,
        strength: 0,
      },
      clientId: clientId || null,
      createdAt: now,
    };

    wallPosts.push(post);
    io.emit("wall:newPost", post);
  });

  socket.on("wall:react", ({ postId, type }) => {
    cleanExpiredPosts();
    const post = wallPosts.find((p) => p.id === postId);
    if (!post || !post.reactions) return;
    if (!["heart", "hug", "strength"].includes(type)) return;

    post.reactions[type] = (post.reactions[type] || 0) + 1;

    io.emit("wall:updateReactions", {
      id: post.id,
      reactions: post.reactions,
      type,
    });
  });

  // Petición de chat a partir de un desahogo
  socket.on("wall:requestChat", ({ postId }) => {
    cleanExpiredPosts();
    const post = wallPosts.find((p) => p.id === postId);
    if (!post) {
      socket.emit("wall:chatError", { reason: "postNotFound" });
      return;
    }
    if (!post.clientId) {
      socket.emit("wall:chatError", { reason: "authorUnavailable" });
      return;
    }

    const targetSocketId = wallClients.get(post.clientId);
    if (!targetSocketId) {
      socket.emit("wall:chatError", { reason: "authorOffline" });
      return;
    }

    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (!targetSocket) {
      socket.emit("wall:chatError", { reason: "authorOffline" });
      return;
    }

    const requesterSession = sessions.get(socket.id);
    const requesterAlias = requesterSession?.alias || "Alguien del muro";

    // Enviar invitación al autor del post
    targetSocket.emit("wall:chatInvitation", {
      postId,
      postText: post.text,
      fromAlias: requesterAlias,
      requesterSocketId: socket.id,
    });

    // Aviso al que pide chat
    socket.emit("wall:chatRequestSent", { postId });
  });

  // Autor acepta el chat
  socket.on("wall:acceptChat", ({ postId, requesterSocketId, alias, mode }) => {
    const requesterSocket = io.sockets.sockets.get(requesterSocketId);
    if (!requesterSocket) {
      socket.emit("wall:chatError", { reason: "requesterDisconnected" });
      return;
    }

    // Asegurar sesiones para ambos
    if (!sessions.get(socket.id)) {
      sessions.set(socket.id, {
        alias: alias || "Anónimo",
        mode: mode || "ambos",
        roomId: null,
      });
    }
    if (!sessions.get(requesterSocket.id)) {
      sessions.set(requesterSocket.id, {
        alias: (sessions.get(requesterSocket.id)?.alias) || "Anónimo",
        mode: (sessions.get(requesterSocket.id)?.mode) || "ambos",
        roomId: null,
      });
    }

    // Quitar de la cola por si acaso
    waitingQueue = waitingQueue.filter(
      (id) => id !== socket.id && id !== requesterSocket.id
    );

    // Crear sala directa
    createRoom(socket, requesterSocket);

    const now = Date.now();
    socket.emit("chat:system", {
      text: "Has iniciado un chat sobre tu desahogo.",
      createdAt: now,
    });
    requesterSocket.emit("chat:system", {
      text: "La otra persona ha aceptado hablar contigo sobre su desahogo.",
      createdAt: now,
    });
  });

  // Autor rechaza el chat
  socket.on("wall:rejectChat", ({ requesterSocketId }) => {
    const requesterSocket = io.sockets.sockets.get(requesterSocketId);
    if (requesterSocket) {
      requesterSocket.emit("wall:chatRejected", {});
    }
  });

  // ---- DESCONEXIÓN ----
  socket.on("disconnect", () => {
    console.log("Cliente desconectado:", socket.id);

    waitingQueue = waitingQueue.filter((id) => id !== socket.id);

    const session = sessions.get(socket.id);
    if (session && session.roomId) {
      const roomId = session.roomId;
      const room = io.sockets.adapter.rooms.get(roomId);

      if (room) {
        for (const id of room) {
          if (id === socket.id) continue;
          const s = sessions.get(id);
          if (s) {
            s.roomId = null;
          }
          const sock = io.sockets.sockets.get(id);
          if (sock) {
            sock.leave(roomId);
            sock.emit("chat:system", {
              text: "La otra persona ha salido de la sesión.",
              createdAt: Date.now(),
            });
          }
        }
      }
    }

    sessions.delete(socket.id);

    // Limpiar registros de wallClients que apunten a este socket
    for (const [cid, sid] of wallClients.entries()) {
      if (sid === socket.id) {
        wallClients.delete(cid);
      }
    }
  });
});

// ================= ARRANQUE SERVIDOR =================

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

server.listen(PORT, HOST, () => {
  console.log(`Servidor escuchando en http://${HOST}:${PORT}`);
});
