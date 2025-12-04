// =============== ESTADO GENERAL ===============

let currentScreen = "intro";
let mode = null; // "hablar" | "escuchar" | "ambos"
let alias = "";
let isMatched = false;
let partnerAlias = null;
let chatInitialized = false;

const MAX_MESSAGE_LENGTH = 500;
let typingTimeout = null;

// Estado del muro
let wallPostsCache = [];
let currentWallFilter = "all";
let wallSortMode = "recent"; // "recent" | "support"
let showOnlyMyPosts = false;

// ID anónimo para identificar tus propios desahogos (solo en esta pestaña)
const wallClientId =
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "client-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);

// Socket.io
const socket = io();

// Registrar clientId del muro en el servidor cuando se conecta el socket
socket.on("connect", () => {
  socket.emit("wall:registerClient", wallClientId);
});

// =============== REFERENCIAS DOM ===============

// Pantallas
const screenIntro = document.getElementById("screenIntro");
const screenChat = document.getElementById("screenChat");
const screenWall = document.getElementById("screenWall");

// Layout / móvil
const layoutSide = document.getElementById("layoutSide");
const mobileConfigBtn = document.getElementById("mobileConfigBtn");
const mobileSideClose = document.getElementById("mobileSideClose");

// Lado izquierdo (config)
const aliasInput = document.getElementById("aliasInput");
const modeCards = document.querySelectorAll(".mode-card");

const startChatBtn = document.getElementById("startChatBtn");
const startWallBtn = document.getElementById("startWallBtn");
const panicBtn = document.getElementById("panicBtn");

// Tabs superiores
const tabIntro = document.getElementById("tabIntro");
const tabChat = document.getElementById("tabChat");
const tabWall = document.getElementById("tabWall");
const introToChatBtn = document.getElementById("introToChatBtn");
const introToWallBtn = document.getElementById("introToWallBtn");

// Chat
const endSessionBtn = document.getElementById("endSessionBtn");
const newPartnerBtn = document.getElementById("newPartnerBtn");

const chatBody = document.getElementById("chatBody");
const messageInput = document.getElementById("messageInput");
const sendBtn = document.getElementById("sendBtn");
const chatStatusText = document.getElementById("chatStatusText");
const statusDot = document.getElementById("statusDot");
const chatPartnerInfo = document.getElementById("chatPartnerInfo");

const charCounter = document.getElementById("charCounter");
const clearChatBtn = document.getElementById("clearChatBtn");
const quickReplies = document.getElementById("quickReplies");
const typingIndicator = document.getElementById("typingIndicator");

// Muro
const wallBody = document.getElementById("wallBody");
const wallTextInput = document.getElementById("wallTextInput");
const wallPostBtn = document.getElementById("wallPostBtn");
const wallEmotionSelect = document.getElementById("wallEmotionSelect");
const wallFilterButtons = document.querySelectorAll(".wall-filter-btn");
const wallSortButtons = document.querySelectorAll(".wall-sort-btn");
const wallMyPostsBtn = document.getElementById("wallMyPostsBtn");

// Toasts
const toastContainer = document.getElementById("toastContainer");

// =============== LAYOUT MÓVIL (ABRIR/CERRAR AJUSTES) ===============

function openMobileSide() {
  if (!layoutSide) return;
  layoutSide.classList.add("mobile-open");
}

function closeMobileSide() {
  if (!layoutSide) return;
  layoutSide.classList.remove("mobile-open");
}

if (mobileConfigBtn) {
  mobileConfigBtn.addEventListener("click", () => {
    openMobileSide();
  });
}

if (mobileSideClose) {
  mobileSideClose.addEventListener("click", () => {
    closeMobileSide();
  });
}

// Cerrar panel de ajustes cuando arranco chat o muro en móvil
function maybeCloseSideOnMobile() {
  if (window.innerWidth <= 900) {
    closeMobileSide();
  }
}

// =============== NAVEGACIÓN ENTRE PANTALLAS ===============

function setActiveTab(tabButton) {
  [tabIntro, tabChat, tabWall].forEach((btn) => btn.classList.remove("active"));
  tabButton.classList.add("active");
}

