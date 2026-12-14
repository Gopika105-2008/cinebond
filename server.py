"""Zero-dependency HTTP + WebSocket signaling and sync server for CineBond Watch Party."""

from __future__ import annotations

import argparse
import asyncio
import base64
from dataclasses import dataclass, field
import hashlib
from itertools import cycle
import json
import mimetypes
import os
from pathlib import Path
import shutil
import struct
import time
import urllib.parse
import uuid

BASE_DIR = Path(__file__).resolve().parent
UPLOADS_DIR = BASE_DIR / "uploads"
WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB
ALLOWED_VIDEO_EXTS = {".mp4", ".webm", ".mkv", ".mov", ".m4v", ".ogv", ".ogg", ".avi"}

DEFAULT_VIDEO_STATE = {
    "sourceType": "url",
    "src": "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
    "title": "Big Buck Bunny (Sample Movie)",
    "playing": False,
    "currentTime": 0.0,
    "playbackRate": 1.0,
    "updatedAt": 0.0,
}


@dataclass
class Peer:
    peer_id: str
    name: str
    color: str
    room_code: str
    reader: asyncio.StreamReader
    writer: asyncio.StreamWriter
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    cam_on: bool = False
    mic_on: bool = False
    screen_sharing: bool = False
    closed: bool = False

    def public_info(self, host_id: str) -> dict:
        return {
            "id": self.peer_id,
            "name": self.name,
            "color": self.color,
            "camOn": self.cam_on,
            "micOn": self.mic_on,
            "screenSharing": self.screen_sharing,
            "isHost": self.peer_id == host_id,
        }


@dataclass
class Room:
    code: str
    host_id: str
    open_controls: bool = True
    peers: dict[str, Peer] = field(default_factory=dict)
    video_state: dict = field(default_factory=lambda: dict(DEFAULT_VIDEO_STATE))
    queue: list[dict] = field(default_factory=list)
    chat_history: list[dict] = field(default_factory=list)


ROOMS: dict[str, Room] = {}


