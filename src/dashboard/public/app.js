/* ═══════════════════════════════════════════════════
   Mnyelle Music — Dashboard Application
   Multi-page: Home / Servers with detail view
   ═══════════════════════════════════════════════════ */

const state = {
    secret: localStorage.getItem('mnyelle.dashboard.secret') || '',
    guilds: [],
    selectedGuildId: null,
    currentPage: 'home',
    overview: null,
    guildDetail: null,
    history: [],
};

// ═══════ DOM References ═══════
const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

const el = {
    secretInput: $('secretInput'),
    saveSecretBtn: $('saveSecretBtn'),
    refreshBtn: $('refreshBtn'),
    refreshServersBtn: $('refreshServersBtn'),
    backToServersBtn: $('backToServersBtn'),
    overviewCards: $('overviewCards'),
    botTag: $('botTag'),
    botConnectedAt: $('botConnectedAt'),
    botUptime: $('botUptime'),
    botPing: $('botPing'),
    botStatusBadge: $('botStatusBadge'),
    quickServerList: $('quickServerList'),
    serversTitle: $('serversTitle'),
    serversSubtitle: $('serversSubtitle'),
    serverGrid: $('serverGrid'),
    serverListView: $('serverListView'),
    serverDetailView: $('serverDetailView'),
    serverDetailHeader: $('serverDetailHeader'),
    nowPlayingContent: $('nowPlayingContent'),
    serverStatsContent: $('serverStatsContent'),
    prefixInput: $('prefixInput'),
    volumeInput: $('volumeInput'),
    maxQueueInput: $('maxQueueInput'),
    voteSkipInput: $('voteSkipInput'),
    explicitToggle: $('explicitToggle'),
    announceToggle: $('announceToggle'),
    mode247Toggle: $('mode247Toggle'),
    autoDcToggle: $('autoDcToggle'),
    saveSettingsBtn: $('saveSettingsBtn'),
    loopSelect: $('loopSelect'),
    setLoopBtn: $('setLoopBtn'),
    historyList: $('historyList'),
    queueNowPlaying: $('queueNowPlaying'),
    queueList: $('queueList'),
    blacklistInput: $('blacklistInput'),
    addBlacklistBtn: $('addBlacklistBtn'),
    clearBlacklistBtn: $('clearBlacklistBtn'),
    blacklistItems: $('blacklistItems'),
    statusText: $('statusText'),
};

// ═══════ Utilities ═══════
function setStatus(text, isError = false) {
    el.statusText.textContent = text;
    el.statusText.style.color = isError ? '#ef4444' : '#6d28d9';
    if (text) setTimeout(() => { if (el.statusText.textContent === text) el.statusText.textContent = ''; }, 5000);
}

async function api(path, options = {}) {
    const headers = {
        'Content-Type': 'application/json',
        'x-dashboard-secret': state.secret,
        ...(options.headers || {}),
    };
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
}