function switchScreen(next) {
  currentScreen = next;

  screenIntro.classList.remove("screen-active");
  screenChat.classList.remove("screen-active");
  screenWall.classList.remove("screen-active");

  if (next === "intro") {
    screenIntro.classList.add("screen-active");
    setActiveTab(tabIntro);
  } else if (next === "chat") {
    screenChat.classList.add("screen-active");
    setActiveTab(tabChat);
  } else if (next === "wall") {
    screenWall.classList.add("screen-active");
    setActiveTab(tabWall);
  }
}

// Tabs superiores
tabIntro.addEventListener("click", () => switchScreen("intro"));
tabChat.addEventListener("click", () => {
  ensureSessionAliasAndMode();
  initChatSession();
  switchScreen("chat");
});
tabWall.addEventListener("click", () => {
  ensureSessionAliasAndMode(false);
  requestWallPosts();
  switchScreen("wall");
});

// Botones desde la pantalla de inicio
introToChatBtn.addEventListener("click", () => {
  ensureSessionAliasAndMode();
  initChatSession();
  switchScreen("chat");
});
introToWallBtn.addEventListener("click", () => {
  ensureSessionAliasAndMode(false);
  requestWallPosts();
  switchScreen("wall");
});

// Botones del panel izquierdo
startChatBtn.addEventListener("click", () => {
  ensureSessionAliasAndMode();
  initChatSession();
  switchScreen("chat");
  maybeCloseSideOnMobile();
});

startWallBtn.addEventListener("click", () => {
  ensureSessionAliasAndMode(false);
  requestWallPosts();
  switchScreen("wall");
  maybeCloseSideOnMobile();
});

// =============== ALIAS Y MODO ===============

modeCards.forEach((card) => {
  card.addEventListener("click", () => {
    modeCards.forEach((c) => c.classList.remove("active"));
    card.classList.add("active");
    mode = card.dataset.mode;
    updateStatusText();
  });
});

function randomAlias() {
  const options = ["Luciérnaga", "Eco", "Neblina", "Mirlo", "Cometa", "Aurora"];
  return options[Math.floor(Math.random() * options.length)];
}

function ensureSessionAliasAndMode(requireMode = true) {
  alias = aliasInput.value.trim() || alias || randomAlias();
  aliasInput.value = alias;
  if (requireMode && !mode) {
    mode = "hablar";
    modeCards[0]?.classList.add("active");
  }
  updateStatusText();
}

function updateStatusText(extra) {
  if (!chatStatusText) return;
  const aliasSafe = alias || "Tú";
  let modeText = "";
  switch (mode) {
    case "hablar":
      modeText = "Necesitas hablar.";
      if (quickReplies) quickReplies.style.display = "none";
      break;
    case "escuchar":
      modeText = "Quieres escuchar a alguien.";
      if (quickReplies) quickReplies.style.display = "flex";
      break;
    case "ambos":
      modeText = "Listo para hablar y escuchar.";
      if (quickReplies) quickReplies.style.display = "flex";
      break;
    default:
      modeText = "Sesión anónima lista. Elige cómo te sientes hoy.";
      if (quickReplies) quickReplies.style.display = "none";
  }
  chatStatusText.textContent =
    aliasSafe + ": " + modeText + (extra ? " " + extra : "");
}

// Estado visual del chat
function setChatState(state) {
  if (!statusDot || !chatPartnerInfo) return;
  statusDot.classList.remove("waiting", "disconnected");

  if (state === "waiting") {
    statusDot.classList.add("waiting");
    updateStatusText("Buscando a alguien que encaje contigo...");
    const label = chatPartnerInfo.querySelector(".chat-partner-label");
    if (label) label.textContent = "Buscando a alguien...";
  } else if (state === "matched") {
    updateStatusText("Emparejamiento completado.");
    const label = chatPartnerInfo.querySelector(".chat-partner-label");
    if (label) {
      label.textContent = partnerAlias
        ? `Conectado con: ${partnerAlias}`
        : "Conectado con otra persona anónima";
    }
  } else if (state === "alone") {
    statusDot.classList.add("disconnected");
    updateStatusText("La otra persona ha salido.");
    const label = chatPartnerInfo.querySelector(".chat-partner-label");
    if (label) {
      label.textContent =
        "Estás solo en esta sesión. Puedes buscar a otra persona.";
    }
  }
}

// =============== CHAT 1 A 1 ===============