def make_ws_frame(payload: bytes, opcode: int = 0x1) -> bytes:
    header = bytearray([0x80 | opcode])
    length = len(payload)
    if length < 126:
        header.append(length)
    elif length < 65536:
        header.append(126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", length))
    return bytes(header) + payload


async def send_ws_json(peer: Peer, data: dict) -> None:
    if peer.closed:
        return
    frame = make_ws_frame(json.dumps(data, separators=(",", ":")).encode("utf-8"), 0x1)
    async with peer.send_lock:
        if peer.closed:
            return
        try:
            peer.writer.write(frame)
            await peer.writer.drain()
        except Exception:
            peer.closed = True


async def send_ws_control(peer: Peer, opcode: int, payload: bytes = b"") -> None:
    if peer.closed:
        return
    frame = make_ws_frame(payload[:125], opcode)
    async with peer.send_lock:
        if peer.closed:
            return
        try:
            peer.writer.write(frame)
            await peer.writer.drain()
        except Exception:
            peer.closed = True


async def broadcast_room(room: Room, data: dict, exclude_id: str | None = None) -> None:
    targets = [p for pid, p in list(room.peers.items()) if pid != exclude_id and not p.closed]
    if targets:
        await asyncio.gather(*(send_ws_json(p, data) for p in targets), return_exceptions=True)


def unmask_payload(payload: bytes, mask: bytes) -> bytes:
    n = len(payload)
    if n == 0:
        return b""
    if n < 64:
        return bytes(b ^ m for b, m in zip(payload, cycle(mask)))
    repeated_mask = (mask * ((n // 4) + 1))[:n]
    return (int.from_bytes(payload, "big") ^ int.from_bytes(repeated_mask, "big")).to_bytes(n, "big")


async def read_ws_message(reader: asyncio.StreamReader, peer_ref: list[Peer | None]) -> tuple[int, bytes] | None:
    """Read one complete WebSocket message (handling fragmentation and ping/pong)."""
    fragments: list[bytes] = []
    message_opcode: int | None = None

    while True:
        try:
            head = await reader.readexactly(2)
        except (asyncio.IncompleteReadError, ConnectionResetError, OSError):
            return None

        b1, b2 = head[0], head[1]
        fin = bool(b1 & 0x80)
        opcode = b1 & 0x0F
        masked = bool(b2 & 0x80)
        length = b2 & 0x7F

        if length == 126:
            try:
                length = struct.unpack("!H", await reader.readexactly(2))[0]
            except (asyncio.IncompleteReadError, ConnectionResetError, OSError):
                return None
        elif length == 127:
            try:
                length = struct.unpack("!Q", await reader.readexactly(8))[0]
            except (asyncio.IncompleteReadError, ConnectionResetError, OSError):
                return None

        # Reject absurdly huge payloads (> 4 MB) to protect memory
        if length > 4 * 1024 * 1024:
            return None

        mask = b""
        if masked:
            try:
                mask = await reader.readexactly(4)
            except (asyncio.IncompleteReadError, ConnectionResetError, OSError):
                return None

        try:
            payload = await reader.readexactly(length) if length else b""
        except (asyncio.IncompleteReadError, ConnectionResetError, OSError):
            return None

        if masked and payload:
            payload = unmask_payload(payload, mask)

        # Control frames (can appear between fragments)
        if opcode == 0x8:  # Close
            if peer_ref[0] is not None:
                await send_ws_control(peer_ref[0], 0x8)
            return None
        if opcode == 0x9:  # Ping -> Pong
            if peer_ref[0] is not None:
                await send_ws_control(peer_ref[0], 0xA, payload)
            continue
        if opcode == 0xA:  # Pong
            continue

        if opcode != 0x0:
            message_opcode = opcode
        fragments.append(payload)

        if fin:
            return (message_opcode if message_opcode is not None else 0x1, b"".join(fragments))


def sanitize_room_code(raw: str) -> str:
    cleaned = "".join(ch for ch in raw.upper() if ch.isalnum() or ch in "-_")
    return cleaned[:24] or f"CINE-{uuid.uuid4().hex[:4].upper()}"


def current_estimated_time(video_state: dict) -> float:
    t = float(video_state.get("currentTime") or 0.0)
    if video_state.get("playing") and video_state.get("updatedAt"):
        elapsed = max(0.0, time.time() - float(video_state["updatedAt"]))
        rate = float(video_state.get("playbackRate") or 1.0)
        t += elapsed * rate
    return t


def can_control_playback(room: Room, peer: Peer) -> bool:
    return room.open_controls or peer.peer_id == room.host_id


async def handle_ws_message(peer: Peer, msg: dict) -> None:
    room = ROOMS.get(peer.room_code)
    if not room:
        return

    msg_type = msg.get("type")

    if msg_type == "webrtc_signal":
        target_id = msg.get("to")
        target = room.peers.get(target_id)
        if target and not target.closed:
            await send_ws_json(
                target,
                {
                    "type": "webrtc_signal",
                    "from": peer.peer_id,
                    "signal": msg.get("signal"),
                },
            )
        return

    if msg_type == "media_state":
        peer.cam_on = bool(msg.get("camOn", peer.cam_on))
        peer.mic_on = bool(msg.get("micOn", peer.mic_on))
        peer.screen_sharing = bool(msg.get("screenSharing", peer.screen_sharing))
        await broadcast_room(
            room,
            {
                "type": "peer_media_state",
                "peerId": peer.peer_id,
                "camOn": peer.cam_on,
                "micOn": peer.mic_on,
                "screenSharing": peer.screen_sharing,
            },
            exclude_id=peer.peer_id,
        )
        return

    if msg_type == "chat":
        text = str(msg.get("text", "")).strip()
        if not text:
            return
        entry = {
            "id": uuid.uuid4().hex[:10],
            "from": peer.peer_id,
            "name": peer.name,
            "color": peer.color,
            "text": text[:1500],
            "ts": int(time.time() * 1000),
            "kind": "user",
        }
        room.chat_history.append(entry)
        if len(room.chat_history) > 100:
            room.chat_history = room.chat_history[-100:]
        await broadcast_room(room, {"type": "chat", "message": entry})
        return

    if msg_type == "typing":
        await broadcast_room(
            room,
            {
                "type": "typing",
                "from": peer.peer_id,
                "name": peer.name,
                "isTyping": bool(msg.get("isTyping")),
            },
            exclude_id=peer.peer_id,
        )
        return

    if msg_type == "reaction":
        emoji = str(msg.get("emoji", "")).strip()[:8]
        if emoji:
            await broadcast_room(
                room,
                {
                    "type": "reaction",
                    "from": peer.peer_id,
                    "name": peer.name,
                    "emoji": emoji,
                },
            )
        return

    if msg_type == "countdown":
        if not can_control_playback(room, peer):
            return
        await broadcast_room(
            room,
            {
                "type": "countdown",
                "from": peer.peer_id,
                "name": peer.name,
            },
        )
        return

    if msg_type == "video_change":
        if not can_control_playback(room, peer):
            await send_ws_json(peer, {"type": "notice", "text": "Only the host can change the movie right now."})
            return
        source_type = str(msg.get("sourceType", "url"))
        src = str(msg.get("src", ""))[:2000]
        title = str(msg.get("title", "Shared Video"))[:160]
        room.video_state = {
            "sourceType": source_type,
            "src": src,
            "title": title,
            "playing": bool(msg.get("playing", False)),
            "currentTime": float(msg.get("currentTime", 0.0)),
            "playbackRate": float(msg.get("playbackRate", 1.0)),
            "updatedAt": time.time(),
            "changedBy": peer.name,
        }
        await broadcast_room(
            room,
            {
                "type": "video_change",
                "from": peer.peer_id,
                "name": peer.name,
                "videoState": room.video_state,
            },
        )
        return

    if msg_type == "sync":
        if not can_control_playback(room, peer):
            return
        action = str(msg.get("action", "heartbeat"))
        cur_time = float(msg.get("currentTime", current_estimated_time(room.video_state)))
        playing = bool(msg.get("playing", room.video_state["playing"]))
        rate = float(msg.get("playbackRate", room.video_state["playbackRate"]))
        room.video_state["currentTime"] = cur_time
        room.video_state["playing"] = playing
        room.video_state["playbackRate"] = rate
        room.video_state["updatedAt"] = time.time()
        await broadcast_room(
            room,
            {
                "type": "sync",
                "from": peer.peer_id,
                "name": peer.name,
                "action": action,
                "currentTime": cur_time,
                "playing": playing,
                "playbackRate": rate,
                "serverTime": room.video_state["updatedAt"],
            },
            exclude_id=peer.peer_id,
        )
        return

    if msg_type == "room_settings":
        if peer.peer_id != room.host_id:
            return
        if "openControls" in msg:
            room.open_controls = bool(msg["openControls"])
            await broadcast_room(
                room,
                {
                    "type": "room_settings",
                    "openControls": room.open_controls,
                    "changedBy": peer.name,
                },
            )
        return

    if msg_type == "queue_add":
        item = msg.get("item")
        if isinstance(item, dict) and item.get("src"):
            entry = {
                "id": uuid.uuid4().hex[:8],
                "sourceType": str(item.get("sourceType", "url")),
                "src": str(item.get("src"))[:2000],
                "title": str(item.get("title", "Queued Video"))[:160],
                "addedBy": peer.name,
            }
            room.queue.append(entry)
            if len(room.queue) > 30:
                room.queue = room.queue[-30:]
            await broadcast_room(room, {"type": "queue_update", "queue": room.queue})
        return

    if msg_type == "queue_remove":
        item_id = msg.get("id")
        room.queue = [q for q in room.queue if q.get("id") != item_id]
        await broadcast_room(room, {"type": "queue_update", "queue": room.queue})
        return

    if msg_type == "queue_play":
        if not can_control_playback(room, peer):
            return
        item_id = msg.get("id")
        picked = next((q for q in room.queue if q.get("id") == item_id), None)
        if picked:
            room.queue = [q for q in room.queue if q.get("id") != item_id]
            room.video_state = {
                "sourceType": picked["sourceType"],
                "src": picked["src"],
                "title": picked["title"],
                "playing": True,
                "currentTime": 0.0,
                "playbackRate": 1.0,
                "updatedAt": time.time(),
                "changedBy": peer.name,
            }
            await broadcast_room(room, {"type": "queue_update", "queue": room.queue})
            await broadcast_room(
                room,
                {
                    "type": "video_change",
                    "from": peer.peer_id,
                    "name": peer.name,
                    "videoState": room.video_state,
                },
            )


async def handle_websocket(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, headers: dict[str, str]) -> None:
    ws_key = headers.get("sec-websocket-key", "")
    if not ws_key:
        writer.close()
        return

    accept_val = base64.b64encode(hashlib.sha1((ws_key + WS_MAGIC).encode("ascii")).digest()).decode("ascii")
    response = (
        "HTTP/1.1 101 Switching Protocols\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Accept: {accept_val}\r\n\r\n"
    )
    writer.write(response.encode("ascii"))
    await writer.drain()

    peer: Peer | None = None
    peer_ref: list[Peer | None] = [None]

    try:
        while True:
            frame = await read_ws_message(reader, peer_ref)
            if frame is None:
                break
            opcode, raw = frame
            if opcode != 0x1:
                continue
            try:
                msg = json.loads(raw.decode("utf-8"))
            except Exception:
                continue

            if peer is None:
                if msg.get("type") != "join":
                    continue
                room_code = sanitize_room_code(str(msg.get("room", "")))
                name = str(msg.get("name", "Friend")).strip()[:28] or "Friend"
                color = str(msg.get("color", "#ff7a59"))[:16]
                peer_id = uuid.uuid4().hex[:10]

                room = ROOMS.get(room_code)
                if room is None:
                    room = Room(code=room_code, host_id=peer_id)
                    room.video_state["updatedAt"] = time.time()
                    ROOMS[room_code] = room

                peer = Peer(
                    peer_id=peer_id,
                    name=name,
                    color=color,
                    room_code=room_code,
                    reader=reader,
                    writer=writer,
                )
                peer_ref[0] = peer
                room.peers[peer_id] = peer

                snapshot_video = dict(room.video_state)
                snapshot_video["currentTime"] = current_estimated_time(room.video_state)
                snapshot_video["serverTime"] = time.time()

                await send_ws_json(
                    peer,
                    {
                        "type": "welcome",
                        "peerId": peer_id,
                        "room": room_code,
                        "hostId": room.host_id,
                        "openControls": room.open_controls,
                        "peers": [p.public_info(room.host_id) for p in room.peers.values()],
                        "videoState": snapshot_video,
                        "queue": room.queue,
                        "chatHistory": room.chat_history[-50:],
                    },
                )
                await broadcast_room(
                    room,
                    {
                        "type": "peer_joined",
                        "peer": peer.public_info(room.host_id),
                    },
                    exclude_id=peer_id,
                )
            else:
                await handle_ws_message(peer, msg)
    finally:
        if peer is not None:
            peer.closed = True
            room = ROOMS.get(peer.room_code)
            if room and peer.peer_id in room.peers:
                del room.peers[peer.peer_id]
                if not room.peers:
                    ROOMS.pop(peer.room_code, None)
                    shutil.rmtree(UPLOADS_DIR / peer.room_code, ignore_errors=True)
                else:
                    new_host_id = room.host_id
                    if room.host_id == peer.peer_id:
                        new_host_id = next(iter(room.peers))
                        room.host_id = new_host_id
                    await broadcast_room(
                        room,
                        {
                            "type": "peer_left",
                            "peerId": peer.peer_id,
                            "name": peer.name,
                            "hostId": new_host_id,
                        },
                    )
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass


async def send_http_response(
    writer: asyncio.StreamWriter,
    status: str,
    content_type: str,
    body: bytes,
) -> None:
    headers = (
        f"HTTP/1.1 {status}\r\n"
        f"Content-Type: {content_type}\r\n"
        f"Content-Length: {len(body)}\r\n"
        "Cache-Control: no-cache\r\n"
        "Connection: close\r\n\r\n"
    )
    writer.write(headers.encode("ascii") + body)
    await writer.drain()
    writer.close()


def sanitize_filename(raw_name: str) -> str:
    base = Path(raw_name).name
    cleaned = "".join(ch if (ch.isalnum() or ch in ".-_ ") else "_" for ch in base).strip(" .")
    if not cleaned:
        cleaned = "movie.mp4"
    ext = Path(cleaned).suffix.lower()
    if ext not in ALLOWED_VIDEO_EXTS:
        cleaned = f"{Path(cleaned).stem or 'movie'}.mp4"
    return cleaned[:120]


def parse_range_header(range_header: str, total_size: int) -> tuple[int, int] | None:
    if not range_header.startswith("bytes=") or total_size <= 0:
        return None
    spec = range_header[6:].split(",")[0].strip()
    if "-" not in spec:
        return None
    start_str, end_str = spec.split("-", 1)
    try:
        if start_str == "":
            suffix_len = int(end_str)
            if suffix_len <= 0:
                return None
            start = max(0, total_size - suffix_len)
            end = total_size - 1
        else:
            start = int(start_str)
            end = int(end_str) if end_str else total_size - 1
            if start < 0 or start >= total_size or end < start:
                return None
            end = min(end, total_size - 1)
        return start, end
    except ValueError:
        return None


async def handle_upload(
    reader: asyncio.StreamReader,
    writer: asyncio.StreamWriter,
    parsed: urllib.parse.ParseResult,
    headers: dict[str, str],
) -> None:
    qs = urllib.parse.parse_qs(parsed.query)
    raw_room = headers.get("x-room-code") or qs.get("room", [""])[0]
    raw_name = headers.get("x-file-name") or qs.get("filename", ["movie.mp4"])[0]
    raw_name = urllib.parse.unquote(raw_name)

    room_code = sanitize_room_code(raw_room)
    try:
        content_length = int(headers.get("content-length", "0"))
    except ValueError:
        content_length = 0

    if content_length <= 0 or content_length > MAX_UPLOAD_BYTES:
        await send_http_response(
            writer,
            "400 Bad Request",
            "application/json; charset=utf-8",
            json.dumps({"error": "Invalid or oversized file (max 2 GB)."}).encode("utf-8"),
        )
        return

    safe_name = sanitize_filename(raw_name)
    stored_name = f"{uuid.uuid4().hex[:8]}_{safe_name}"
    room_dir = (UPLOADS_DIR / room_code).resolve()
    try:
        room_dir.relative_to(UPLOADS_DIR.resolve())
    except ValueError:
        await send_http_response(writer, "403 Forbidden", "text/plain", b"Forbidden")
        return

    room_dir.mkdir(parents=True, exist_ok=True)
    dest_path = room_dir / stored_name

    remaining = content_length
    written = 0
    try:
        with dest_path.open("wb") as fh:
            while remaining > 0:
                chunk = await asyncio.wait_for(reader.read(min(65536, remaining)), timeout=30.0)
                if not chunk:
                    raise EOFError("Client disconnected during upload")
                fh.write(chunk)
                written += len(chunk)
                remaining -= len(chunk)
    except Exception:
        dest_path.unlink(missing_ok=True)
        try:
            await send_http_response(
                writer,
                "499 Client Closed Request",
                "application/json; charset=utf-8",
                json.dumps({"error": "Upload interrupted"}).encode("utf-8"),
            )
        except Exception:
            writer.close()
        return

    url_path = f"/uploads/{urllib.parse.quote(room_code)}/{urllib.parse.quote(stored_name)}"
    payload = {
        "url": url_path,
        "title": Path(safe_name).stem or safe_name,
        "filename": safe_name,
        "size": written,
        "room": room_code,
    }
    await send_http_response(
        writer,
        "200 OK",
        "application/json; charset=utf-8",
        json.dumps(payload).encode("utf-8"),
    )


async def stream_file_response(
    writer: asyncio.StreamWriter,
    target: Path,
    content_type: str,
    method: str,
    headers: dict[str, str],
) -> None:
    total_size = target.stat().st_size
    range_header = headers.get("range")
    start, end = 0, max(0, total_size - 1)
    status = "200 OK"
    extra_headers = ""

    if range_header:
        parsed_range = parse_range_header(range_header, total_size)
        if parsed_range is None:
            resp = (
                "HTTP/1.1 416 Range Not Satisfiable\r\n"
                f"Content-Range: bytes */{total_size}\r\n"
                "Connection: close\r\n\r\n"
            )
            writer.write(resp.encode("ascii"))
            await writer.drain()
            writer.close()
            return
        start, end = parsed_range
        status = "206 Partial Content"
        extra_headers = f"Content-Range: bytes {start}-{end}/{total_size}\r\n"

    content_len = (end - start + 1) if total_size > 0 else 0
    resp_head = (
        f"HTTP/1.1 {status}\r\n"
        f"Content-Type: {content_type}\r\n"
        f"Content-Length: {content_len}\r\n"
        "Accept-Ranges: bytes\r\n"
        "X-Content-Type-Options: nosniff\r\n"
        "Cache-Control: no-cache\r\n"
        f"{extra_headers}"
        "Connection: close\r\n\r\n"
    )
    writer.write(resp_head.encode("ascii"))
    await writer.drain()

    if method == "HEAD" or content_len == 0:
        writer.close()
        return

    try:
        with target.open("rb") as fh:
            fh.seek(start)
            remaining = content_len
            while remaining > 0:
                chunk = fh.read(min(65536, remaining))
                if not chunk:
                    break
                writer.write(chunk)
                await writer.drain()
                remaining -= len(chunk)
    except (ConnectionResetError, BrokenPipeError, OSError):
        pass
    finally:
        try:
            writer.close()
        except Exception:
            pass


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    try:
        raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=15.0)
    except Exception:
        writer.close()
        return

    lines = raw_head.decode("iso-8859-1", errors="replace").split("\r\n")
    if not lines or " " not in lines[0]:
        writer.close()
        return

    parts = lines[0].split(" ")
    if len(parts) < 2:
        writer.close()
        return
    method, raw_target = parts[0].upper(), parts[1]

    headers: dict[str, str] = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()

    parsed = urllib.parse.urlparse(raw_target)
    path = urllib.parse.unquote(parsed.path)

    if path == "/ws" and headers.get("upgrade", "").lower() == "websocket":
        await handle_websocket(reader, writer, headers)
        return

    if path == "/api/upload" and method == "POST":
        await handle_upload(reader, writer, parsed, headers)
        return

    if method not in ("GET", "HEAD"):
        await send_http_response(writer, "405 Method Not Allowed", "text/plain", b"Method Not Allowed")
        return

    if path == "/health":
        payload = json.dumps({"status": "ok", "rooms": len(ROOMS)}).encode("utf-8")
        await send_http_response(writer, "200 OK", "application/json; charset=utf-8", payload)
        return

    if path == "/api/room":
        qs = urllib.parse.parse_qs(parsed.query)
        code = sanitize_room_code(qs.get("code", [""])[0])
        room = ROOMS.get(code)
        info = {
            "code": code,
            "exists": room is not None,
            "memberCount": len(room.peers) if room else 0,
            "title": room.video_state.get("title", "") if room else "",
        }
        await send_http_response(
            writer,
            "200 OK",
            "application/json; charset=utf-8",
            json.dumps(info).encode("utf-8"),
        )
        return

    rel_path = "index.html" if path in ("", "/") else path.lstrip("/")
    target = (BASE_DIR / rel_path).resolve()
    try:
        target.relative_to(BASE_DIR)
    except ValueError:
        await send_http_response(writer, "403 Forbidden", "text/plain", b"Forbidden")
        return

    if not target.is_file():
        await send_http_response(writer, "404 Not Found", "text/plain", b"Not Found")
        return

    mime, _ = mimetypes.guess_type(str(target))
    content_type = mime or "application/octet-stream"
    if content_type.startswith("text/") or content_type in ("application/javascript", "application/json"):
        content_type += "; charset=utf-8"

    await stream_file_response(writer, target, content_type, method, headers)


async def run_server(host: str, port: int) -> None:
    server = await asyncio.start_server(handle_client, host, port)
    addrs = ", ".join(str(sock.getsockname()) for sock in server.sockets)
    print(f"CineBond server listening on http://{host}:{port} ({addrs})", flush=True)
    async with server:
        await server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description="CineBond Watch Together Server")
    parser.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")))
    args = parser.parse_args()
    try:
        asyncio.run(run_server(args.host, args.port))
    except KeyboardInterrupt:
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
