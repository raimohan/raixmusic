# 🎵 RaiX Music — Node.js Edition v2.0.0

> Advanced Discord Music Bot powered by **Lavalink v4** + **Shoukaku** + **discord.js v14**  
> yt-dlp used only for MP3 downloads. Playback is fully handled by Lavalink.

<p align="center">
  <b>Developed by RaiX Development™ 2026</b><br>
  <a href="https://discord.gg/5tUh6aktZw">Discord</a> • <a href="https://raixdev.tech">Website</a>
</p>

---

## ✨ Features

### 🎵 Music Playback (via Lavalink)
- **YouTube** — search & play through Lavalink's YouTube plugin
- **Spotify** — tracks, playlists, albums (auto-searches YouTube)
- **SoundCloud, Bandcamp, Twitch** — all Lavalink-supported sources
- **Direct URLs** — stream from any HTTP audio URL
- **Queue system** — up to 500 tracks with position management
- **Autoplay** — auto-plays related songs when queue ends
- **Loop modes** — track loop, queue loop, or off
- **24/7 mode** — stays in voice channel indefinitely
- **Sleep timer** — auto-disconnect after set time

### 🎛️ Audio Effects (Lavalink Filters)
- Bassboost (14-band equalizer)
- Nightcore (timescale: speed + pitch)
- 8D Audio (rotation filter)
- Vaporwave (timescale + tremolo)
- Karaoke (vocal reduction)
- Custom Speed control (0.5x - 2.0x)
- Custom Pitch control (0.5x - 2.0x)

### 📥 Downloads (via yt-dlp)
- Download songs as high-quality MP3
- Embedded metadata & thumbnails
- DM delivery option
- Cookie support for age-restricted content

### 📂 Playlists
- Save/load/delete personal playlists
- Import from YouTube/Spotify URLs
- View playlist contents

### 🌐 Web Dashboard (Express)
- Universal admin dashboard (Mona Sans)
- White/black/purple theme
- Bot status overview (guilds, users, players, uptime, latency)
- Per-guild music settings management
- Live now playing & queue view
- Player controls (pause/resume/skip/stop/shuffle/loop)
- Top songs & listener statistics
- REST API for external integrations

### ⚙️ Server Management
- Per-server prefix customization
- DJ role system
- Request channel restriction
- Song blacklist (keyword filtering)
- Explicit content toggle
- Vote skip system with configurable threshold
- Auto-disconnect on inactivity

### 📊 Statistics
- Server-wide & personal music stats
- Top songs & top listeners leaderboards

### 🎮 Fun
- AI-powered music trivia (OpenRouter)
- ElevenLabs TTS voice announcements

---

## 📋 Requirements

- **Node.js** v20.0.0 or higher
- **Java** 17 or higher (for Lavalink)
- **Lavalink v4** server
- **yt-dlp** installed (for downloads only)
- A Discord Bot Token

### Install Lavalink

