(() => {
  "use strict";

  const SAMPLE_MOVIES = [
    {
      title: "Big Buck Bunny",
      desc: "Warm animated comedy short by Blender Foundation (10 min)",
      src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
      sourceType: "url",
    },
    {
      title: "Sintel",
      desc: "Fantasy animated short film with emotional story (15 min)",
      src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/Sintel.mp4",
      sourceType: "url",
    },
    {
      title: "Tears of Steel",
      desc: "Sci-fi live-action + VFX short film (12 min)",
      src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
      sourceType: "url",
    },
    {
      title: "Elephant's Dream",
      desc: "Surreal animated short film classic (11 min)",
      src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
      sourceType: "url",
    },
  ];

  const ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ];

  const state = {
    ws: null,
    reconnectTimer: null,
    reconnectAttempts: 0,
    intentionalLeave: false,
    peerId: null,
    roomCode: "",
    hostId: null,
    openControls: true,
    name: "",
    color: "#ff7a59",
    peers: new Map(), // peerId -> peerInfo
    rtc: new Map(), // peerId -> { pc, makingOffer, ignoreOffer, camStreamId, screenStreamId, videoSender, audioSender, screenSenders }
    videoState: {
      sourceType: "url",
      src: SAMPLE_MOVIES[0].src,
      title: SAMPLE_MOVIES[0].title,
      playing: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: 0,
    },
    queue: [],
    camOn: false,
    micOn: false,
    screenSharing: false,
    localCamStream: null,
    localScreenStream: null,
    selectedCamId: "",
    selectedMicId: "",
    applyingRemoteSync: false,
    syncSuppressUntil: 0,
    activeTab: "chat",
    unreadCount: 0,
    typingPeers: new Map(),
    typingTimeout: null,
    ytPlayer: null,
    ytReady: false,
    ytLoadingPromise: null,
    ytPollTimer: null,
    lastKnownYtTime: 0,
    lastKnownYtState: -1,
    joinedAt: null,
    togetherTimer: null,
    audioCtx: null,
    analysers: new Map(), // key ('local' or peerId) -> { analyser, data, source }
    localObjectUrl: null,
    selectedUploadFile: null,
    activeUploadXhr: null,
  };

  // DOM References
  const el = {
    joinModal: document.getElementById("joinModal"),
    joinForm: document.getElementById("joinForm"),
    inputName: document.getElementById("inputName"),
    inputRoom: document.getElementById("inputRoom"),
    btnGenRoom: document.getElementById("btnGenRoom"),
    colorSwatches: document.getElementById("colorSwatches"),
    joinCamToggle: document.getElementById("joinCamToggle"),
    joinMicToggle: document.getElementById("joinMicToggle"),
    appShell: document.getElementById("appShell"),
    displayRoomCode: document.getElementById("displayRoomCode"),
    btnCopyInvite: document.getElementById("btnCopyInvite"),
    connBadge: document.getElementById("connBadge"),
    connText: document.getElementById("connText"),
    btnOpenMovieModal: document.getElementById("btnOpenMovieModal"),
    btnCountdown: document.getElementById("btnCountdown"),
    btnTheaterMode: document.getElementById("btnTheaterMode"),
    btnLeaveRoom: document.getElementById("btnLeaveRoom"),
    sourceBadge: document.getElementById("sourceBadge"),
    movieTitle: document.getElementById("movieTitle"),
    watchTogetherTimer: document.getElementById("watchTogetherTimer"),
    btnSyncNow: document.getElementById("btnSyncNow"),
    playerStage: document.getElementById("playerStage"),
    movieVideo: document.getElementById("movieVideo"),
    youtubeWrapper: document.getElementById("youtubeWrapper"),
    remoteScreenVideo: document.getElementById("remoteScreenVideo"),
    localFileOverlay: document.getElementById("localFileOverlay"),
    localFileMessage: document.getElementById("localFileMessage"),
    btnOverlayPickFile: document.getElementById("btnOverlayPickFile"),
    btnOverlayScreenShare: document.getElementById("btnOverlayScreenShare"),
    countdownOverlay: document.getElementById("countdownOverlay"),
    countdownNumber: document.getElementById("countdownNumber"),
    countdownSub: document.getElementById("countdownSub"),
    reactionLayer: document.getElementById("reactionLayer"),
    dropHintOverlay: document.getElementById("dropHintOverlay"),
    playerControls: document.getElementById("playerControls"),
    btnPlayPause: document.getElementById("btnPlayPause"),
    timeDisplay: document.getElementById("timeDisplay"),
    seekBar: document.getElementById("seekBar"),
    btnMuteMovie: document.getElementById("btnMuteMovie"),
    movieVolume: document.getElementById("movieVolume"),
    playbackRate: document.getElementById("playbackRate"),
    btnFullscreen: document.getElementById("btnFullscreen"),
    btnQuickUpload: document.getElementById("btnQuickUpload"),
    btnQuickLocalFile: document.getElementById("btnQuickLocalFile"),
    btnQuickScreenMovie: document.getElementById("btnQuickScreenMovie"),
    hiddenFileInput: document.getElementById("hiddenFileInput"),
    peerCountPill: document.getElementById("peerCountPill"),
    btnToggleCam: document.getElementById("btnToggleCam"),
    btnToggleMic: document.getElementById("btnToggleMic"),
    btnToggleScreen: document.getElementById("btnToggleScreen"),
    btnDevices: document.getElementById("btnDevices"),
    videoGrid: document.getElementById("videoGrid"),
    localVideoTile: document.getElementById("localVideoTile"),
    localVideo: document.getElementById("localVideo"),
    localAvatarPlaceholder: document.getElementById("localAvatarPlaceholder"),
    localAvatarCircle: document.getElementById("localAvatarCircle"),
    localTileName: document.getElementById("localTileName"),
    localCamBadge: document.getElementById("localCamBadge"),
    localMicBadge: document.getElementById("localMicBadge"),
    tabChat: document.getElementById("tabChat"),
    tabRoom: document.getElementById("tabRoom"),
    unreadBadge: document.getElementById("unreadBadge"),
    friendsTabCount: document.getElementById("friendsTabCount"),
    panelChat: document.getElementById("panelChat"),
    panelRoom: document.getElementById("panelRoom"),
    chatMessages: document.getElementById("chatMessages"),
    typingIndicator: document.getElementById("typingIndicator"),
    chatForm: document.getElementById("chatForm"),
    chatInput: document.getElementById("chatInput"),
    hostControlsWrap: document.getElementById("hostControlsWrap"),
    chkOpenControls: document.getElementById("chkOpenControls"),
    friendsList: document.getElementById("friendsList"),
    queueList: document.getElementById("queueList"),
    btnAddQueueFromModal: document.getElementById("btnAddQueueFromModal"),
    movieModal: document.getElementById("movieModal"),
    btnCloseMovieModal: document.getElementById("btnCloseMovieModal"),
    uploadForm: document.getElementById("uploadForm"),
    uploadDropzone: document.getElementById("uploadDropzone"),
    uploadFileInput: document.getElementById("uploadFileInput"),
    uploadSelectedName: document.getElementById("uploadSelectedName"),
    uploadSelectedMeta: document.getElementById("uploadSelectedMeta"),
    inputUploadTitle: document.getElementById("inputUploadTitle"),
    uploadProgressWrap: document.getElementById("uploadProgressWrap"),
    uploadProgressText: document.getElementById("uploadProgressText"),
    uploadProgressBar: document.getElementById("uploadProgressBar"),
    btnCancelUpload: document.getElementById("btnCancelUpload"),
    btnUploadWatchNow: document.getElementById("btnUploadWatchNow"),
    btnUploadToQueue: document.getElementById("btnUploadToQueue"),
    movieUrlForm: document.getElementById("movieUrlForm"),
    inputMovieUrl: document.getElementById("inputMovieUrl"),
    inputMovieTitle: document.getElementById("inputMovieTitle"),
    btnAddToQueue: document.getElementById("btnAddToQueue"),
    sampleGrid: document.getElementById("sampleGrid"),
    btnModalScreenShare: document.getElementById("btnModalScreenShare"),
    btnModalPickFile: document.getElementById("btnModalPickFile"),
    deviceModal: document.getElementById("deviceModal"),
    btnCloseDeviceModal: document.getElementById("btnCloseDeviceModal"),
    selectCamera: document.getElementById("selectCamera"),
    selectMic: document.getElementById("selectMic"),
    btnApplyDevices: document.getElementById("btnApplyDevices"),
    toastContainer: document.getElementById("toastContainer"),
  };

  // Helpers
  function generateRoomCode() {
    const words = ["MOON", "STAR", "COZY", "CINE", "WAVE", "GLOW", "NOVA", "IRIS"];
    const word = words[Math.floor(Math.random() * words.length)];
    const num = Math.floor(100 + Math.random() * 900);
    return `${word}-${num}`;
  }

  function showToast(msg) {
    const node = document.createElement("div");
    node.className = "toast";
    node.textContent = msg;
    el.toastContainer.appendChild(node);
    setTimeout(() => {
      node.style.opacity = "0";
      node.style.transition = "opacity 0.25s ease";
      setTimeout(() => node.remove(), 260);
    }, 3200);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    const total = Math.floor(sec);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const mm = String(mins).padStart(2, "0");
    const ss = String(secs).padStart(2, "0");
    return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function extractYouTubeId(rawUrl) {
    try {
      const u = new URL(rawUrl.trim());
      const host = u.hostname.replace(/^www\./, "");
      if (host === "youtu.be") {
        return u.pathname.slice(1).split("/")[0] || null;
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
        if (u.searchParams.get("v")) return u.searchParams.get("v");
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") {
          return parts[1] || null;
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function canControlPlayback() {
    return state.openControls || state.peerId === state.hostId;
  }

  function sendWs(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function setConnectionStatus(mode, text) {
    el.connBadge.className = `conn-badge ${mode}`;
    el.connText.textContent = text;
  }

  // Initialization from URL / LocalStorage
  function initDefaults() {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    const savedName = localStorage.getItem("cinebond_name");
    const savedColor = localStorage.getItem("cinebond_color");

    if (savedName) el.inputName.value = savedName;
    if (savedColor) {
      state.color = savedColor;
      document.querySelectorAll(".swatch").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.color === savedColor);
      });
    }
    el.inputRoom.value = roomParam ? roomParam.toUpperCase() : generateRoomCode();
    renderSampleMovies();
  }

  function renderSampleMovies() {
    el.sampleGrid.innerHTML = "";
    SAMPLE_MOVIES.forEach((movie) => {
      const card = document.createElement("div");
      card.className = "sample-card";
      const h4 = document.createElement("h4");
      h4.textContent = movie.title;
      const p = document.createElement("p");
      p.textContent = movie.desc;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-xs btn-primary";
      btn.textContent = "▶ Watch Together";
      btn.addEventListener("click", () => {
        loadVideoForRoom("url", movie.src, movie.title);
        closeMovieModal();
      });
      card.append(h4, p, btn);
      el.sampleGrid.appendChild(card);
    });
  }

  // WebSocket Connection
  function connectWebSocket() {
    if (window.location.protocol === "file:") {
      setConnectionStatus("offline", "Run server.py");
      showToast("Start watch-together/server.py and open http://localhost:8080 to connect with friends!");
      return;
    }

    const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${wsProto}//${window.location.host}/ws`;
    setConnectionStatus("connecting", "Connecting...");

    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.addEventListener("open", () => {
      state.reconnectAttempts = 0;
      setConnectionStatus("connected", "Connected");
      sendWs({
        type: "join",
        room: state.roomCode,
        name: state.name,
        color: state.color,
      });
    });

    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    });

    ws.addEventListener("close", () => {
      if (state.intentionalLeave) return;
      setConnectionStatus("offline", "Reconnecting...");
      const delay = Math.min(8000, 1000 * Math.pow(1.5, state.reconnectAttempts++));
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(connectWebSocket, delay);
    });

    ws.addEventListener("error", () => {
      setConnectionStatus("offline", "Connection error");
    });
  }

  function handleServerMessage(msg) {
    switch (msg.type) {
      case "welcome":
        onWelcome(msg);
        break;
      case "peer_joined":
        onPeerJoined(msg.peer);
        break;
      case "peer_left":
        onPeerLeft(msg);
        break;
      case "peer_media_state":
        onPeerMediaState(msg);
        break;
      case "webrtc_signal":
        handleWebRtcSignal(msg.from, msg.signal);
        break;
      case "chat":
        appendChatMessage(msg.message);
        break;
      case "typing":
        handleRemoteTyping(msg);
        break;
      case "reaction":
        spawnFloatingReaction(msg.emoji, msg.name);
        break;
      case "countdown":
        runCountdownOverlay(msg.name);
        break;
      case "video_change":
        onRemoteVideoChange(msg);
        break;
      case "sync":
        onRemoteSync(msg);
        break;
      case "queue_update":
        state.queue = msg.queue || [];
        renderQueue();
        break;
      case "room_settings":
        state.openControls = Boolean(msg.openControls);
        el.chkOpenControls.checked = state.openControls;
        appendSystemEvent(`${msg.changedBy} ${state.openControls ? "allowed everyone" : "set host-only"} video controls.`);
        break;
      case "notice":
        showToast(msg.text);
        break;
    }
  }

  function onWelcome(msg) {
    state.peerId = msg.peerId;
    state.roomCode = msg.room;
    state.hostId = msg.hostId;
    state.openControls = Boolean(msg.openControls);
    state.queue = msg.queue || [];
    state.peers.clear();

    el.displayRoomCode.textContent = state.roomCode;
    const url = new URL(window.location.href);
    url.searchParams.set("room", state.roomCode);
    window.history.replaceState({}, "", url.toString());

    el.localTileName.textContent = `${state.name} (You)`;
    el.localAvatarCircle.textContent = state.name.charAt(0).toUpperCase();
    el.localAvatarCircle.style.background = state.color;
    el.chkOpenControls.checked = state.openControls;

    // Clear old remote tiles and connections
    cleanupAllPeers();

    (msg.peers || []).forEach((p) => {
      state.peers.set(p.id, p);
      if (p.id !== state.peerId) {
        createRemoteTile(p);
        ensurePeerConnection(p.id);
      }
    });

    // Chat history
    el.chatMessages.innerHTML = "";
    (msg.chatHistory || []).forEach((entry) => appendChatMessage(entry, true));
    appendSystemEvent(`You joined room ${state.roomCode}. Invite a friend with "Copy Link"!`);

    renderFriendsList();
    renderQueue();
    updateHostUI();
    applyVideoState(msg.videoState, true);

    // Push current media state if cam/mic already turned on
    if (state.camOn || state.micOn || state.screenSharing) {
      broadcastMediaState();
    }
  }

  function onPeerJoined(peer) {
    if (!peer || peer.id === state.peerId) return;
    state.peers.set(peer.id, peer);
    createRemoteTile(peer);
    ensurePeerConnection(peer.id);
    renderFriendsList();
    appendSystemEvent(`${peer.name} joined the theater 🍿`);
    showToast(`${peer.name} joined the room`);
  }

  function onPeerLeft(msg) {
    const leftPeer = state.peers.get(msg.peerId);
    state.peers.delete(msg.peerId);
    state.hostId = msg.hostId;
    state.typingPeers.delete(msg.peerId);
    renderTypingIndicator();

    const rtcEntry = state.rtc.get(msg.peerId);
    if (rtcEntry) {
      try {
        rtcEntry.pc.close();
      } catch {}
      state.rtc.delete(msg.peerId);
    }

    const tile = document.getElementById(`tile-${msg.peerId}`);
    if (tile) tile.remove();
    stopAudioMonitor(msg.peerId);

    // If the peer who left was screen sharing in main stage, clear it
    if (leftPeer && leftPeer.screenSharing) {
      el.remoteScreenVideo.srcObject = null;
      el.remoteScreenVideo.classList.add("hidden");
    }

    renderFriendsList();
    updateHostUI();
    if (leftPeer) {
      appendSystemEvent(`${leftPeer.name} left the room.`);
    }
  }

  function onPeerMediaState(msg) {
    const peer = state.peers.get(msg.peerId);
    if (!peer) return;
    peer.camOn = Boolean(msg.camOn);
    peer.micOn = Boolean(msg.micOn);
    peer.screenSharing = Boolean(msg.screenSharing);
    updateRemoteTileUI(peer);
    renderFriendsList();
  }

  function updateHostUI() {
    const isHost = state.peerId === state.hostId;
    el.hostControlsWrap.classList.toggle("hidden", !isHost);
  }

  // Friends & Queue Rendering
  function renderFriendsList() {
    const count = state.peers.size || 1;
    el.peerCountPill.textContent = `${count} in room`;
    el.friendsTabCount.textContent = String(count);
    el.friendsList.innerHTML = "";

    const ordered = Array.from(state.peers.values());
    if (!ordered.length) {
      ordered.push({
        id: state.peerId || "self",
        name: state.name || "You",
        color: state.color,
        camOn: state.camOn,
        micOn: state.micOn,
        isHost: true,
      });
    }

    ordered.forEach((p) => {
      const li = document.createElement("li");
      li.className = "friend-item";

      const info = document.createElement("div");
      info.className = "friend-info";

      const dot = document.createElement("div");
      dot.className = "friend-dot";
      dot.style.background = p.color || "#ff7a59";
      dot.textContent = (p.name || "?").charAt(0).toUpperCase();

      const nameSpan = document.createElement("span");
      nameSpan.className = "friend-name";
      nameSpan.textContent = p.id === state.peerId ? `${p.name} (You)` : p.name;

      info.append(dot, nameSpan);
      if (p.id === state.hostId) {
        const tag = document.createElement("span");
        tag.className = "host-tag";
        tag.textContent = "HOST";
        info.appendChild(tag);
      }

      const badges = document.createElement("div");
      badges.className = "tile-badges";
      const camB = document.createElement("span");
      camB.textContent = p.camOn ? "📹" : "📷";
      camB.style.opacity = p.camOn ? "1" : "0.4";
      const micB = document.createElement("span");
      micB.textContent = p.micOn ? "🎙️" : "🔇";
      micB.style.opacity = p.micOn ? "1" : "0.4";
      badges.append(camB, micB);

      li.append(info, badges);
      el.friendsList.appendChild(li);
    });
  }

  function renderQueue() {
    el.queueList.innerHTML = "";
    if (!state.queue.length) {
      const li = document.createElement("li");
      li.className = "empty-queue";
      li.textContent = "No movies queued yet. Add a URL or YouTube link!";
      el.queueList.appendChild(li);
      return;
    }

    state.queue.forEach((item) => {
      const li = document.createElement("li");
      li.className = "queue-item";

      const meta = document.createElement("div");
      meta.className = "queue-meta";
      const title = document.createElement("div");
      title.className = "queue-title";
      title.textContent = item.title;
      const sub = document.createElement("div");
      sub.className = "queue-sub";
      sub.textContent = `${item.sourceType.toUpperCase()} • added by ${item.addedBy}`;
      meta.append(title, sub);

      const actions = document.createElement("div");
      actions.className = "queue-actions";
      const playBtn = document.createElement("button");
      playBtn.type = "button";
      playBtn.className = "btn btn-xs btn-primary";
      playBtn.textContent = "▶";
      playBtn.title = "Play now";
      playBtn.addEventListener("click", () => {
        sendWs({ type: "queue_play", id: item.id });
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-xs btn-ghost";
      delBtn.textContent = "✕";
      delBtn.title = "Remove from queue";
      delBtn.addEventListener("click", () => {
        sendWs({ type: "queue_remove", id: item.id });
      });

      actions.append(playBtn, delBtn);
      li.append(meta, actions);
      el.queueList.appendChild(li);
    });
  }

  // Video Call / WebRTC
  function createRemoteTile(peer) {
    if (document.getElementById(`tile-${peer.id}`)) return;
    const tile = document.createElement("div");
    tile.id = `tile-${peer.id}`;
    tile.className = "video-tile";

    const video = document.createElement("video");
    video.id = `video-${peer.id}`;
    video.autoplay = true;
    video.playsInline = true;
    video.className = "hidden";

    const placeholder = document.createElement("div");
    placeholder.id = `placeholder-${peer.id}`;
    placeholder.className = "tile-placeholder";
    const avatar = document.createElement("div");
    avatar.className = "avatar-circle";
    avatar.style.background = peer.color || "#38bdf8";
    avatar.textContent = (peer.name || "?").charAt(0).toUpperCase();
    const hint = document.createElement("span");
    hint.className = "cam-off-hint";
    hint.textContent = "Camera is off";
    placeholder.append(avatar, hint);

    const topActions = document.createElement("div");
    topActions.className = "tile-top-actions";
    const muteBtn = document.createElement("button");
    muteBtn.type = "button";
    muteBtn.className = "tile-action-btn";
    muteBtn.textContent = "🔊";
    muteBtn.title = "Mute/unmute this friend";
    muteBtn.addEventListener("click", () => {
      video.muted = !video.muted;
      muteBtn.textContent = video.muted ? "🔇" : "🔊";
    });

    const pinBtn = document.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "tile-action-btn";
    pinBtn.textContent = "⤢";
    pinBtn.title = "Pin / enlarge video";
    pinBtn.addEventListener("click", () => {
      tile.classList.toggle("pinned");
    });
    topActions.append(muteBtn, pinBtn);

    const footer = document.createElement("div");
    footer.className = "tile-footer";
    const nameEl = document.createElement("span");
    nameEl.className = "tile-name";
    nameEl.textContent = peer.name;
    const badges = document.createElement("div");
    badges.className = "tile-badges";
    const camB = document.createElement("span");
    camB.id = `cam-badge-${peer.id}`;
    camB.className = "mini-badge";
    const micB = document.createElement("span");
    micB.id = `mic-badge-${peer.id}`;
    micB.className = "mini-badge";
    badges.append(camB, micB);
    footer.append(nameEl, badges);

    tile.append(video, placeholder, topActions, footer);
    el.videoGrid.appendChild(tile);
    updateRemoteTileUI(peer);
  }

  function updateRemoteTileUI(peer) {
    const video = document.getElementById(`video-${peer.id}`);
    const placeholder = document.getElementById(`placeholder-${peer.id}`);
    const camB = document.getElementById(`cam-badge-${peer.id}`);
    const micB = document.getElementById(`mic-badge-${peer.id}`);
    if (!video || !placeholder) return;

    const hasLiveCam = Boolean(peer.camOn && video.srcObject);
    video.classList.toggle("hidden", !hasLiveCam);
    placeholder.classList.toggle("hidden", hasLiveCam);

    if (camB) {
      camB.textContent = peer.camOn ? "📹" : "📷";
      camB.classList.toggle("off", !peer.camOn);
    }
    if (micB) {
      micB.textContent = peer.micOn ? "🎙️" : "🔇";
      micB.classList.toggle("off", !peer.micOn);
    }
  }

  function ensurePeerConnection(remotePeerId) {
    if (state.rtc.has(remotePeerId)) return state.rtc.get(remotePeerId);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const entry = {
      pc,
      makingOffer: false,
      ignoreOffer: false,
      camStreamId: null,
      screenStreamId: null,
      videoSender: null,
      audioSender: null,
      screenSenders: [],
      remoteCamStream: new MediaStream(),
      remoteScreenStream: new MediaStream(),
    };
    state.rtc.set(remotePeerId, entry);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        sendWs({
          type: "webrtc_signal",
          to: remotePeerId,
          signal: { kind: "ice", candidate },
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        sendStreamMap(remotePeerId);
        sendWs({
          type: "webrtc_signal",
          to: remotePeerId,
          signal: { kind: "description", description: pc.localDescription },
        });
      } catch (err) {
        console.warn("Negotiation error:", err);
      } finally {
        entry.makingOffer = false;
      }
    };

    pc.ontrack = (event) => {
      const track = event.track;
      const incomingStream = event.streams && event.streams[0];
      const streamId = incomingStream ? incomingStream.id : "";

      if (entry.screenStreamId && streamId === entry.screenStreamId) {
        attachRemoteScreenTrack(remotePeerId, entry, track);
        return;
      }

      // Default: route to friend's camera/mic tile
      const camStream = entry.remoteCamStream;
      camStream.getTracks().forEach((existing) => {
        if (existing.kind === track.kind && existing.id !== track.id) {
          camStream.removeTrack(existing);
        }
      });
      camStream.addTrack(track);

      const tileVideo = document.getElementById(`video-${remotePeerId}`);
      if (tileVideo) {
        tileVideo.srcObject = camStream;
        tileVideo.play().catch(() => {});
      }

      const peer = state.peers.get(remotePeerId);
      if (peer) updateRemoteTileUI(peer);

      if (track.kind === "audio") {
        startAudioMonitor(remotePeerId, camStream, `tile-${remotePeerId}`);
      }

      track.onended = () => {
        camStream.removeTrack(track);
        if (peer) updateRemoteTileUI(peer);
      };
    };

    // Attach current local tracks if already active
    syncLocalTracksToPeer(remotePeerId, entry);
    return entry;
  }

  function attachRemoteScreenTrack(remotePeerId, entry, track) {
    const sStream = entry.remoteScreenStream;
    sStream.getTracks().forEach((existing) => {
      if (existing.kind === track.kind && existing.id !== track.id) {
        sStream.removeTrack(existing);
      }
    });
    sStream.addTrack(track);

    el.remoteScreenVideo.srcObject = sStream;
    el.remoteScreenVideo.muted = false;
    el.remoteScreenVideo.classList.remove("hidden");
    el.movieVideo.classList.add("hidden");
    el.youtubeWrapper.classList.add("hidden");
    el.localFileOverlay.classList.add("hidden");
    el.remoteScreenVideo.play().catch(() => {});

    track.onended = () => {
      sStream.removeTrack(track);
      if (!sStream.getTracks().length) {
        el.remoteScreenVideo.srcObject = null;
        el.remoteScreenVideo.classList.add("hidden");
      }
    };
  }

  function sendStreamMap(remotePeerId) {
    sendWs({
      type: "webrtc_signal",
      to: remotePeerId,
      signal: {
        kind: "stream_map",
        camStreamId: state.localCamStream ? state.localCamStream.id : null,
        screenStreamId: state.localScreenStream ? state.localScreenStream.id : null,
      },
    });
  }

  function syncLocalTracksToPeer(remotePeerId, entry) {
    const { pc } = entry;
    const camTrack = state.localCamStream ? state.localCamStream.getVideoTracks()[0] || null : null;
    const micTrack = state.localCamStream ? state.localCamStream.getAudioTracks()[0] || null : null;

    if (camTrack) {
      if (entry.videoSender) {
        entry.videoSender.replaceTrack(camTrack).catch(() => {});
      } else {
        entry.videoSender = pc.addTrack(camTrack, state.localCamStream);
      }
    } else if (entry.videoSender) {
      entry.videoSender.replaceTrack(null).catch(() => {});
    }

    if (micTrack) {
      if (entry.audioSender) {
        entry.audioSender.replaceTrack(micTrack).catch(() => {});
      } else {
        entry.audioSender = pc.addTrack(micTrack, state.localCamStream);
      }
    } else if (entry.audioSender) {
      entry.audioSender.replaceTrack(null).catch(() => {});
    }

    sendStreamMap(remotePeerId);
  }

  function syncAllPeersLocalMedia() {
    state.rtc.forEach((entry, peerId) => syncLocalTracksToPeer(peerId, entry));
  }

  async function handleWebRtcSignal(fromId, signal) {
    if (!signal) return;
    const entry = ensurePeerConnection(fromId);
    const { pc } = entry;

    if (signal.kind === "stream_map") {
      entry.camStreamId = signal.camStreamId || null;
      entry.screenStreamId = signal.screenStreamId || null;
      return;
    }

    if (signal.kind === "description" && signal.description) {
      const description = signal.description;
      const polite = String(state.peerId) < String(fromId);
      const offerCollision =
        description.type === "offer" && (entry.makingOffer || pc.signalingState !== "stable");

      entry.ignoreOffer = !polite && offerCollision;
      if (entry.ignoreOffer) return;

      try {
        await pc.setRemoteDescription(description);
        if (description.type === "offer") {
          await pc.setLocalDescription();
          sendStreamMap(fromId);
          sendWs({
            type: "webrtc_signal",
            to: fromId,
            signal: { kind: "description", description: pc.localDescription },
          });
        }
      } catch (err) {
        console.warn("SDP error:", err);
      }
      return;
    }

    if (signal.kind === "ice" && signal.candidate) {
      try {
        await pc.addIceCandidate(signal.candidate);
      } catch (err) {
        if (!entry.ignoreOffer) console.warn("ICE error:", err);
      }
    }
  }

  function cleanupAllPeers() {
    state.rtc.forEach((entry, pid) => {
      try {
        entry.pc.close();
      } catch {}
      stopAudioMonitor(pid);
      const tile = document.getElementById(`tile-${pid}`);
      if (tile) tile.remove();
    });
    state.rtc.clear();
  }

  // Camera, Mic & Screen Controls
  async function toggleCamera(forceState) {
    const wantOn = typeof forceState === "boolean" ? forceState : !state.camOn;

    if (wantOn) {
      try {
        const videoConstraints = state.selectedCamId
          ? { deviceId: { exact: state.selectedCamId }, width: { ideal: 640 }, height: { ideal: 360 } }
          : { width: { ideal: 640 }, height: { ideal: 360 } };

        const camStream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
        const newVideoTrack = camStream.getVideoTracks()[0];

        if (!state.localCamStream) {
          state.localCamStream = new MediaStream();
        }
        state.localCamStream.getVideoTracks().forEach((t) => {
          t.stop();
          state.localCamStream.removeTrack(t);
        });
        state.localCamStream.addTrack(newVideoTrack);

        state.camOn = true;
        newVideoTrack.onended = () => {
          if (state.camOn) toggleCamera(false);
        };
        await refreshDeviceList();
      } catch (err) {
        showToast("Could not access camera. Please allow camera permission.");
        state.camOn = false;
      }
    } else {
      if (state.localCamStream) {
        state.localCamStream.getVideoTracks().forEach((t) => {
          t.stop();
          state.localCamStream.removeTrack(t);
        });
      }
      state.camOn = false;
    }

    updateLocalMediaUI();
    syncAllPeersLocalMedia();
    broadcastMediaState();
  }

  async function toggleMic(forceState) {
    const wantOn = typeof forceState === "boolean" ? forceState : !state.micOn;

    if (wantOn) {
      const existingAudio = state.localCamStream ? state.localCamStream.getAudioTracks()[0] : null;
      if (existingAudio && existingAudio.readyState === "live") {
        existingAudio.enabled = true;
        state.micOn = true;
      } else {
        try {
          const audioConstraints = state.selectedMicId
            ? { deviceId: { exact: state.selectedMicId }, echoCancellation: true, noiseSuppression: true }
            : { echoCancellation: true, noiseSuppression: true };
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
          const newAudioTrack = micStream.getAudioTracks()[0];
          if (!state.localCamStream) state.localCamStream = new MediaStream();
          state.localCamStream.getAudioTracks().forEach((t) => {
            t.stop();
            state.localCamStream.removeTrack(t);
          });
          state.localCamStream.addTrack(newAudioTrack);
          state.micOn = true;
          startAudioMonitor("local", state.localCamStream, "localVideoTile");
          await refreshDeviceList();
        } catch (err) {
          showToast("Could not access microphone. Please allow mic permission.");
          state.micOn = false;
        }
      }
    } else {
      if (state.localCamStream) {
        state.localCamStream.getAudioTracks().forEach((t) => {
          t.enabled = false;
        });
      }
      state.micOn = false;
      el.localVideoTile.classList.remove("speaking");
    }

    updateLocalMediaUI();
    syncAllPeersLocalMedia();
    broadcastMediaState();
  }

  async function toggleScreenShare(forMovie = false) {
    if (state.screenSharing) {
      stopScreenShare();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      state.localScreenStream = stream;
      state.screenSharing = true;

      // Add screen tracks to every peer
      state.rtc.forEach((entry, peerId) => {
        sendStreamMap(peerId);
        stream.getTracks().forEach((track) => {
          const sender = entry.pc.addTrack(track, stream);
          entry.screenSenders.push(sender);
        });
      });

      // Show local preview in main stage when streaming movie
      el.remoteScreenVideo.srcObject = stream;
      el.remoteScreenVideo.muted = true; // prevent local echo
      el.remoteScreenVideo.classList.remove("hidden");
      el.movieVideo.classList.add("hidden");
      el.youtubeWrapper.classList.add("hidden");
      el.localFileOverlay.classList.add("hidden");

      if (forMovie) {
        loadVideoForRoom("screenshare", "", `${state.name}'s Live Movie Stream`);
      }

      const vTrack = stream.getVideoTracks()[0];
      if (vTrack) {
        vTrack.onended = () => stopScreenShare();
      }

      updateLocalMediaUI();
      broadcastMediaState();
      showToast("Screen / movie stream started!");
    } catch (err) {
      if (err && err.name !== "AbortError") {
        showToast("Screen sharing was cancelled or blocked.");
      }
    }
  }

  function stopScreenShare() {
    if (state.localScreenStream) {
      state.localScreenStream.getTracks().forEach((t) => t.stop());
      state.localScreenStream = null;
    }
    state.rtc.forEach((entry, peerId) => {
      entry.screenSenders.forEach((sender) => {
        try {
          entry.pc.removeTrack(sender);
        } catch {}
      });
      entry.screenSenders = [];
      sendStreamMap(peerId);
    });
    state.screenSharing = false;
    el.remoteScreenVideo.srcObject = null;
    el.remoteScreenVideo.classList.add("hidden");
    updateLocalMediaUI();
    broadcastMediaState();

    // Restore current non-screenshare player view
    if (state.videoState.sourceType === "screenshare") {
      loadVideoForRoom("url", SAMPLE_MOVIES[0].src, SAMPLE_MOVIES[0].title);
    }
  }

  function updateLocalMediaUI() {
    el.localVideo.srcObject = state.camOn ? state.localCamStream : null;
    el.localVideo.classList.toggle("hidden", !state.camOn);
    el.localAvatarPlaceholder.classList.toggle("hidden", state.camOn);

    el.btnToggleCam.className = `btn btn-media ${state.camOn ? "on" : "off"}`;
    el.btnToggleCam.querySelector(".media-icon").textContent = state.camOn ? "📹" : "📷";
    el.btnToggleCam.querySelector(".media-label").textContent = state.camOn ? "Camera On" : "Camera Off";

    el.btnToggleMic.className = `btn btn-media ${state.micOn ? "on" : "off"}`;
    el.btnToggleMic.querySelector(".media-icon").textContent = state.micOn ? "🎙️" : "🔇";
    el.btnToggleMic.querySelector(".media-label").textContent = state.micOn ? "Mic On" : "Mic Off";

    el.btnToggleScreen.className = `btn btn-media ${state.screenSharing ? "streaming" : "off"}`;
    el.btnToggleScreen.querySelector(".media-label").textContent = state.screenSharing ? "Stop Sharing" : "Share Screen";

    el.localCamBadge.textContent = state.camOn ? "📹" : "📷";
    el.localCamBadge.classList.toggle("off", !state.camOn);
    el.localMicBadge.textContent = state.micOn ? "🎙️" : "🔇";
    el.localMicBadge.classList.toggle("off", !state.micOn);

    const selfPeer = state.peers.get(state.peerId);
    if (selfPeer) {
      selfPeer.camOn = state.camOn;
      selfPeer.micOn = state.micOn;
      selfPeer.screenSharing = state.screenSharing;
      renderFriendsList();
    }
  }

  function broadcastMediaState() {
    sendWs({
      type: "media_state",
      camOn: state.camOn,
      micOn: state.micOn,
      screenSharing: state.screenSharing,
    });
  }

  // Speaking Visualizer
  function startAudioMonitor(key, stream, tileId) {
    stopAudioMonitor(key);
    try {
      if (!state.audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        state.audioCtx = new Ctx();
      }
      if (state.audioCtx.state === "suspended") {
        state.audioCtx.resume().catch(() => {});
      }
      const source = state.audioCtx.createMediaStreamSource(stream);
      const analyser = state.audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      state.analysers.set(key, { analyser, data, source, tileId });
    } catch {}
  }

  function stopAudioMonitor(key) {
    const item = state.analysers.get(key);
    if (item) {
      try {
        item.source.disconnect();
      } catch {}
      state.analysers.delete(key);
    }
  }

  setInterval(() => {
    state.analysers.forEach((item, key) => {
      const tile = document.getElementById(item.tileId);
      if (!tile) return;
      if (key === "local" && !state.micOn) {
        tile.classList.remove("speaking");
        return;
      }
      item.analyser.getByteFrequencyData(item.data);
      let sum = 0;
      for (let i = 0; i < item.data.length; i++) sum += item.data[i];
      const avg = sum / item.data.length;
      tile.classList.toggle("speaking", avg > 16);
    });
  }, 160);

  // Device Picker
  async function refreshDeviceList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === "videoinput");
      const mics = devices.filter((d) => d.kind === "audioinput");

      el.selectCamera.innerHTML = "";
      cams.forEach((d, idx) => {
        const opt = document.createElement("option");
        opt.value = d.deviceId;
        opt.textContent = d.label || `Camera ${idx + 1}`;
        if (d.deviceId === state.selectedCamId) opt.selected = true;
        el.selectCamera.appendChild(opt);
      });

      el.selectMic.innerHTML = "";
      mics.forEach((d, idx) => {
        const opt = document.createElement("option");
        opt.value = d.deviceId;
        opt.textContent = d.label || `Microphone ${idx + 1}`;
        if (d.deviceId === state.selectedMicId) opt.selected = true;
        el.selectMic.appendChild(opt);
      });
    } catch {}
  }

  // Movie Player & Synchronization
  function loadVideoForRoom(sourceType, src, title) {
    if (!canControlPlayback()) {
      showToast("Only the host can change the movie right now.");
      return;
    }
    sendWs({
      type: "video_change",
      sourceType,
      src,
      title,
      playing: false,
      currentTime: 0,
      playbackRate: 1,
    });
  }

  function onRemoteVideoChange(msg) {
    applyVideoState(msg.videoState, false);
    if (msg.name) {
      appendSystemEvent(`${msg.name} loaded "${msg.videoState.title}"`);
    }
  }

  function applyVideoState(vs, isInitialJoin) {
    if (!vs) return;
    state.videoState = { ...vs };
    el.movieTitle.textContent = vs.title || "Shared Video";
    el.sourceBadge.textContent = (vs.sourceType || "url").toUpperCase();
    el.playbackRate.value = String(vs.playbackRate || 1);

    el.localFileOverlay.classList.add("hidden");

    if (vs.sourceType === "screenshare") {
      if (!state.screenSharing && !el.remoteScreenVideo.srcObject) {
        el.movieVideo.classList.add("hidden");
        el.youtubeWrapper.classList.add("hidden");
        el.remoteScreenVideo.classList.remove("hidden");
      }
      el.playerControls.classList.add("hidden");
      return;
    }

    el.playerControls.classList.remove("hidden");

    if (vs.sourceType === "youtube") {
      el.movieVideo.pause();
      el.movieVideo.classList.add("hidden");
      el.remoteScreenVideo.classList.add("hidden");
      el.youtubeWrapper.classList.remove("hidden");
      loadYouTubeVideo(vs.src, vs.currentTime || 0, Boolean(vs.playing), vs.playbackRate || 1);
      return;
    }

    if (vs.sourceType === "local") {
      el.youtubeWrapper.classList.add("hidden");
      el.remoteScreenVideo.classList.add("hidden");
      el.movieVideo.classList.remove("hidden");
      if (!state.localObjectUrl || el.movieVideo.dataset.localTitle !== vs.title) {
        el.localFileOverlay.classList.remove("hidden");
        el.localFileMessage.textContent = `Room is watching local file "${vs.title}". Select the matching file from your device to watch in sync!`;
      } else {
        syncHtml5State(vs.playing, vs.currentTime || 0, vs.playbackRate || 1, isInitialJoin);
      }
      return;
    }

    // Standard URL (MP4 / WebM)
    el.youtubeWrapper.classList.add("hidden");
    el.remoteScreenVideo.classList.add("hidden");
    el.movieVideo.classList.remove("hidden");

    if (el.movieVideo.getAttribute("data-src") !== vs.src) {
      el.movieVideo.setAttribute("data-src", vs.src);
      el.movieVideo.src = vs.src;
      el.movieVideo.load();
    }
    syncHtml5State(vs.playing, vs.currentTime || 0, vs.playbackRate || 1, true);
  }

  function syncHtml5State(playing, targetTime, rate, forceSeek = false) {
    state.applyingRemoteSync = true;
    state.syncSuppressUntil = Date.now() + 900;

    const v = el.movieVideo;
    if (Number.isFinite(rate) && v.playbackRate !== rate) {
      v.playbackRate = rate;
    }

    const applySeekAndPlay = () => {
      if (Number.isFinite(targetTime) && (forceSeek || Math.abs(v.currentTime - targetTime) > 0.85)) {
        try {
          v.currentTime = targetTime;
        } catch {}
      }
      if (playing && v.paused) {
        v.play().catch(() => {
          showToast("Click Play once to enable browser audio/playback sync.");
        });
      } else if (!playing && !v.paused) {
        v.pause();
      }
      updateTransportUI();
      setTimeout(() => {
        state.applyingRemoteSync = false;
      }, 250);
    };

    if (v.readyState >= 1) {
      applySeekAndPlay();
    } else {
      v.addEventListener("loadedmetadata", applySeekAndPlay, { once: true });
    }
  }

  function onRemoteSync(msg) {
    state.videoState.playing = Boolean(msg.playing);
    state.videoState.currentTime = Number(msg.currentTime || 0);
    state.videoState.playbackRate = Number(msg.playbackRate || 1);
    el.playbackRate.value = String(state.videoState.playbackRate);

    if (msg.action === "pause") {
      appendSystemEvent(`${msg.name} paused at ${formatTime(msg.currentTime)}`);
    } else if (msg.action === "seek") {
      appendSystemEvent(`${msg.name} jumped to ${formatTime(msg.currentTime)}`);
    }

    if (state.videoState.sourceType === "youtube") {
      syncYouTubeState(state.videoState.playing, state.videoState.currentTime, state.videoState.playbackRate);
    } else if (
      state.videoState.sourceType === "url" ||
      state.videoState.sourceType === "upload" ||
      state.videoState.sourceType === "local"
    ) {
      syncHtml5State(state.videoState.playing, state.videoState.currentTime, state.videoState.playbackRate);
    }
  }

  function emitSync(action, currentTime, playing, playbackRate) {
    if (state.applyingRemoteSync || Date.now() < state.syncSuppressUntil) return;
    if (!canControlPlayback()) return;
    state.videoState.playing = playing;
    state.videoState.currentTime = currentTime;
    state.videoState.playbackRate = playbackRate;
    sendWs({
      type: "sync",
      action,
      currentTime,
      playing,
      playbackRate,
    });
  }

  // YouTube IFrame Player Integration
  function ensureYouTubeApi() {
    if (window.YT && window.YT.Player) return Promise.resolve();
    if (state.ytLoadingPromise) return state.ytLoadingPromise;

    state.ytLoadingPromise = new Promise((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prev === "function") prev();
        resolve();
      };
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(tag);
    });
    return state.ytLoadingPromise;
  }

  async function loadYouTubeVideo(videoId, startSeconds, autoplay, rate) {
    await ensureYouTubeApi();
    if (!state.ytPlayer) {
      state.ytPlayer = new window.YT.Player("youtubePlayer", {
        videoId,
        playerVars: {
          autoplay: autoplay ? 1 : 0,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: () => {
            state.ytReady = true;
            syncYouTubeState(autoplay, startSeconds, rate, true);
            startYouTubePolling();
          },
          onStateChange: (ev) => {
            if (state.applyingRemoteSync || Date.now() < state.syncSuppressUntil) return;
            const YTState = window.YT.PlayerState;
            const cur = state.ytPlayer.getCurrentTime() || 0;
            const spd = state.ytPlayer.getPlaybackRate() || 1;
            if (ev.data === YTState.PLAYING) {
              emitSync("play", cur, true, spd);
            } else if (ev.data === YTState.PAUSED) {
              emitSync("pause", cur, false, spd);
            }
            updateTransportUI();
          },
        },
      });
    } else if (state.ytReady) {
      state.applyingRemoteSync = true;
      state.syncSuppressUntil = Date.now() + 1000;
      if (autoplay) {
        state.ytPlayer.loadVideoById({ videoId, startSeconds });
      } else {
        state.ytPlayer.cueVideoById({ videoId, startSeconds });
      }
      state.ytPlayer.setPlaybackRate(rate);
      setTimeout(() => {
        state.applyingRemoteSync = false;
      }, 400);
    }
  }

  function syncYouTubeState(playing, targetTime, rate, forceSeek = false) {
    if (!state.ytPlayer || !state.ytReady) return;
    state.applyingRemoteSync = true;
    state.syncSuppressUntil = Date.now() + 900;
    try {
      const cur = state.ytPlayer.getCurrentTime() || 0;
      if (forceSeek || Math.abs(cur - targetTime) > 1.1) {
        state.ytPlayer.seekTo(targetTime, true);
      }
      state.ytPlayer.setPlaybackRate(rate || 1);
      if (playing) {
        state.ytPlayer.playVideo();
      } else {
        state.ytPlayer.pauseVideo();
      }
    } catch {}
    setTimeout(() => {
      state.applyingRemoteSync = false;
    }, 300);
  }

  function startYouTubePolling() {
    clearInterval(state.ytPollTimer);
    state.ytPollTimer = setInterval(() => {
      if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
        updateTransportUI();
      }
    }, 500);
  }

  // Transport Bar Helpers
  function getActiveDuration() {
    if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
      return state.ytPlayer.getDuration() || 0;
    }
    return el.movieVideo.duration || 0;
  }

  function getActiveCurrentTime() {
    if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
      return state.ytPlayer.getCurrentTime() || 0;
    }
    return el.movieVideo.currentTime || 0;
  }

  function isActivePlaying() {
    if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady && window.YT) {
      return state.ytPlayer.getPlayerState() === window.YT.PlayerState.PLAYING;
    }
    return !el.movieVideo.paused;
  }

  function updateTransportUI() {
    const dur = getActiveDuration();
    const cur = getActiveCurrentTime();
    const playing = isActivePlaying();

    el.btnPlayPause.textContent = playing ? "⏸" : "▶";
    el.timeDisplay.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    if (dur > 0) {
      el.seekBar.value = String(Math.round((cur / dur) * 1000));
    } else {
      el.seekBar.value = "0";
    }
  }

  function handleTogglePlayPause() {
    if (!canControlPlayback()) {
      showToast("Only the host can control playback right now.");
      return;
    }
    const cur = getActiveCurrentTime();
    const rate = Number(el.playbackRate.value) || 1;

    if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
      const playing = isActivePlaying();
      if (playing) {
        state.ytPlayer.pauseVideo();
        emitSync("pause", cur, false, rate);
      } else {
        state.ytPlayer.playVideo();
        emitSync("play", cur, true, rate);
      }
      updateTransportUI();
      return;
    }

    if (el.movieVideo.paused) {
      el.movieVideo.play().catch(() => {});
      emitSync("play", cur, true, rate);
    } else {
      el.movieVideo.pause();
      emitSync("pause", cur, false, rate);
    }
    updateTransportUI();
  }

  // Reactions & Countdown
  function spawnFloatingReaction(emoji, senderName) {
    const item = document.createElement("div");
    item.className = "floating-reaction";
    item.style.left = `${12 + Math.random() * 76}%`;

    const em = document.createElement("span");
    em.className = "emoji";
    em.textContent = emoji;

    const name = document.createElement("span");
    name.className = "sender";
    name.textContent = senderName;

    item.append(em, name);
    el.reactionLayer.appendChild(item);
    setTimeout(() => item.remove(), 2700);
  }

  function runCountdownOverlay(starterName) {
    el.countdownOverlay.classList.remove("hidden");
    el.countdownSub.textContent = `${starterName} started a 3-2-1 countdown...`;
    let count = 3;
    el.countdownNumber.textContent = String(count);

    const timer = setInterval(() => {
      count -= 1;
      if (count > 0) {
        el.countdownNumber.textContent = String(count);
        el.countdownNumber.style.animation = "none";
        void el.countdownNumber.offsetWidth;
        el.countdownNumber.style.animation = "";
      } else if (count === 0) {
        el.countdownNumber.textContent = "🎬";
        el.countdownSub.textContent = "Enjoy the movie!";
        if (state.peerId === state.hostId || canControlPlayback()) {
          if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
            state.ytPlayer.playVideo();
          } else if (state.videoState.sourceType === "url" || state.videoState.sourceType === "local") {
            el.movieVideo.play().catch(() => {});
          }
          if (state.peerId === state.hostId) {
            emitSync("play", getActiveCurrentTime(), true, Number(el.playbackRate.value) || 1);
          }
        }
      } else {
        clearInterval(timer);
        el.countdownOverlay.classList.add("hidden");
      }
    }, 950);
  }

  // Chat
  function appendChatMessage(entry, skipUnread = false) {
    if (!entry) return;
    const isSelf = entry.from === state.peerId;
    const row = document.createElement("div");
    row.className = `chat-msg ${isSelf ? "self" : ""}`;

    const avatar = document.createElement("div");
    avatar.className = "chat-avatar";
    avatar.style.background = entry.color || "#ff7a59";
    avatar.textContent = (entry.name || "?").charAt(0).toUpperCase();

    const wrap = document.createElement("div");
    wrap.className = "chat-bubble-wrap";

    const meta = document.createElement("div");
    meta.className = "chat-meta";
    const sender = document.createElement("span");
    sender.className = "chat-sender";
    sender.textContent = isSelf ? "You" : entry.name;
    const time = document.createElement("span");
    const d = new Date(entry.ts || Date.now());
    time.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    meta.append(sender, time);

    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    bubble.textContent = entry.text;

    wrap.append(meta, bubble);
    row.append(avatar, wrap);
    el.chatMessages.appendChild(row);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;

    if (!skipUnread && state.activeTab !== "chat" && !isSelf) {
      state.unreadCount += 1;
      el.unreadBadge.textContent = String(state.unreadCount);
      el.unreadBadge.classList.remove("hidden");
    }
  }

  function appendSystemEvent(text) {
    const div = document.createElement("div");
    div.className = "system-event";
    div.textContent = text;
    el.chatMessages.appendChild(div);
    el.chatMessages.scrollTop = el.chatMessages.scrollHeight;
  }

  function handleRemoteTyping(msg) {
    if (msg.isTyping) {
      state.typingPeers.set(msg.from, msg.name);
    } else {
      state.typingPeers.delete(msg.from);
    }
    renderTypingIndicator();
  }

  function renderTypingIndicator() {
    const names = Array.from(state.typingPeers.values());
    if (!names.length) {
      el.typingIndicator.classList.add("hidden");
      el.typingIndicator.textContent = "";
      return;
    }
    el.typingIndicator.classList.remove("hidden");
    el.typingIndicator.textContent =
      names.length === 1 ? `${names[0]} is typing...` : `${names.join(", ")} are typing...`;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 B";
    const units = ["B", "KB", "MB", "GB"];
    let i = 0;
    let val = bytes;
    while (val >= 1024 && i < units.length - 1) {
      val /= 1024;
      i += 1;
    }
    return `${val.toFixed(i >= 2 ? 1 : 0)} ${units[i]}`;
  }

  function setSelectedUploadFile(file) {
    if (!file) return;
    state.selectedUploadFile = file;
    el.uploadSelectedName.textContent = file.name;
    el.uploadSelectedMeta.textContent = `${formatBytes(file.size)} • Ready to upload for both friends`;
    if (!el.inputUploadTitle.value.trim()) {
      el.inputUploadTitle.value = file.name.replace(/\.[^/.]+$/, "");
    }
  }

  function resetUploadUI() {
    state.activeUploadXhr = null;
    el.uploadProgressWrap.classList.add("hidden");
    el.uploadProgressBar.style.width = "0%";
    el.uploadProgressText.textContent = "Uploading... 0%";
    el.btnUploadWatchNow.disabled = false;
    el.btnUploadToQueue.disabled = false;
  }

  function uploadVideoFile(file, customTitle, mode = "play") {
    if (!file) {
      showToast("Please select a video or movie file first.");
      return;
    }
    if (window.location.protocol === "file:") {
      showToast("Start server.py and open http://localhost:8080 to upload videos.");
      return;
    }
    if (mode === "play" && !canControlPlayback()) {
      showToast("Only the host can replace the active movie. Adding to Queue instead!");
      mode = "queue";
    }
    if (state.activeUploadXhr) {
      showToast("An upload is already in progress.");
      return;
    }

    const title = (customTitle || "").trim() || file.name.replace(/\.[^/.]+$/, "") || "Uploaded Movie";
    const uploadUrl = `/api/upload?room=${encodeURIComponent(state.roomCode)}&filename=${encodeURIComponent(file.name)}`;

    el.uploadProgressWrap.classList.remove("hidden");
    el.uploadProgressBar.style.width = "0%";
    el.uploadProgressText.textContent = `Uploading 0% (0 B / ${formatBytes(file.size)})`;
    el.btnUploadWatchNow.disabled = true;
    el.btnUploadToQueue.disabled = true;

    const xhr = new XMLHttpRequest();
    state.activeUploadXhr = xhr;
    xhr.open("POST", uploadUrl, true);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
      el.uploadProgressBar.style.width = `${pct}%`;
      el.uploadProgressText.textContent = `Uploading ${pct}% (${formatBytes(ev.loaded)} / ${formatBytes(ev.total)})`;
    };

    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {}

      if (xhr.status >= 200 && xhr.status < 300 && data.url) {
        resetUploadUI();
        state.selectedUploadFile = null;
        el.uploadSelectedName.textContent = "Drop a video or movie here, or click to browse";
        el.uploadSelectedMeta.textContent = "MP4, WebM, MOV, MKV up to 2 GB — both friends watch together in sync";
        el.inputUploadTitle.value = "";

        if (mode === "queue") {
          sendWs({
            type: "queue_add",
            item: { sourceType: "upload", src: data.url, title },
          });
          showToast(`Uploaded "${title}" and added to Up Next queue!`);
        } else {
          loadVideoForRoom("upload", data.url, title);
          closeMovieModal();
          showToast(`Uploaded "${title}" — playing for everyone!`);
        }
      } else {
        resetUploadUI();
        showToast(data.error || "Upload failed. Please try again.");
      }
    };

    xhr.onerror = () => {
      resetUploadUI();
      showToast("Network error while uploading video.");
    };

    xhr.onabort = () => {
      resetUploadUI();
      showToast("Upload cancelled.");
    };

    xhr.send(file);
  }

  // Local File Loading
  function handleLocalFileSelected(file) {
    if (!file) return;
    if (state.localObjectUrl) {
      URL.revokeObjectURL(state.localObjectUrl);
    }
    state.localObjectUrl = URL.createObjectURL(file);
    el.movieVideo.src = state.localObjectUrl;
    el.movieVideo.dataset.localTitle = file.name;
    el.movieVideo.removeAttribute("data-src");
    el.localFileOverlay.classList.add("hidden");
    loadVideoForRoom("local", "", file.name);
    closeMovieModal();
    showToast(`Loaded local file "${file.name}". Your friend should pick the same file to sync!`);
  }

  function openMovieModal(tabName = "upload") {
    el.movieModal.classList.add("open");
    switchMovieModalTab(tabName);
  }

  function closeMovieModal() {
    el.movieModal.classList.remove("open");
  }

  function switchMovieModalTab(tabName) {
    document.querySelectorAll(".modal-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.mtab === tabName);
    });
    document.querySelectorAll(".mtab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `mtab-${tabName}`);
    });
  }

  // Event Bindings
  function bindEvents() {
    el.colorSwatches.addEventListener("click", (e) => {
      const btn = e.target.closest(".swatch");
      if (!btn) return;
      state.color = btn.dataset.color;
      document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      btn.classList.add("active");
    });

    el.btnGenRoom.addEventListener("click", () => {
      el.inputRoom.value = generateRoomCode();
    });

    el.joinForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      state.name = el.inputName.value.trim() || "Friend";
      state.roomCode = (el.inputRoom.value.trim() || generateRoomCode()).toUpperCase();
      localStorage.setItem("cinebond_name", state.name);
      localStorage.setItem("cinebond_color", state.color);

      el.joinModal.classList.remove("open");
      el.appShell.classList.remove("hidden");
      el.displayRoomCode.textContent = state.roomCode;
      el.localTileName.textContent = `${state.name} (You)`;
      el.localAvatarCircle.textContent = state.name.charAt(0).toUpperCase();
      el.localAvatarCircle.style.background = state.color;

      state.intentionalLeave = false;
      state.joinedAt = Date.now();
      clearInterval(state.togetherTimer);
      state.togetherTimer = setInterval(() => {
        const elapsed = (Date.now() - state.joinedAt) / 1000;
        el.watchTogetherTimer.textContent = `🍿 ${formatTime(elapsed)} together`;
      }, 1000);

      connectWebSocket();

      if (el.joinCamToggle.checked) await toggleCamera(true);
      if (el.joinMicToggle.checked) await toggleMic(true);
    });

    el.btnCopyInvite.addEventListener("click", async () => {
      const invite = new URL(window.location.href);
      invite.searchParams.set("room", state.roomCode);
      try {
        await navigator.clipboard.writeText(invite.toString());
        showToast("Invite link copied! Send it to your friend.");
      } catch {
        showToast(`Share Room Code: ${state.roomCode}`);
      }
    });

    el.btnLeaveRoom.addEventListener("click", () => {
      state.intentionalLeave = true;
      clearTimeout(state.reconnectTimer);
      clearInterval(state.togetherTimer);
      if (state.ws) state.ws.close();
      if (state.camOn) toggleCamera(false);
      if (state.micOn) toggleMic(false);
      if (state.screenSharing) stopScreenShare();
      cleanupAllPeers();
      el.appShell.classList.add("hidden");
      el.joinModal.classList.add("open");
    });

    el.btnTheaterMode.addEventListener("click", () => {
      const on = el.appShell.classList.toggle("theater-mode");
      el.btnTheaterMode.textContent = on ? "💬 Show Chat" : "🖥️ Theater";
    });

    el.btnCountdown.addEventListener("click", () => {
      if (!canControlPlayback()) {
        showToast("Only the host can start the countdown.");
        return;
      }
      sendWs({ type: "countdown" });
    });

    el.btnSyncNow.addEventListener("click", () => {
      if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
        emitSync("seek", state.ytPlayer.getCurrentTime() || 0, isActivePlaying(), Number(el.playbackRate.value) || 1);
      } else {
        emitSync("seek", el.movieVideo.currentTime || 0, !el.movieVideo.paused, el.movieVideo.playbackRate || 1);
      }
      showToast("Synced timestamp with the room!");
    });

    // HTML5 Video Events
    el.movieVideo.volume = 0.85;
    el.movieVideo.addEventListener("timeupdate", updateTransportUI);
    el.movieVideo.addEventListener("loadedmetadata", updateTransportUI);
    el.movieVideo.addEventListener("play", () => {
      updateTransportUI();
      emitSync("play", el.movieVideo.currentTime, true, el.movieVideo.playbackRate);
    });
    el.movieVideo.addEventListener("pause", () => {
      updateTransportUI();
      emitSync("pause", el.movieVideo.currentTime, false, el.movieVideo.playbackRate);
    });
    el.movieVideo.addEventListener("seeked", () => {
      updateTransportUI();
      emitSync("seek", el.movieVideo.currentTime, !el.movieVideo.paused, el.movieVideo.playbackRate);
    });

    // Transport Controls
    el.btnPlayPause.addEventListener("click", handleTogglePlayPause);

    el.seekBar.addEventListener("input", () => {
      const dur = getActiveDuration();
      if (!dur) return;
      const target = (Number(el.seekBar.value) / 1000) * dur;
      el.timeDisplay.textContent = `${formatTime(target)} / ${formatTime(dur)}`;
    });

    el.seekBar.addEventListener("change", () => {
      if (!canControlPlayback()) {
        showToast("Only the host can seek right now.");
        updateTransportUI();
        return;
      }
      const dur = getActiveDuration();
      if (!dur) return;
      const target = (Number(el.seekBar.value) / 1000) * dur;
      const playing = isActivePlaying();
      const rate = Number(el.playbackRate.value) || 1;
      if (state.videoState.sourceType === "youtube" && state.ytPlayer && state.ytReady) {
        state.ytPlayer.seekTo(target, true);
      } else {
        el.movieVideo.currentTime = target;
      }
      emitSync("seek", target, playing, rate);
    });

    el.movieVolume.addEventListener("input", () => {
      const vol = Number(el.movieVolume.value);
      el.movieVideo.volume = vol;
      el.movieVideo.muted = vol === 0;
      if (state.ytPlayer && state.ytReady) {
        state.ytPlayer.setVolume(Math.round(vol * 100));
      }
      el.btnMuteMovie.textContent = vol === 0 ? "🔇" : "🔊";
    });

    el.btnMuteMovie.addEventListener("click", () => {
      const muted = !el.movieVideo.muted;
      el.movieVideo.muted = muted;
      if (state.ytPlayer && state.ytReady) {
        if (muted) state.ytPlayer.mute();
        else state.ytPlayer.unMute();
      }
      el.btnMuteMovie.textContent = muted ? "🔇" : "🔊";
    });

    el.playbackRate.addEventListener("change", () => {
      if (!canControlPlayback()) return;
      const rate = Number(el.playbackRate.value) || 1;
      el.movieVideo.playbackRate = rate;
      if (state.ytPlayer && state.ytReady) state.ytPlayer.setPlaybackRate(rate);
      emitSync("rate", getActiveCurrentTime(), isActivePlaying(), rate);
    });

    el.btnFullscreen.addEventListener("click", () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else {
        el.playerStage.requestFullscreen().catch(() => {});
      }
    });

    // Keyboard shortcut Space to play/pause when not typing
    document.addEventListener("keydown", (e) => {
      if (e.code === "Space" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
        if (!el.joinModal.classList.contains("open") && !el.movieModal.classList.contains("open")) {
          e.preventDefault();
          handleTogglePlayPause();
        }
      }
    });

    // Reactions
    document.querySelectorAll(".react-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        sendWs({ type: "reaction", emoji: btn.dataset.emoji });
      });
    });

    // Media Buttons
    el.btnToggleCam.addEventListener("click", () => toggleCamera());
    el.btnToggleMic.addEventListener("click", () => toggleMic());
    el.btnToggleScreen.addEventListener("click", () => toggleScreenShare(false));
    el.btnQuickScreenMovie.addEventListener("click", () => toggleScreenShare(true));
    el.btnModalScreenShare.addEventListener("click", () => {
      closeMovieModal();
      toggleScreenShare(true);
    });
    el.btnOverlayScreenShare.addEventListener("click", () => toggleScreenShare(true));

    // Local File Pickers & Quick Upload
    el.btnQuickUpload.addEventListener("click", () => openMovieModal("upload"));
    el.btnQuickLocalFile.addEventListener("click", () => el.hiddenFileInput.click());
    el.btnModalPickFile.addEventListener("click", () => el.hiddenFileInput.click());
    el.btnOverlayPickFile.addEventListener("click", () => el.hiddenFileInput.click());
    el.hiddenFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      handleLocalFileSelected(file);
      e.target.value = "";
    });

    // Upload Movie Modal & Drag-and-Drop
    el.uploadDropzone.addEventListener("click", () => el.uploadFileInput.click());
    el.uploadDropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        el.uploadFileInput.click();
      }
    });
    el.uploadFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      setSelectedUploadFile(file);
      e.target.value = "";
    });
    el.uploadDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.uploadDropzone.classList.add("dragover");
    });
    el.uploadDropzone.addEventListener("dragleave", () => {
      el.uploadDropzone.classList.remove("dragover");
    });
    el.uploadDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      el.uploadDropzone.classList.remove("dragover");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      setSelectedUploadFile(file);
    });

    el.uploadForm.addEventListener("submit", (e) => {
      e.preventDefault();
      uploadVideoFile(state.selectedUploadFile, el.inputUploadTitle.value, "play");
    });
    el.btnUploadToQueue.addEventListener("click", () => {
      uploadVideoFile(state.selectedUploadFile, el.inputUploadTitle.value, "queue");
    });
    el.btnCancelUpload.addEventListener("click", () => {
      if (state.activeUploadXhr) state.activeUploadXhr.abort();
    });

    // Drag & Drop directly onto Player Stage to upload & watch on both sides
    el.playerStage.addEventListener("dragover", (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
        e.preventDefault();
        el.dropHintOverlay.classList.remove("hidden");
      }
    });
    el.playerStage.addEventListener("dragleave", (e) => {
      if (!el.playerStage.contains(e.relatedTarget)) {
        el.dropHintOverlay.classList.add("hidden");
      }
    });
    el.playerStage.addEventListener("drop", (e) => {
      e.preventDefault();
      el.dropHintOverlay.classList.add("hidden");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        setSelectedUploadFile(file);
        openMovieModal("upload");
        uploadVideoFile(file, file.name.replace(/\.[^/.]+$/, ""), "play");
      }
    });

    // Sidebar Tabs
    el.tabChat.addEventListener("click", () => {
      state.activeTab = "chat";
      state.unreadCount = 0;
      el.unreadBadge.classList.add("hidden");
      el.tabChat.classList.add("active");
      el.tabRoom.classList.remove("active");
      el.panelChat.classList.add("active");
      el.panelRoom.classList.remove("active");
    });

    el.tabRoom.addEventListener("click", () => {
      state.activeTab = "room";
      el.tabRoom.classList.add("active");
      el.tabChat.classList.remove("active");
      el.panelRoom.classList.add("active");
      el.panelChat.classList.remove("active");
    });

    // Chat Form & Quick Emojis
    document.querySelectorAll(".emoji-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        el.chatInput.value += chip.dataset.insert;
        el.chatInput.focus();
      });
    });

    el.chatInput.addEventListener("input", () => {
      sendWs({ type: "typing", isTyping: el.chatInput.value.trim().length > 0 });
      clearTimeout(state.typingTimeout);
      state.typingTimeout = setTimeout(() => {
        sendWs({ type: "typing", isTyping: false });
      }, 1800);
    });

    el.chatForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = el.chatInput.value.trim();
      if (!text) return;
      sendWs({ type: "chat", text });
      sendWs({ type: "typing", isTyping: false });
      el.chatInput.value = "";
    });

    // Host control lock toggle
    el.chkOpenControls.addEventListener("change", () => {
      sendWs({ type: "room_settings", openControls: el.chkOpenControls.checked });
    });

    // Movie Modal
    el.btnOpenMovieModal.addEventListener("click", () => openMovieModal("upload"));
    el.btnAddQueueFromModal.addEventListener("click", () => openMovieModal("upload"));
    el.btnCloseMovieModal.addEventListener("click", closeMovieModal);
    document.querySelectorAll(".modal-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchMovieModalTab(btn.dataset.mtab));
    });

    el.movieUrlForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const rawUrl = el.inputMovieUrl.value.trim();
      if (!rawUrl) return;
      const ytId = extractYouTubeId(rawUrl);
      const title = el.inputMovieTitle.value.trim() || (ytId ? "YouTube Watch Party" : "Shared Video");
      if (ytId) {
        loadVideoForRoom("youtube", ytId, title);
      } else {
        loadVideoForRoom("url", rawUrl, title);
      }
      closeMovieModal();
    });

    el.btnAddToQueue.addEventListener("click", () => {
      const rawUrl = el.inputMovieUrl.value.trim();
      if (!rawUrl) {
        showToast("Enter a video or YouTube URL first.");
        return;
      }
      const ytId = extractYouTubeId(rawUrl);
      const title = el.inputMovieTitle.value.trim() || (ytId ? "YouTube Video" : "Queued Video");
      sendWs({
        type: "queue_add",
        item: {
          sourceType: ytId ? "youtube" : "url",
          src: ytId || rawUrl,
          title,
        },
      });
      el.inputMovieUrl.value = "";
      el.inputMovieTitle.value = "";
      showToast("Added to Up Next queue!");
    });

    // Device Modal
    el.btnDevices.addEventListener("click", async () => {
      await refreshDeviceList();
      el.deviceModal.classList.add("open");
    });
    el.btnCloseDeviceModal.addEventListener("click", () => el.deviceModal.classList.remove("open"));
    el.btnApplyDevices.addEventListener("click", async () => {
      state.selectedCamId = el.selectCamera.value;
      state.selectedMicId = el.selectMic.value;
      el.deviceModal.classList.remove("open");
      if (state.camOn) await toggleCamera(true);
      if (state.micOn) {
        // Force re-acquire selected mic
        if (state.localCamStream) {
          state.localCamStream.getAudioTracks().forEach((t) => {
            t.stop();
            state.localCamStream.removeTrack(t);
          });
        }
        await toggleMic(true);
      }
      showToast("Updated camera & mic devices.");
    });
  }

  initDefaults();
  bindEvents();
})();