function formatDuration(ms = 0) {
    const total = Math.floor(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function formatUptime(ms) {
    const d = Math.floor(ms / 86400000);
    const h = Math.floor((ms % 86400000) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

function timeAgo(unixSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const diff = now - unixSeconds;
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
}

function truncate(str, max = 50) {
    if (!str) return '';
    return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

function escapeHtml(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
}

// ═══════ Navigation ═══════
function navigateTo(page) {
    state.currentPage = page;
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const target = document.getElementById(`page-${page}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav-item').forEach(n => {
        n.classList.toggle('active', n.dataset.page === page);
    });
}

function showServerList() {
    el.serverListView.hidden = false;
    el.serverDetailView.hidden = true;
    el.backToServersBtn.hidden = true;
    el.serversTitle.textContent = 'Servers';
    el.serversSubtitle.textContent = `${state.guilds.length} connected servers`;
    state.selectedGuildId = null;
}

function showServerDetail(guildId) {
    state.selectedGuildId = guildId;
    el.serverListView.hidden = true;
    el.serverDetailView.hidden = false;
    el.backToServersBtn.hidden = false;

    // Reset to status tab
    switchTab('status');

    loadGuildDetail();
}

function switchTab(tabName) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tabName}`));

    // Lazy load history
    if (tabName === 'history' && state.selectedGuildId) loadHistory();
}

// ═══════ Renderers ═══════
function renderOverview(data) {
    state.overview = data;
    const uptimeMs = data.uptimeMs || 0;

    const cards = [
        { label: 'Guilds', value: data.guildCount, icon: '🏠' },
        { label: 'Users', value: data.userCount.toLocaleString(), icon: '👥' },
        { label: 'Players', value: data.activePlayers, icon: '🎵' },
        { label: 'Latency', value: `${data.ping}ms`, icon: '📡' },
        { label: 'Uptime', value: formatUptime(uptimeMs), icon: '⏱' },
    ];

    el.overviewCards.innerHTML = cards.map(c => `
        <article class="stat-card">
            <span class="stat-icon">${c.icon}</span>
            <h3>${c.label}</h3>
            <div class="stat-value">${c.value}</div>
        </article>
    `).join('');

    // Bot status card
    el.botTag.textContent = data.botTag || '—';
    el.botPing.textContent = `${data.ping}ms`;
    el.botUptime.textContent = formatUptime(uptimeMs);
    el.botConnectedAt.textContent = data.connectedAt
        ? new Date(data.connectedAt).toLocaleString()
        : '—';
}

function renderQuickServerList(guilds) {
    if (!guilds.length) {
        el.quickServerList.innerHTML = '<li class="empty-state"><div class="empty-icon">🔇</div>No servers connected</li>';
        return;
    }

    el.quickServerList.innerHTML = guilds.slice(0, 8).map(g => {
        const iconHtml = g.icon
            ? `<img src="${g.icon}" alt="" />`
            : escapeHtml(g.name.charAt(0));
        const playing = g.nowPlaying
            ? `♪ ${escapeHtml(truncate(g.nowPlaying.title, 28))}`
            : `${g.memberCount} members`;

        return `
            <li class="quick-server-item" data-guild="${g.id}">
                <div class="quick-server-icon">${iconHtml}</div>
                <div class="quick-server-info">
                    <strong>${escapeHtml(g.name)}</strong>
                    <small>${playing}</small>
                </div>
                ${g.hasPlayer ? '<span class="badge badge-playing">Playing</span>' : ''}
            </li>
        `;
    }).join('');

    el.quickServerList.querySelectorAll('.quick-server-item').forEach(item => {
        item.addEventListener('click', () => {
            navigateTo('servers');
            showServerDetail(item.dataset.guild);
        });
    });
}

function renderServerGrid(guilds) {
    if (!guilds.length) {
        el.serverGrid.innerHTML = '<div class="empty-state"><div class="empty-icon">🔇</div>No servers found</div>';
        return;
    }

    el.serverGrid.innerHTML = guilds.map(g => {
        const iconHtml = g.icon
            ? `<img src="${g.icon}" alt="" />`
            : escapeHtml(g.name.charAt(0));
        const npHtml = g.nowPlaying
            ? `<div class="server-card-now-playing"><span class="pulse"></span> ${escapeHtml(truncate(g.nowPlaying.title, 35))}</div>`
            : `<div class="server-card-idle">No active playback</div>`;

        return `
            <div class="server-card" data-guild="${g.id}">
                <div class="server-card-top">
                    <div class="server-icon">${iconHtml}</div>
                    <div class="server-card-info">
                        <h3>${escapeHtml(g.name)}</h3>
                        <p>${g.memberCount} members</p>
                    </div>
                    ${g.hasPlayer ? '<span class="badge badge-playing">Playing</span>' : '<span class="badge badge-idle">Idle</span>'}
                </div>
                ${npHtml}
            </div>
        `;
    }).join('');

    el.serverGrid.querySelectorAll('.server-card').forEach(card => {
        card.addEventListener('click', () => showServerDetail(card.dataset.guild));
    });

    el.serversSubtitle.textContent = `${guilds.length} connected servers`;
}

function renderGuildDetail(data) {
    state.guildDetail = data;

    const guild = data.guild;
    const iconHtml = guild.icon
        ? `<img src="${guild.icon}" alt="" style="width:48px; height:48px; border-radius:12px;" />`
        : `<div class="server-icon">${escapeHtml(guild.name.charAt(0))}</div>`;

    el.serverDetailHeader.innerHTML = `
        ${iconHtml}
        <div>
            <h3 style="margin:0; font-size:1.15rem;">${escapeHtml(guild.name)}</h3>
            <p style="margin:2px 0 0; color:var(--text-soft); font-size:0.85rem;">${guild.memberCount} members · ID: ${guild.id}</p>
        </div>
    `;

    el.serversTitle.textContent = guild.name;
    el.serversSubtitle.textContent = `${guild.memberCount} members`;

    // Now Playing
    renderNowPlaying(data.player);

    // Player state
    if (data.player) {
        el.loopSelect.value = data.player.loop || 'off';
    }

    // Server stats
    renderServerStats(data.stats);

    // Settings
    el.prefixInput.value = data.config.prefix || '>';
    el.volumeInput.value = data.settings.default_volume || 80;
    el.maxQueueInput.value = data.settings.max_queue_per_user || 500;
    el.voteSkipInput.value = Math.round((data.settings.vote_skip_threshold || 0.5) * 100);
    el.explicitToggle.checked = Boolean(data.settings.allow_explicit);
    el.announceToggle.checked = Boolean(data.settings.announce_songs);
    el.mode247Toggle.checked = Boolean(data.settings.twentyfour_seven);
    el.autoDcToggle.checked = Boolean(data.settings.auto_disconnect);

    // Queue
    renderQueue(data.player);

    // Blacklist
    renderBlacklist(data.blacklist || []);
}

function renderNowPlaying(player) {
    if (!player || !player.current) {
        el.nowPlayingContent.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">🔇</div>
                <p>Nothing is playing right now</p>
            </div>
        `;
        return;
    }

    const track = player.current;
    const thumbHtml = track.thumbnail
        ? `<img src="${track.thumbnail}" alt="" />`
        : '';

    el.nowPlayingContent.innerHTML = `
        <div class="now-playing-track">
            <div class="now-playing-thumb">${thumbHtml}</div>
            <div class="now-playing-info">
                <h4>${escapeHtml(truncate(track.title, 55))}</h4>
                <p>${escapeHtml(track.author || 'Unknown')}</p>
                <div class="now-playing-meta">
                    <span>⏱ ${formatDuration(track.duration)}</span>
                    <span>🔊 ${player.volume}%</span>
                    <span>🔁 ${player.loop === 'off' ? 'Off' : player.loop}</span>
                    <span>${player.paused ? '⏸ Paused' : '▶ Playing'}</span>
                    <span>📋 ${player.queueLength} in queue</span>
                </div>
            </div>
        </div>
    `;
}

function renderServerStats(stats) {
    if (!stats) {
        el.serverStatsContent.innerHTML = '<p class="empty-state">No stats available</p>';
        return;
    }

    let html = `<div class="stats-list">`;
    html += `<div class="stat-row"><span>Total Tracks Played</span><strong>${stats.total}</strong></div>`;

    if (stats.topSongs?.length) {
        html += `<div style="margin-top:12px; font-size:0.82rem; font-weight:700; color:var(--text-soft);">TOP SONGS</div>`;
        stats.topSongs.forEach((s, i) => {
            html += `<div class="stat-row"><span>${i + 1}. ${escapeHtml(truncate(s.track_title, 35))}</span><strong>${s.count} plays</strong></div>`;
        });
    }

    if (stats.topUsers?.length) {
        html += `<div style="margin-top:12px; font-size:0.82rem; font-weight:700; color:var(--text-soft);">TOP LISTENERS</div>`;
        stats.topUsers.forEach((u, i) => {
            html += `<div class="stat-row"><span>${i + 1}. User ${u.user_id.slice(-4)}</span><strong>${u.count} tracks</strong></div>`;
        });
    }

    html += `</div>`;
    el.serverStatsContent.innerHTML = html;
}

function renderQueue(player) {
    if (!player || !player.current) {
        el.queueNowPlaying.innerHTML = '<strong style="color:var(--text-muted);">No active playback</strong>';
        el.queueList.innerHTML = '';
        return;
    }

    el.queueNowPlaying.innerHTML = `
        <strong style="font-size:0.82rem; color:var(--text-muted); text-transform:uppercase; letter-spacing:0.04em;">Now Playing</strong>
        <h4 style="margin:6px 0 2px; font-size:0.95rem;">${escapeHtml(player.current.title)}</h4>
        <p style="margin:0; color:var(--text-soft); font-size:0.85rem;">${escapeHtml(player.current.author)} · ${formatDuration(player.current.duration)}</p>
    `;

    if (!player.queue?.length) {
        el.queueList.innerHTML = '<li class="empty-state">Queue is empty</li>';
        return;
    }

    el.queueList.innerHTML = player.queue.map((track, i) => `
        <li class="queue-item">
            <span class="queue-item-num">${i + 1}</span>
            <span class="queue-item-title">${escapeHtml(truncate(track.title, 45))} <small style="color:var(--text-muted);">— ${escapeHtml(track.author)}</small></span>
            <span class="queue-item-duration">${formatDuration(track.duration)}</span>
        </li>
    `).join('');
}

function renderHistory(history) {
    if (!history?.length) {
        el.historyList.innerHTML = '<li class="empty-state"><div class="empty-icon">📜</div>No listening history yet</li>';
        return;
    }

    el.historyList.innerHTML = history.map(h => `
        <li class="history-item">
            <div class="history-item-info">
                <h4>${escapeHtml(truncate(h.track_title, 50))}</h4>
                <p>${escapeHtml(h.track_author || 'Unknown')}</p>
            </div>
            <div class="history-item-time">${timeAgo(h.played_at)}</div>
        </li>
    `).join('');
}

function renderBlacklist(list) {
    if (!list.length) {
        el.blacklistItems.innerHTML = '<li class="empty-state">No blacklisted keywords</li>';
        return;
    }

    el.blacklistItems.innerHTML = list.map(k => `
        <li class="chip">
            <span>${escapeHtml(k)}</span>
            <button class="chip-remove" data-key="${escapeHtml(k)}" title="Remove">×</button>
        </li>
    `).join('');

    el.blacklistItems.querySelectorAll('.chip-remove').forEach(btn => {
        btn.addEventListener('click', () => runSafe(updateBlacklist, 'remove', btn.dataset.key));
    });
}

// ═══════ Data Fetching ═══════
async function loadOverview() {
    const [{ data: overview }, { data: guilds }] = await Promise.all([
        api('/api/overview'),
        api('/api/guilds'),
    ]);

    state.guilds = guilds;
    renderOverview(overview);
    renderQuickServerList(guilds);
    renderServerGrid(guilds);
}

async function loadGuildDetail() {
    if (!state.selectedGuildId) return;
    const { data } = await api(`/api/guilds/${state.selectedGuildId}`);
    renderGuildDetail(data);
}

async function loadHistory() {
    if (!state.selectedGuildId) return;
    try {
        const { data } = await api(`/api/guilds/${state.selectedGuildId}/history?limit=50`);
        renderHistory(data);
    } catch (err) {
        el.historyList.innerHTML = `<li class="empty-state">Failed to load history</li>`;
    }
}

// ═══════ Actions ═══════
async function saveSettings() {
    if (!state.selectedGuildId) return;

    await api(`/api/guilds/${state.selectedGuildId}/config`, {
        method: 'POST',
        body: JSON.stringify({ prefix: el.prefixInput.value.trim() || '>' }),
    });

    await api(`/api/guilds/${state.selectedGuildId}/settings`, {
        method: 'POST',
        body: JSON.stringify({
            default_volume: Number(el.volumeInput.value),
            max_queue_per_user: Number(el.maxQueueInput.value),
            vote_skip_threshold: Number(el.voteSkipInput.value) / 100,
            allow_explicit: el.explicitToggle.checked ? 1 : 0,
            announce_songs: el.announceToggle.checked ? 1 : 0,
            twentyfour_seven: el.mode247Toggle.checked ? 1 : 0,
            auto_disconnect: el.autoDcToggle.checked ? 1 : 0,
        }),
    });

    setStatus('Settings saved successfully');
    await loadGuildDetail();
}

async function playerAction(action, payload = {}) {
    if (!state.selectedGuildId) return;
    await api(`/api/guilds/${state.selectedGuildId}/player`, {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
    });
    setStatus(`Player: ${action}`);
    await loadGuildDetail();
}

async function updateBlacklist(action, keyword = '') {
    if (!state.selectedGuildId) return;
    await api(`/api/guilds/${state.selectedGuildId}/blacklist`, {
        method: 'POST',
        body: JSON.stringify({ action, keyword }),
    });
    setStatus(`Blacklist: ${action}`);
    await loadGuildDetail();
}

// ═══════ Event Binding ═══════
function bindEvents() {
    // Auth
    el.secretInput.value = state.secret;
    el.saveSecretBtn.addEventListener('click', async () => {
        state.secret = el.secretInput.value.trim();
        localStorage.setItem('mnyelle.dashboard.secret', state.secret);
        setStatus('Connecting...');
        await bootstrap();
    });

    // Navigation
    document.querySelectorAll('.nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
            navigateTo(btn.dataset.page);
            if (btn.dataset.page === 'servers') showServerList();
        });
    });

    // Tabs
    document.querySelectorAll('.tab').forEach(tab => {
        tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // Refresh
    el.refreshBtn.addEventListener('click', () => runSafe(bootstrap));
    el.refreshServersBtn.addEventListener('click', () => {
        if (state.selectedGuildId) runSafe(loadGuildDetail);
        else runSafe(loadOverview);
    });

    // Back
    el.backToServersBtn.addEventListener('click', showServerList);

    // Settings
    el.saveSettingsBtn.addEventListener('click', () => runSafe(saveSettings));

    // Player
    document.querySelectorAll('.player-action').forEach(btn => {
        btn.addEventListener('click', () => runSafe(playerAction, btn.dataset.action));
    });
    el.setLoopBtn.addEventListener('click', () => runSafe(playerAction, 'loop', { loop: el.loopSelect.value }));

    // Blacklist
    el.addBlacklistBtn.addEventListener('click', () => {
        const kw = el.blacklistInput.value.trim();
        if (!kw) return;
        el.blacklistInput.value = '';
        runSafe(updateBlacklist, 'add', kw);
    });
    el.clearBlacklistBtn.addEventListener('click', () => runSafe(updateBlacklist, 'clear'));

    // Enter key on blacklist input
    el.blacklistInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') el.addBlacklistBtn.click();
    });
}

// ═══════ Bootstrap ═══════
async function bootstrap() {
    try {
        setStatus('Loading dashboard…');
        await loadOverview();
        if (state.selectedGuildId) await loadGuildDetail();
        setStatus('Dashboard synced');
    } catch (error) {
        setStatus(error.message, true);
    }
}

async function runSafe(fn, ...args) {
    try {
        await fn(...args);
    } catch (error) {
        setStatus(error.message, true);
    }
}

// Auto-refresh every 30s
let autoRefreshTimer = setInterval(() => {
    if (document.hidden) return;
    runSafe(async () => {
        await loadOverview();
        if (state.selectedGuildId) await loadGuildDetail();
    });
}, 30000);

// Init
bindEvents();
bootstrap();