function initChatSession() {
  if (!chatInitialized) {
    chatInitialized = true;
    clearChat();
    addSystemMessage(
      "Preparando tu espacio seguro... te emparejaremos con otra persona anónima en cuanto sea posible."
    );
    ensureSessionAliasAndMode();
    setChatState("waiting");
    socket.emit("session:init", { alias, mode });
  } else {
    if (!isMatched) {
      setChatState("waiting");
      socket.emit("session:init", { alias, mode });
    }
  }
}

function clearChat() {
  if (!chatBody) return;
  chatBody.innerHTML = "";
}

function addMessage(text, type, createdAt, fromAlias) {
  if (!text || !chatBody) return;
  const row = document.createElement("div");
  row.classList.add("message-row");
  if (type === "self") row.classList.add("self");

  const bubble = document.createElement("div");
  bubble.classList.add("message-bubble");
  bubble.textContent = text;

  const meta = document.createElement("div");
  meta.classList.add("message-meta");
  const date = createdAt ? new Date(createdAt) : new Date();
  const timeString =
    date.getHours().toString().padStart(2, "0") +
    ":" +
    date.getMinutes().toString().padStart(2, "0");
  const label =
    type === "system" ? "Sistema" : fromAlias || (type === "self" ? alias : "Alguien");
  meta.textContent = label + " · " + timeString;

  bubble.appendChild(meta);
  row.appendChild(bubble);
  chatBody.appendChild(row);
  chatBody.scrollTop = chatBody.scrollHeight;
}

function addSystemMessage(text) {
  addMessage(text, "system", Date.now(), "Sistema");
}

function handleSend() {
  const text = messageInput.value.trim();
  if (!text) return;
  messageInput.value = "";
  charCounter.textContent = `0 / ${MAX_MESSAGE_LENGTH}`;
  charCounter.classList.remove("limit");
  socket.emit("chat:message", { text });
}

// Enviar mensaje
sendBtn.addEventListener("click", handleSend);
messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});

// Contador de caracteres + aviso de "escribiendo"
messageInput.addEventListener("input", () => {
  if (messageInput.value.length > MAX_MESSAGE_LENGTH) {
    messageInput.value = messageInput.value.slice(0, MAX_MESSAGE_LENGTH);
  }
  const len = messageInput.value.length;
  charCounter.textContent = `${len} / ${MAX_MESSAGE_LENGTH}`;
  if (len >= MAX_MESSAGE_LENGTH) {
    charCounter.classList.add("limit");
  } else {
    charCounter.classList.remove("limit");
  }

  socket.emit("chat:typing");
});

// Borrar chat local
clearChatBtn.addEventListener("click", () => {
  clearChat();
  addSystemMessage(
    "Has borrado tu copia local de la conversación. La otra persona sigue conectada."
  );
});

// Frases rápidas
if (quickReplies) {
  quickReplies.addEventListener("click", (e) => {
    const btn = e.target.closest(".quick-reply-btn");
    if (!btn) return;
    const text = btn.dataset.text;
    if (!text) return;
    socket.emit("chat:message", { text });
  });
}

// Cerrar sesión segura
function closeSecureSession() {
  try {
    sessionStorage.clear();
    localStorage.clear();
  } catch (_e) {}
  window.location.reload();
}

panicBtn.addEventListener("click", closeSecureSession);
endSessionBtn.addEventListener("click", closeSecureSession);

// Buscar nueva persona
newPartnerBtn.addEventListener("click", () => {
  isMatched = false;
  partnerAlias = null;
  clearChat();
  addSystemMessage("Buscando otra persona anónima para ti...");
  setChatState("waiting");
  socket.emit("chat:leave");
});

// =============== EVENTOS SOCKET.IO (CHAT) ===============

socket.on("match:found", ({ roomId, partnerAlias: aliasPartner, partnerMode }) => {
  isMatched = true;
  partnerAlias = aliasPartner || "Persona anónima";
  clearChat();
  addSystemMessage(
    `Te hemos conectado con otra persona anónima (${partnerMode || "modo desconocido"}). Podéis hablar con total libertad.`
  );
  setChatState("matched");
});

socket.on("chat:message", ({ text, fromSelf, fromAlias, createdAt }) => {
  addMessage(text, fromSelf ? "self" : "other", createdAt, fromAlias);
});

socket.on("chat:system", ({ text, createdAt }) => {
  addSystemMessage(text || "La otra persona ha abandonado la sesión.");
  isMatched = false;
  partnerAlias = null;
  setChatState("alone");
});