1. Download the latest Lavalink v4 JAR from [GitHub Releases](https://github.com/lavalink-devs/Lavalink/releases)
2. Place the JAR in the `lavalink/` folder
3. The `application.yml` config is already provided
4. Start Lavalink:
```bash
cd lavalink
java -jar Lavalink.jar
```

### Install yt-dlp (for downloads only)
```bash
pip install yt-dlp
```

---

## 🚀 Setup

### 1. Install Dependencies
```bash
cd raixmusic
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
```

Fill in your `.env`:
| Variable | Required | Description |
|----------|----------|-------------|
| `TOKEN` | ✅ | Discord bot token |
| `CLIENT_ID` | ✅ | Discord application ID |
| `LAVALINK_URI` | ✅ | Lavalink server URL (default: `http://localhost:2333`) |
| `LAVALINK_PASSWORD` | ✅ | Lavalink password (default: `RaixMusicNode2026`) |
| `OWNER_IDS` | ✅ | Your Discord user ID |
| `SPOTIFY_CLIENT_ID` | ❌ | Spotify Client ID |
| `SPOTIFY_CLIENT_SECRET` | ❌ | Spotify Client Secret |
| `OPENROUTER_API_KEY` | ❌ | AI trivia |
| `ELEVENLABS_API_KEY` | ❌ | TTS |
| `DASHBOARD_PORT` | ❌ | Dashboard port (default: 3000) |
| `DASHBOARD_SECRET` | ❌ | Dashboard auth secret |

### 3. Start Lavalink (first terminal)
```bash
cd lavalink
java -jar Lavalink.jar
```

### 4. Start the Bot (second terminal)
```bash
npm start
```

### 5. Access Dashboard
Open `http://localhost:3000` in your browser.  
For guild pages: `http://localhost:3000/guild/{guildId}?secret=your_dashboard_secret`

---

## 📁 Project Structure

```
music node/
├── index.js                    # Entry point + dashboard startup
├── package.json
├── config.yml                  # Bot configuration
├── youtube.txt                 # YouTube cookies (for yt-dlp downloads)
├── .env                        # Environment variables
├── data/                       # SQLite database (auto-created)
├── lavalink/
│   └── application.yml         # Lavalink v4 config
└── src/
    ├── client.js               # Extended Discord.js client + Shoukaku init
    ├── deploy-commands.js      # Slash command registration
    ├── commands/
    │   ├── music.js            # 21 core music commands
    │   ├── filters.js          # 9 audio filter commands
    │   ├── playlist.js         # 6 playlist commands
    │   ├── download.js         # 2 download commands (yt-dlp)
    │   ├── admin.js            # 11 admin/settings commands
    │   ├── stats.js            # 2 stats commands
    │   └── fun.js              # 5 fun/general commands
    ├── events/
    │   ├── ready.js
    │   ├── messageCreate.js    # Prefix command handler
    │   ├── interactionCreate.js # Slash + button handler
    │   └── voiceStateUpdate.js # Auto-disconnect logic
    ├── player/
    │   ├── PlayerManager.js    # Lavalink player engine (Shoukaku)
    │   └── buttons.js          # Discord button controls
    ├── dashboard/
    │   ├── server.js           # Express dashboard API + routes
    │   └── public/
    │       ├── index.html      # Dashboard UI
    │       ├── styles.css      # White/black/purple Mona Sans theme
    │       └── app.js          # Dashboard client logic
    └── utils/
        ├── config.js           # YAML config loader
        ├── database.js         # SQLite database layer
        ├── spotify.js          # Spotify API wrapper
        └── helpers.js          # Utility functions
```

---

## 🎵 Commands (56 Total)

### Music (21)
| Command | Aliases | Description |
|---------|---------|-------------|
| `play` | `p` | Play a song (YouTube/Spotify/URL) |
| `pause` | — | Pause current track |
| `resume` | `unpause` | Resume paused track |
| `skip` | `s`, `fs` | Skip current track |
| `stop` | `dc`, `leave` | Stop and disconnect |
| `queue` | `q` | View the queue |
| `nowplaying` | `np`, `now` | Show current track |
| `volume` | `vol`, `v` | Set volume (1-150) |
| `loop` | `lp` | Cycle: off → track → queue |
| `shuffle` | `sh` | Shuffle the queue |
| `seek` | — | Seek to position (1:30) |
| `join` | `connect`, `j` | Join voice channel |
| `disconnect` | `dis` | Disconnect from voice |
| `autoplay` | `ap` | Toggle autoplay |
| `replay` | `restart` | Replay from start |
| `search` | `find` | Search & pick result |
| `voteskip` | `vs` | Start vote skip |
| `sleeptimer` | `sleep` | Set sleep timer |
| `247` | `stay` | Toggle 24/7 mode |
| `clearqueue` | `cq` | Clear the queue |
| `remove` | `rm` | Remove track by position |

### Filters (9)
`filter` `clearfilter` `bassboost` `nightcore` `8d` `vaporwave` `karaoke` `speed` `pitch`

### Playlists (6)
`plsave` `plload` `pllist` `plview` `pldelete` `plimport`

### Downloads (2)
`download` `downloaddm`

### Admin (11)
`settings` `prefix` `djrole` `requestchannel` `blacklistsong` `toggleexplicit` `maxqueue` `defaultvolume` `voteskipthreshold` `toggleannounce` `autodisconnect`

### Stats (2)
`musicstats` `mystats`

### Fun/General (5)
`trivia` `tts` `help` `ping` `botinfo`

---

## 📜 License
Developed by **RaiX Development™** — 2026
