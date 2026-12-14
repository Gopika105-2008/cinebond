# CineBond — Watch Movies Together, Miles Apart

A lightweight, zero-dependency watch-party web app for long-distance friends with synchronized movie playback, live WebRTC camera/mic video calls, screen/movie-tab streaming, live chat, and floating reactions.

## Features
- **Synchronized Video Player**: Play/pause, seek, playback speed, and late-joiner timestamp sync for:
  - Direct video URLs (`.mp4`, `.webm`, plus built-in open-source sample films)
  - YouTube links (`youtube.com` / `youtu.be`)
  - Screen / Movie Tab streaming with audio via WebRTC (`getDisplayMedia`)
  - Matching local video files synced between friends
- **Camera & Voice Call (WebRTC)**:
  - Switch camera on/off, mute/unmute mic, switch camera/mic devices, and see live speaking indicators
  - Mute or enlarge/pin a friend's video tile
- **Live Chat & Theater Extras**:
  - Real-time room chat, typing indicator, emoji quick-insert, and system events
  - Floating emoji reactions over the movie (`❤️`, `😂`, `🍿`, `😮`, `😭`, `🔥`)
  - Synchronized `3-2-1` movie start countdown, shared Up Next queue, and Theater Mode

## How to Run
1. Start the server (Python 3.10+ standard library, no `pip install` needed):
   ```powershell
   python watch-together/server.py --port 8080
   ```
2. Open `http://localhost:8080` in your browser.
3. Enter your name and room code (or generate one), then click **Copy Link** to invite a friend.

## Connecting with Long-Distance Friends
Browsers require **HTTPS** (or `localhost`) to grant camera and microphone permissions on remote URLs. To invite a friend over the internet, expose port `8080` with an HTTPS tunnel (for example, `cloudflared tunnel --url http://localhost:8080` or `ngrok http 8080`) and share the generated `https://...` invite link (`https://.../ ?room=YOUR-CODE`).