socket.on("chat:typing", () => {
  if (!typingIndicator) return;
  typingIndicator.textContent = "La otra persona está escribiendo…";
  if (typingTimeout) clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    typingIndicator.textContent = "";
  }, 1500);
});

// =============== TOASTS ==================

function showToast(message) {
  if (!toastContainer) return;
  const t = document.createElement("div");
  t.classList.add("toast");
  t.textContent = message;
  toastContainer.appendChild(t);
  requestAnimationFrame(() => t.classList.add("show"));
  setTimeout(() => {
    t.classList.remove("show");
    setTimeout(() => t.remove(), 200);
  }, 3000);
}

// =============== MURO DE DESAHOGOS ===============

function requestWallPosts() {
  socket.emit("wall:getAll");
}

socket.on("wall:init", (posts) => {
  wallPostsCache = (posts || []).slice();
  renderWall();
});

socket.on("wall:newPost", (post) => {
  if (!post || !post.id) return;
  if (!wallPostsCache.find((p) => p.id === post.id)) {
    wallPostsCache.unshift(post);
  }
  renderWall();
});

socket.on("wall:updateReactions", ({ id, reactions, type }) => {
  const idx = wallPostsCache.findIndex((p) => p.id === id);
  if (idx !== -1) {
    const post = wallPostsCache[idx];
    post.reactions = reactions;
    if (post.clientId && post.clientId === wallClientId && type) {
      const icons = { heart: "💜", hug: "🤗", strength: "💪" };
      showToast(
        `Alguien ha reaccionado a uno de tus desahogos con ${icons[type] || "💜"}`
      );
    }
  }

  const postEl = document.getElementById(id);
  if (!postEl) return;
  const buttons = postEl.querySelectorAll(".reaction-btn");
  buttons.forEach((btn) => {
    const btnType = btn.dataset.type;
    const countSpan = btn.querySelector(".reaction-count");
    if (countSpan && reactions[btnType] != null) {
      countSpan.textContent = reactions[btnType];
    }
  });
});

// Estados de chat desde muro
socket.on("wall:chatRequestSent", () => {
  showToast("Solicitud de chat enviada.");
});

socket.on("wall:chatError", ({ reason }) => {
  let msg = "No se ha podido iniciar el chat.";
  if (reason === "postNotFound") msg = "El desahogo ya no está disponible.";
  else if (reason === "authorOffline")
    msg = "La persona ya no está conectada ahora mismo.";
  else if (reason === "authorUnavailable")
    msg = "No se puede contactar con la persona de este desahogo.";
  else if (reason === "requesterDisconnected")
    msg = "La otra persona se ha desconectado.";
  showToast(msg);
});

socket.on("wall:chatRejected", () => {
  showToast("La otra persona ha decidido no abrir chat en este momento.");
});

// Invitación de chat al autor
socket.on(
  "wall:chatInvitation",
  ({ postId, postText, fromAlias, requesterSocketId }) => {
    if (!toastContainer) return;

    const t = document.createElement("div");
    t.classList.add("toast");

    const title = document.createElement("div");
    title.style.fontWeight = "600";
    title.style.marginBottom = "4px";
    title.textContent =
      (fromAlias || "Alguien") + " quiere hablar contigo sobre este desahogo:";

    const text = document.createElement("div");
    text.style.fontSize = "11px";
    text.style.marginBottom = "6px";
    const preview =
      (postText || "").slice(0, 140) +
      ((postText || "").length > 140 ? "…" : "");
    text.textContent = preview;

    const buttonsRow = document.createElement("div");
    buttonsRow.style.display = "flex";
    buttonsRow.style.gap = "6px";

    const acceptBtn = document.createElement("button");
    acceptBtn.classList.add("btn", "btn-primary", "btn-xs");
    acceptBtn.textContent = "Aceptar chat";

    const rejectBtn = document.createElement("button");
    rejectBtn.classList.add("btn", "btn-ghost", "btn-xs");
    rejectBtn.textContent = "Ahora no";

    buttonsRow.appendChild(acceptBtn);
    buttonsRow.appendChild(rejectBtn);

    t.appendChild(title);
    t.appendChild(text);
    t.appendChild(buttonsRow);

    toastContainer.appendChild(t);
    requestAnimationFrame(() => t.classList.add("show"));

    const cleanup = () => {
      t.classList.remove("show");
      setTimeout(() => t.remove(), 200);
    };

    acceptBtn.addEventListener("click", () => {
      ensureSessionAliasAndMode();
      socket.emit("wall:acceptChat", {
        postId,
        requesterSocketId,
        alias,
        mode: mode || "ambos",
      });
      cleanup();
      switchScreen("chat");
      clearChat();
      addSystemMessage(
        "Has aceptado hablar con alguien sobre tu desahogo. Preparando el chat..."
      );
    });

    rejectBtn.addEventListener("click", () => {
      socket.emit("wall:rejectChat", { requesterSocketId });
      cleanup();
    });

    setTimeout(() => {
      if (document.body.contains(t)) cleanup();
    }, 15000);
  }
);

