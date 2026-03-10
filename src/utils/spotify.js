/**
 * Mnyelle Music — Spotify API Wrapper
 */

const SpotifyWebApi = require('spotify-web-api-node');

const SPOTIFY_TRACK_REGEX = /https?:\/\/open\.spotify\.com\/track\/([a-zA-Z0-9]+)/;
const SPOTIFY_PLAYLIST_REGEX = /https?:\/\/open\.spotify\.com\/playlist\/([a-zA-Z0-9]+)/;
const SPOTIFY_ALBUM_REGEX = /https?:\/\/open\.spotify\.com\/album\/([a-zA-Z0-9]+)/;

class SpotifyAPI {
    constructor() {
        this.clientId = process.env.SPOTIFY_CLIENT_ID || '';
        this.clientSecret = process.env.SPOTIFY_CLIENT_SECRET || '';
        this.api = null;
        this.tokenExpiry = 0;

        if (this.clientId && this.clientSecret) {
            this.api = new SpotifyWebApi({
                clientId: this.clientId,
                clientSecret: this.clientSecret,
            });
        }
    }

    get isConfigured() {
        return !!this.api;
    }

    async ensureToken() {
        if (!this.api) throw new Error('Spotify not configured');
        if (Date.now() < this.tokenExpiry) return;

        const data = await this.api.clientCredentialsGrant();
        this.api.setAccessToken(data.body.access_token);
        this.tokenExpiry = Date.now() + (data.body.expires_in - 60) * 1000;
    }

    async getTrack(trackId) {
        await this.ensureToken();
        const data = await this.api.getTrack(trackId);
        const t = data.body;
        return {
            title: t.name,
            artist: t.artists.map(a => a.name).join(', '),
            album: t.album.name,
            duration: t.duration_ms,
            thumbnail: t.album.images[0]?.url,
            searchQuery: `${t.name} ${t.artists[0]?.name}`,
        };
    }

    async getPlaylistTracks(playlistId) {
        await this.ensureToken();
        const tracks = [];
        let offset = 0;
        let total = 1;

        while (offset < total) {
            const data = await this.api.getPlaylistTracks(playlistId, { offset, limit: 100 });
            total = data.body.total;
            for (const item of data.body.items) {
                const t = item.track;
                if (!t) continue;
                tracks.push({
                    title: t.name,
                    artist: t.artists.map(a => a.name).join(', '),
                    searchQuery: `${t.name} ${t.artists[0]?.name}`,
                    duration: t.duration_ms,
                });
            }
            offset += 100;
        }
        return tracks;
    }

    async getAlbumTracks(albumId) {
        await this.ensureToken();
        const albumData = await this.api.getAlbum(albumId);
        const album = albumData.body;
        return album.tracks.items.map(t => ({
            title: t.name,
            artist: t.artists.map(a => a.name).join(', '),
            searchQuery: `${t.name} ${t.artists[0]?.name}`,
            duration: t.duration_ms,
        }));
    }

    /**
     * Detect spotify link type and return parsed info
     */
    parseLink(url) {
        let match;
        if ((match = url.match(SPOTIFY_TRACK_REGEX))) {
            return { type: 'track', id: match[1] };
        }
        if ((match = url.match(SPOTIFY_PLAYLIST_REGEX))) {
            return { type: 'playlist', id: match[1] };
        }
        if ((match = url.match(SPOTIFY_ALBUM_REGEX))) {
            return { type: 'album', id: match[1] };
        }
        return null;
    }
}

const spotify = new SpotifyAPI();

module.exports = { spotify, SPOTIFY_TRACK_REGEX, SPOTIFY_PLAYLIST_REGEX, SPOTIFY_ALBUM_REGEX };