// Enviar nuevo desahogo
function handleWallPost() {
  const text = wallTextInput.value.trim();
  if (!text) return;
  const emotion = wallEmotionSelect ? wallEmotionSelect.value : "";
  const payload = { text, alias: alias || "Anónimo", emotion, clientId: wallClientId };

  wallTextInput.value = "";
  if (wallEmotionSelect) wallEmotionSelect.value = "";

  socket.emit("wall:newPost", payload);
}

wallPostBtn.addEventListener("click", handleWallPost);

// Enter = publicar, Shift+Enter = salto de línea
wallTextInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleWallPost();
  }
});

// Click en reacciones y botón "Abrir chat"
wallBody.addEventListener("click", (e) => {
  // Reacciones
  const reactionBtn = e.target.closest(".reaction-btn");
  if (reactionBtn) {
    const postId = reactionBtn.dataset.postId;
    const type = reactionBtn.dataset.type;
    if (!postId || !type) return;

    reactionBtn.classList.remove("bump");
    void reactionBtn.offsetWidth;
    reactionBtn.classList.add("bump");

    socket.emit("wall:react", { postId, type });
    return;
  }

  // Abrir chat
  const chatBtn = e.target.closest(".open-chat-btn");
  if (chatBtn) {
    const postId = chatBtn.dataset.postId;
    if (!postId) return;

    socket.emit("wall:requestChat", { postId });
    showToast(
      "Has solicitado hablar con la persona de este desahogo. Esperando respuesta..."
    );

    switchScreen("chat");
    clearChat();
    addSystemMessage(
      "Has solicitado un chat sobre un desahogo del muro. Si la otra persona acepta, os conectaremos aquí."
    );
  }
});

// Filtros emoción
function setActiveWallFilter(filter) {
  currentWallFilter = filter;
  wallFilterButtons.forEach((btn) => {
    const f = btn.dataset.filter;
    if (!f) return;
    btn.classList.toggle("active", f === filter);
  });
  renderWall();
}

wallFilterButtons.forEach((btn) => {
  const filter = btn.dataset.filter;
  if (!filter) return;
  btn.addEventListener("click", () => {
    setActiveWallFilter(filter);
  });
});

// Orden
wallSortButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    wallSortButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    wallSortMode = btn.dataset.sort || "recent";
    renderWall();
  });
});

// Solo mis desahogos
if (wallMyPostsBtn) {
  wallMyPostsBtn.addEventListener("click", () => {
    showOnlyMyPosts = !showOnlyMyPosts;
    wallMyPostsBtn.classList.toggle("active", showOnlyMyPosts);
    wallMyPostsBtn.textContent = showOnlyMyPosts
      ? "Mostrar todos"
      : "Solo mis desahogos";
    renderWall();
  });
}

// Helpers muro
function getEmotionLabel(emotion) {
  switch (emotion) {
    case "triste":
      return "Tristeza";
    case "ansiedad":
      return "Ansiedad";
    case "rabia":
      return "Rabia / enfado";
    case "agotado":
      return "Agotamiento";
    case "agradecido":
      return "Agradecimiento";
    default:
      return "";
  }
}

function getEmotionClass(emotion) {
  if (!emotion) return "";
  return "emotion-" + emotion;
}

function getSupportScore(post) {
  const r = post.reactions || {};
  return (r.heart || 0) + (r.hug || 0) + (r.strength || 0);
}

// Render muro
function renderWall() {
  wallBody.innerHTML = "";

  if (!wallPostsCache || wallPostsCache.length === 0) {
    const empty = document.createElement("p");
    empty.style.fontSize = "12px";
    empty.style.color = "var(--text-soft)";
    empty.textContent =
      "Aún no hay desahogos. Puedes ser la primera persona en compartir algo.";
    wallBody.appendChild(empty);
    return;
  }

  const filtered = wallPostsCache.filter((post) => {
    if (showOnlyMyPosts && post.clientId !== wallClientId) return false;
    if (currentWallFilter === "all") return true;
    return (post.emotion || "") === currentWallFilter;
  });

  if (filtered.length === 0) {
    const empty = document.createElement("p");
    empty.style.fontSize = "12px";
    empty.style.color = "var(--text-soft)";
    empty.textContent =
      "No hay desahogos con esa etiqueta (o con ese filtro) todavía.";
    wallBody.appendChild(empty);
    return;
  }

  const sorted = filtered
    .slice()
    .sort((a, b) => {
      if (wallSortMode === "support") {
        const aS = getSupportScore(a);
        const bS = getSupportScore(b);
        if (bS !== aS) return bS - aS;
        return (b.createdAt || 0) - (a.createdAt || 0);
      }
      return (b.createdAt || 0) - (a.createdAt || 0);
    });

  sorted.forEach(appendWallPost);
}

function appendWallPost(post) {
  if (!post || !post.id) return;

  const existing = document.getElementById(post.id);
  if (existing) existing.remove();

  const postEl = document.createElement("article");
  postEl.classList.add("wall-post", "enter");
  postEl.id = post.id;

  const header = document.createElement("div");
  header.classList.add("wall-post-header");

  const authorSpan = document.createElement("span");
  authorSpan.classList.add("wall-author");
  authorSpan.textContent = post.alias || "Alguien anónimo";

  const emotionLabel = getEmotionLabel(post.emotion);
  if (emotionLabel) {
    const emotionChip = document.createElement("span");
    emotionChip.classList.add("emotion-chip", getEmotionClass(post.emotion));
    emotionChip.textContent = emotionLabel;
    header.appendChild(authorSpan);
    header.appendChild(emotionChip);
  } else {
    header.appendChild(authorSpan);
  }

  const body = document.createElement("div");
  body.textContent = post.text;

  const meta = document.createElement("div");
  meta.classList.add("wall-meta");
  const date = new Date(post.createdAt || Date.now());
  const dateString =
    date.toLocaleDateString() +
    " · " +
    date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const left = document.createElement("span");
  left.textContent = dateString;

  const right = document.createElement("span");
  right.classList.add("wall-chip");
  right.textContent = "Se eliminará automáticamente";

  meta.appendChild(left);
  meta.appendChild(right);

  const reactionsBar = document.createElement("div");
  reactionsBar.classList.add("wall-reactions");

  const reactions = post.reactions || { heart: 0, hug: 0, strength: 0 };
  const reactionTypes = [
    { key: "heart", icon: "💜", title: "Te mando cariño" },
    { key: "hug", icon: "🤗", title: "Un abrazo" },
    { key: "strength", icon: "💪", title: "Fuerza" },
  ];

  reactionTypes.forEach((r) => {
    const btn = document.createElement("button");
    btn.classList.add("reaction-btn");
    btn.dataset.postId = post.id;
    btn.dataset.type = r.key;
    btn.title = r.title;

    const iconSpan = document.createElement("span");
    iconSpan.classList.add("reaction-icon");
    iconSpan.textContent = r.icon;

    const countSpan = document.createElement("span");
    countSpan.classList.add("reaction-count");
    countSpan.textContent = reactions[r.key] || 0;

    btn.appendChild(iconSpan);
    btn.appendChild(countSpan);
    reactionsBar.appendChild(btn);
  });

  const chatActions = document.createElement("div");
  chatActions.classList.add("wall-chat-actions");

  const chatBtn = document.createElement("button");
  chatBtn.classList.add("btn", "btn-ghost", "btn-xs", "open-chat-btn");
  chatBtn.dataset.postId = post.id;
  chatBtn.textContent = "Abrir chat con esta persona";

  chatActions.appendChild(chatBtn);

  postEl.appendChild(header);
  postEl.appendChild(body);
  postEl.appendChild(meta);
  postEl.appendChild(reactionsBar);
  postEl.appendChild(chatActions);

  wallBody.appendChild(postEl);

  requestAnimationFrame(() => {
    postEl.classList.add("enter-active");
  });
}

// =============== PWA DESACTIVADO ===============

// Pantalla inicial
switchScreen("intro");
