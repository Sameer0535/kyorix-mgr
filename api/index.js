const fs = require('fs');
const path = require('path');
const url = require('url');
const os = require('os');

let blobSdk = null;
try {
    blobSdk = require('@vercel/blob');
} catch (e) {
    blobSdk = null;
}

let pgModule = null;
try {
    pgModule = require('pg');
} catch (e) {
    pgModule = null;
}

const IS_VERCEL = !!process.env.VERCEL;
const DATA_DIR = IS_VERCEL ? os.tmpdir() : path.join(__dirname, '../data');
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'payment-settings.json');
const ATHLETES_FILE = path.join(DATA_DIR, 'athletes.json');
const BRACKETS_FILE = path.join(DATA_DIR, 'brackets.json');
const COMPETITORS_FILE = path.join(DATA_DIR, 'competitors.json');
const COURTS_FILE = path.join(DATA_DIR, 'division-courts.json');

const SEED_PAYMENTS_FILE = path.join(__dirname, '../data/payments.json');
const SEED_SETTINGS_FILE = path.join(__dirname, '../data/payment-settings.json');
const SEED_ATHLETES_FILE = path.join(__dirname, '../data/athletes.json');
const SEED_BRACKETS_FILE = path.join(__dirname, '../data/brackets.json');
const SEED_COMPETITORS_FILE = path.join(__dirname, '../data/competitors.json');
const SEED_COURTS_FILE = path.join(__dirname, '../data/division-courts.json');

// In-memory fallback
let _memPayments = [];
let _memAthletes = [];
let _memBrackets = {};
let _memCompetitors = [];
let _memCourts = {};
let _lastSyncTimestamp = Date.now();
let _lastClearTimestamp = 0;
let _memSettings = {
    enablePaymentPage: true,
    qrImageUrl: '/payment-qr.png',
    accountName: 'DARSHAN A',
    upiId: '9482797451@kotakbank',
    paymentInstructions: 'Please mention student name and program while making payment',
    accountHolderName: 'DARSHAN A',
    accountNumber: '0047818057',
    ifscCode: 'KKBK0008094',
    bankName: 'Kotak Mahindra Bank'
};

const SERVER_DATA_VERSION = 'v36_postgres_clean_slate';
const VERSION_FILE = path.join(DATA_DIR, 'version.txt');

function initStorage() {
    try {
        if (!fs.existsSync(DATA_DIR)) {
            fs.mkdirSync(DATA_DIR, { recursive: true });
        }
        if (!fs.existsSync(PAYMENTS_FILE)) {
            fs.writeFileSync(PAYMENTS_FILE, '[]', 'utf8');
        }
        let currentVer = '';
        try {
            if (fs.existsSync(VERSION_FILE)) {
                currentVer = fs.readFileSync(VERSION_FILE, 'utf8').trim();
            }
        } catch (e) {}

        if (currentVer !== SERVER_DATA_VERSION || !fs.existsSync(ATHLETES_FILE)) {
            if (fs.existsSync(SEED_ATHLETES_FILE)) {
                fs.copyFileSync(SEED_ATHLETES_FILE, ATHLETES_FILE);
            } else {
                fs.writeFileSync(ATHLETES_FILE, '[]', 'utf8');
            }
            if (fs.existsSync(SEED_COMPETITORS_FILE)) {
                fs.copyFileSync(SEED_COMPETITORS_FILE, COMPETITORS_FILE);
            } else {
                fs.writeFileSync(COMPETITORS_FILE, '[]', 'utf8');
            }
            if (fs.existsSync(SEED_BRACKETS_FILE)) {
                fs.copyFileSync(SEED_BRACKETS_FILE, BRACKETS_FILE);
            } else {
                fs.writeFileSync(BRACKETS_FILE, '{}', 'utf8');
            }
            if (fs.existsSync(SEED_COURTS_FILE)) {
                fs.copyFileSync(SEED_COURTS_FILE, COURTS_FILE);
            } else {
                fs.writeFileSync(COURTS_FILE, '{}', 'utf8');
            }
            try { fs.writeFileSync(VERSION_FILE, SERVER_DATA_VERSION, 'utf8'); } catch (e) {}
        }
        if (!fs.existsSync(SETTINGS_FILE)) {
            if (fs.existsSync(SEED_SETTINGS_FILE)) {
                fs.copyFileSync(SEED_SETTINGS_FILE, SETTINGS_FILE);
            } else {
                fs.writeFileSync(SETTINGS_FILE, JSON.stringify(_memSettings, null, 2), 'utf8');
            }
        }
        if (!fs.existsSync(BRACKETS_FILE)) {
            if (fs.existsSync(SEED_BRACKETS_FILE)) {
                fs.copyFileSync(SEED_BRACKETS_FILE, BRACKETS_FILE);
            } else {
                fs.writeFileSync(BRACKETS_FILE, '{}', 'utf8');
            }
        }
        if (!fs.existsSync(COMPETITORS_FILE)) {
            if (fs.existsSync(SEED_COMPETITORS_FILE)) {
                fs.copyFileSync(SEED_COMPETITORS_FILE, COMPETITORS_FILE);
            } else {
                fs.writeFileSync(COMPETITORS_FILE, '[]', 'utf8');
            }
        }
        if (!fs.existsSync(COURTS_FILE)) {
            if (fs.existsSync(SEED_COURTS_FILE)) {
                fs.copyFileSync(SEED_COURTS_FILE, COURTS_FILE);
            } else {
                fs.writeFileSync(COURTS_FILE, '{}', 'utf8');
            }
        }
    } catch (err) {
        console.warn('Init storage error (using memory cache fallback):', err);
    }
}

initStorage();

function sanitizeCompetitors(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(item => {
        if (!item) return false;
        const name = (item.name || '').trim().toLowerCase();
        const id = String(item.id || '');
        const wt = String(item.weightClass || '').toLowerCase();
        const age = String(item.ageCategory || '').toLowerCase();
        if (wt.includes('58') || (age.includes('senior') && wt.includes('58'))) return false;
        if (/^Player\s+\d+/i.test(item.name || '') || id.startsWith('c_large_')) return false;
        const demoNames = new Set([
            'lee dae-hoon','alexei denisenko','joel gonzalez','servet tazegul',
            'ahmad abughaush','jade jones','eva calvo','hedaya malak',
            'kimia alizadeh','marc-andre','park tae-joon',"vito dell'aquila",
            'cheick sallah cisse','lutalo muhammad','milad beigi','albert gaun',
            'oussama oueslati','steven lopez','aaron cook','nikita rafalovich'
        ]);
        if (demoNames.has(name)) return false;
        if (/^c\d+$/.test(id)) return false;
        return true;
    });
}

function sanitizeBrackets(brackets) {
    if (!brackets || typeof brackets !== 'object') return {};
    const clean = {};
    for (const k of Object.keys(brackets)) {
        if (k.toLowerCase().includes('58')) continue;
        const str = JSON.stringify(brackets[k]);
        if (str.includes('Player ') || str.includes('Lee Dae-hoon')) continue;
        clean[k] = brackets[k];
    }
    return clean;
}

function sanitizeCourts(courts) {
    if (!courts || typeof courts !== 'object') return {};
    const clean = {};
    for (const k of Object.keys(courts)) {
        if (k.toLowerCase().includes('58')) continue;
        clean[k] = courts[k];
    }
    return clean;
}

function getBracketsServer() {
    try {
        if (fs.existsSync(BRACKETS_FILE)) {
            _memBrackets = sanitizeBrackets(JSON.parse(fs.readFileSync(BRACKETS_FILE, 'utf8')));
        }
    } catch (e) {}
    return _memBrackets || {};
}

function saveBracketsServer(incoming, isClearAll = false) {
    if (!incoming || typeof incoming !== 'object') return false;
    incoming = sanitizeBrackets(incoming);
    const existing = getBracketsServer();
    if (JSON.stringify(existing) === JSON.stringify(incoming)) return false; // anti-echo
    if (Object.keys(incoming).length === 0) {
        if (!isClearAll) return false;
        _memBrackets = {};
        _lastSyncTimestamp = Date.now();
        try { fs.writeFileSync(BRACKETS_FILE, '{}', 'utf8'); } catch (e) {}
        return true;
    }
    _memBrackets = incoming;
    _lastSyncTimestamp = Date.now();
    try {
        fs.writeFileSync(BRACKETS_FILE, JSON.stringify(_memBrackets, null, 2), 'utf8');
    } catch (e) {}
    return true;
}

function getCompetitorsServer() {
    try {
        if (fs.existsSync(COMPETITORS_FILE)) {
            _memCompetitors = sanitizeCompetitors(JSON.parse(fs.readFileSync(COMPETITORS_FILE, 'utf8')));
        }
    } catch (e) {}
    return _memCompetitors || [];
}

function saveCompetitorsServer(incoming, isClearAll = false) {
    if (!incoming || !Array.isArray(incoming)) return false;
    incoming = sanitizeCompetitors(incoming);
    const existing = getCompetitorsServer();
    if (JSON.stringify(existing) === JSON.stringify(incoming)) return false; // anti-echo
    if (incoming.length === 0) {
        if (!isClearAll) return false;
        _memCompetitors = [];
        _lastSyncTimestamp = Date.now();
        try { fs.writeFileSync(COMPETITORS_FILE, '[]', 'utf8'); } catch (e) {}
        return true;
    }
    _memCompetitors = incoming;
    _lastSyncTimestamp = Date.now();
    try {
        fs.writeFileSync(COMPETITORS_FILE, JSON.stringify(_memCompetitors, null, 2), 'utf8');
    } catch (e) {}
    return true;
}

function getCourtsServer() {
    try {
        if (fs.existsSync(COURTS_FILE)) {
            _memCourts = sanitizeCourts(JSON.parse(fs.readFileSync(COURTS_FILE, 'utf8')));
        }
    } catch (e) {}
    return _memCourts || {};
}

function saveCourtsServer(courts) {
    courts = sanitizeCourts(courts || {});
    const existing = getCourtsServer();
    if (JSON.stringify(existing) === JSON.stringify(courts)) return false; // anti-echo
    _memCourts = courts;
    _lastSyncTimestamp = Date.now();
    try {
        fs.writeFileSync(COURTS_FILE, JSON.stringify(_memCourts, null, 2), 'utf8');
    } catch (e) {}
    return true;
}

function getAthletesServer() {
    try {
        if (fs.existsSync(ATHLETES_FILE)) {
            const raw = fs.readFileSync(ATHLETES_FILE, 'utf8');
            _memAthletes = JSON.parse(raw);
            return _memAthletes;
        }
    } catch (e) {
        console.error('Error reading athletes file:', e);
    }
    return _memAthletes;
}

function saveAthletesServer(athletes) {
    _memAthletes = athletes;
    _lastSyncTimestamp = Math.max(Date.now(), _lastSyncTimestamp + 1);
    try {
        fs.writeFileSync(ATHLETES_FILE, JSON.stringify(athletes, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error('Error saving athletes to file:', e);
        return true;
    }
}

// =========================================================================
// DURABLE VERCEL BLOB STORAGE (Cross-container persistence for serverless)
// =========================================================================
const BLOB_ATHLETES_PREFIX = 'kyorix/athletes/';
const BLOB_ATHLETES_MASTER_PATH = 'kyorix/athletes-master.json';
const BLOB_CLEAR_STATE_PATH = 'kyorix/clear-state.json';
const BLOB_BRACKETS_PATH = 'kyorix/brackets.json';
const BLOB_COMPETITORS_PATH = 'kyorix/competitors.json';
const BLOB_COURTS_PATH = 'kyorix/courts.json';
const _blobJsonCache = new Map();

function isBlobEnabled() {
    return !!(blobSdk && process.env.BLOB_READ_WRITE_TOKEN);
}

function athleteBlobPath(a) {
    const rawId = (a && (a.id || a.kyorixAthleteId || a.athleteId || a.localAthleteId)) || ('ath-' + Date.now().toString(36));
    const safe = String(rawId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'unknown';
    return BLOB_ATHLETES_PREFIX + safe + '.json';
}

async function readBlobStreamJson(result) {
    if (!result || !result.stream) return null;
    if (typeof Response === 'function') {
        const txt = await new Response(result.stream).text();
        return txt ? JSON.parse(txt) : null;
    }
    const chunks = [];
    for await (const chunk of result.stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const str = Buffer.concat(chunks).toString('utf8');
    return str ? JSON.parse(str) : null;
}

async function blobReadJson(pathname) {
    if (!isBlobEnabled()) return null;
    try {
        const res = await blobSdk.get(pathname, { access: 'private', useCache: false });
        if (!res || res.statusCode === 304 || !res.stream) return null;
        return await readBlobStreamJson(res);
    } catch (e) {
        if (e && (e.name === 'BlobNotFoundError' || e.statusCode === 404 || /not found/i.test(e.message || ''))) {
            return null;
        }
        console.warn('[BLOB] Read error for', pathname, e.message);
        return null;
    }
}

async function blobWriteJson(pathname, data) {
    if (!isBlobEnabled()) return null;
    try {
        return await blobSdk.put(pathname, JSON.stringify(data), {
            access: 'private',
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: 'application/json'
        });
    } catch (e) {
        console.warn('[BLOB] Write error for', pathname, e.message);
        return null;
    }
}

async function blobListPrefix(prefix) {
    if (!isBlobEnabled()) return [];
    const allBlobs = [];
    let cursor = undefined;
    try {
        do {
            const page = await blobSdk.list({ prefix, cursor, limit: 1000 });
            if (page && Array.isArray(page.blobs)) {
                allBlobs.push(...page.blobs);
            }
            cursor = (page && page.hasMore && page.cursor) ? page.cursor : undefined;
        } while (cursor);
    } catch (e) {
        console.warn('[BLOB] List error for', prefix, e.message);
    }
    return allBlobs;
}

async function blobDeleteAllByPrefix(prefix) {
    if (!isBlobEnabled()) return;
    const blobs = await blobListPrefix(prefix);
    if (blobs.length === 0) return;
    const urls = blobs.map(b => b.url || b.pathname).filter(Boolean);
    for (let i = 0; i < urls.length; i += 100) {
        try {
            await blobSdk.del(urls.slice(i, i + 100));
        } catch (e) {
            console.warn('[BLOB] Delete batch error:', e.message);
        }
    }
}

async function syncClearStateFromBlob() {
    if (!isBlobEnabled()) return { clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp };
    const st = await blobReadJson(BLOB_CLEAR_STATE_PATH);
    if (st && typeof st === 'object') {
        if (typeof st.clearTimestamp === 'number' && st.clearTimestamp > _lastClearTimestamp) {
            _lastClearTimestamp = st.clearTimestamp;
        }
        if (typeof st.timestamp === 'number' && st.timestamp > _lastSyncTimestamp) {
            _lastSyncTimestamp = st.timestamp;
        }
        return st;
    }
    return { clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp };
}

async function getAthletesFromBlobInternal() {
    if (!isBlobEnabled()) return getAthletesServer();
    try {
        const [master, clearState] = await Promise.all([
            blobReadJson(BLOB_ATHLETES_MASTER_PATH),
            syncClearStateFromBlob()
        ]);
        const stateClearTs = (clearState && typeof clearState.clearTimestamp === 'number') ? clearState.clearTimestamp : 0;

        if (master && Array.isArray(master.athletes)) {
            const masterTs = typeof master.timestamp === 'number' ? master.timestamp : 0;
            const masterClearTs = typeof master.clearTimestamp === 'number' ? master.clearTimestamp : 0;
            const effectiveClearTs = Math.max(stateClearTs, _lastClearTimestamp || 0);

            if (effectiveClearTs > masterTs && masterClearTs < effectiveClearTs && master.athletes.length > 0) {
                const filteredAfterClear = master.athletes.filter((ath) => {
                    if (!ath) return false;
                    const athTs = Date.parse(ath.updatedAt || ath.syncedAt || ath.createdAt || '') || 0;
                    return athTs === 0 || athTs > effectiveClearTs;
                });
                const sorted = filteredAfterClear.sort((a, b) => {
                    const ta = Date.parse(a.updatedAt || a.syncedAt || a.createdAt || 0) || 0;
                    const tb = Date.parse(b.updatedAt || b.syncedAt || b.createdAt || 0) || 0;
                    return tb - ta;
                });
                _memAthletes = sorted;
                try { fs.writeFileSync(ATHLETES_FILE, JSON.stringify(sorted, null, 2), 'utf8'); } catch (e) {}
                return sorted;
            }

            const sorted = master.athletes.filter(a => a && (a.id || a.athleteId || a.name)).sort((a, b) => {
                const ta = Date.parse(a.updatedAt || a.syncedAt || a.createdAt || 0) || 0;
                const tb = Date.parse(b.updatedAt || b.syncedAt || b.createdAt || 0) || 0;
                return tb - ta;
            });
            _memAthletes = sorted;
            if (masterTs > _lastSyncTimestamp) _lastSyncTimestamp = masterTs;
            if (sorted.length > 0 && masterTs >= effectiveClearTs) {
                _lastClearTimestamp = masterClearTs;
            }
            try { fs.writeFileSync(ATHLETES_FILE, JSON.stringify(sorted, null, 2), 'utf8'); } catch (e) {}
            return sorted;
        }

        // Fallback/migration from legacy per-athlete blobs if master snapshot doesn't exist yet
        const blobs = await blobListPrefix(BLOB_ATHLETES_PREFIX);
        const clearTs = stateClearTs || _lastClearTimestamp || 0;
        const activePaths = new Set(blobs.map(b => b.pathname));
        for (const cachedKey of Array.from(_blobJsonCache.keys())) {
            if (!activePaths.has(cachedKey)) _blobJsonCache.delete(cachedKey);
        }

        let maxUploadMs = 0;
        const toFetch = [];
        for (const b of blobs) {
            const upMs = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
            if (clearTs && upMs && upMs < clearTs - 2000) continue;
            if (upMs > maxUploadMs) maxUploadMs = upMs;
            const cached = _blobJsonCache.get(b.pathname);
            if (!cached || cached.uploadedAtMs !== upMs) {
                toFetch.push({ blob: b, upMs });
            }
        }

        const BATCH = 15;
        for (let i = 0; i < toFetch.length; i += BATCH) {
            const slice = toFetch.slice(i, i + BATCH);
            await Promise.all(slice.map(async ({ blob, upMs }) => {
                const parsed = await blobReadJson(blob.url || blob.pathname);
                if (parsed && typeof parsed === 'object') {
                    _blobJsonCache.set(blob.pathname, { uploadedAtMs: upMs, data: parsed });
                }
            }));
        }

        const map = new Map();
        for (const b of blobs) {
            const upMs = b.uploadedAt ? new Date(b.uploadedAt).getTime() : 0;
            if (clearTs && upMs && upMs < clearTs - 2000) continue;
            const entry = _blobJsonCache.get(b.pathname);
            const ath = entry && entry.data;
            if (ath && (ath.id || ath.athleteId || ath.name)) {
                const key = (ath.id || ath.kyorixAthleteId || ath.athleteId || b.pathname).toString();
                map.set(key, ath);
            }
        }

        const result = Array.from(map.values()).sort((a, b) => {
            const ta = Date.parse(a.updatedAt || a.syncedAt || a.createdAt || 0) || 0;
            const tb = Date.parse(b.updatedAt || b.syncedAt || b.createdAt || 0) || 0;
            return tb - ta;
        });

        _memAthletes = result;
        if (maxUploadMs > _lastSyncTimestamp) _lastSyncTimestamp = maxUploadMs;
        if (result.length > 0) {
            await blobWriteJson(BLOB_ATHLETES_MASTER_PATH, {
                version: 2,
                timestamp: _lastSyncTimestamp || Date.now(),
                clearTimestamp: 0,
                athletes: result
            });
        }
        try { fs.writeFileSync(ATHLETES_FILE, JSON.stringify(result, null, 2), 'utf8'); } catch (e) {}
        return result;
    } catch (err) {
        console.warn('[BLOB] getAthletesFromBlobInternal fallback:', err.message);
        return getAthletesServer();
    }
}

// --- PostgreSQL (Neon) Primary Persistent Storage Engine ---
let _pgPool = null;
let _pgInitPromise = null;

function getPostgresConnectionString() {
    return (
        process.env.DATABASE_URL ||
        process.env.POSTGRES_URL ||
        process.env.POSTGRES_PRISMA_URL ||
        ''
    ).trim();
}

function isPgEnabled() {
    return !!(pgModule && getPostgresConnectionString());
}

function getPgPool() {
    if (!isPgEnabled()) return null;
    if (!_pgPool) {
        let connStr = getPostgresConnectionString();
        const useSsl = !/localhost|127\.0\.0\.1/i.test(connStr) || /sslmode=/i.test(connStr);
        // Strip strict query-level sslmode if we pass explicit ssl object so pg@8.23+ connects cleanly without verify warnings
        try {
            const u = new URL(connStr);
            if (u.searchParams.has('sslmode')) u.searchParams.delete('sslmode');
            if (u.searchParams.has('channel_binding')) u.searchParams.delete('channel_binding');
            connStr = u.toString();
        } catch (e) {}
        _pgPool = new pgModule.Pool({
            connectionString: connStr,
            max: 10,
            idleTimeoutMillis: 20000,
            connectionTimeoutMillis: 8000,
            ssl: useSsl ? { rejectUnauthorized: false } : undefined
        });
        _pgPool.on('error', (err) => {
            console.warn('[PG] Idle pool error:', err && err.message);
        });
    }
    return _pgPool;
}

async function pgUpsertKv(key, data, updatedMs = Date.now()) {
    const pool = getPgPool();
    if (!pool) return;
    await pool.query(
        `INSERT INTO kyorix_kv (key, data, updated_ms)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_ms = EXCLUDED.updated_ms`,
        [key, JSON.stringify(data), updatedMs]
    );
}

async function pgReadKv(key) {
    const pool = getPgPool();
    if (!pool) return null;
    const { rows } = await pool.query('SELECT data, updated_ms FROM kyorix_kv WHERE key = $1 LIMIT 1', [key]);
    if (!rows || rows.length === 0) return null;
    return rows[0];
}

function resolvePgRowUpdatedMs(a) {
    const parsed = a ? Date.parse(a.updatedAt || a.syncedAt || a.createdAt || '') : NaN;
    return (!isNaN(parsed) && parsed > 0) ? parsed : Date.now();
}

async function pgUpsertAthletesBatch(athletesList, { doNothingOnConflict = false } = {}) {
    const pool = getPgPool();
    if (!pool || !Array.isArray(athletesList) || athletesList.length === 0) return;

    // Deduplicate by primary key within batch so Postgres ON CONFLICT never hits the same row twice
    const byId = new Map();
    for (const a of athletesList) {
        if (!a || typeof a !== 'object') continue;
        const primaryId = String(a.id || a.kyorixAthleteId || a.athleteId || '').trim();
        if (!primaryId) continue;
        byId.set(primaryId, { ...a, id: primaryId });
    }
    const uniqueRows = Array.from(byId.values());
    if (uniqueRows.length === 0) return;

    const CHUNK = 120;
    const conflictClause = doNothingOnConflict
        ? 'ON CONFLICT (id) DO NOTHING'
        : `ON CONFLICT (id) DO UPDATE SET
            athlete_id = EXCLUDED.athlete_id,
            kyorix_athlete_id = EXCLUDED.kyorix_athlete_id,
            registration_id = EXCLUDED.registration_id,
            kyorix_registration_id = EXCLUDED.kyorix_registration_id,
            idempotency_key = EXCLUDED.idempotency_key,
            name = EXCLUDED.name,
            dojang_name = EXCLUDED.dojang_name,
            synced_from = EXCLUDED.synced_from,
            updated_ms = EXCLUDED.updated_ms,
            data = EXCLUDED.data`;

    for (let i = 0; i < uniqueRows.length; i += CHUNK) {
        const slice = uniqueRows.slice(i, i + CHUNK);
        const values = [];
        const placeholders = [];
        slice.forEach((a, idx) => {
            const base = idx * 11;
            placeholders.push(
                `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}::jsonb)`
            );
            values.push(
                a.id,
                String(a.athleteId || a.localAthleteId || '').trim(),
                String(a.kyorixAthleteId || a.id || '').trim(),
                String(a.registrationId || '').trim(),
                String(a.kyorixRegistrationId || a.registrationId || '').trim(),
                String(a.idempotencyKey || '').trim(),
                String(a.name || '').trim(),
                String(a.dojangName || a.academyName || a.club || '').trim(),
                String(a.syncedFrom || '').trim(),
                resolvePgRowUpdatedMs(a),
                JSON.stringify(a)
            );
        });
        const sql = `
            INSERT INTO kyorix_athletes (
                id, athlete_id, kyorix_athlete_id, registration_id, kyorix_registration_id,
                idempotency_key, name, dojang_name, synced_from, updated_ms, data
            ) VALUES ${placeholders.join(', ')}
            ${conflictClause}
        `;
        await pool.query(sql, values);
    }
}

async function pgFindMatchingAthletes(rawList) {
    const pool = getPgPool();
    if (!pool || !Array.isArray(rawList) || rawList.length === 0) return [];

    const idSet = new Set();
    const regSet = new Set();
    const idempSet = new Set();
    const nameSet = new Set();

    for (const item of rawList) {
        if (!item || typeof item !== 'object') continue;
        const localId = String(item.athleteId || item.localAthleteId || item.id || '').trim();
        if (localId) {
            idSet.add(localId);
            idSet.add(localId.startsWith('ath-') ? localId : `ath-${localId}`);
        }
        if (item.kyorixAthleteId) idSet.add(String(item.kyorixAthleteId).trim());
        const regId = String(item.registrationId || item.kyorixRegistrationId || '').trim();
        if (regId) {
            regSet.add(regId);
            idSet.add(`ath-reg-${regId}`);
            if (localId) {
                const baseId = localId.startsWith('ath-') ? localId : `ath-${localId}`;
                idSet.add(`${baseId}-${regId.slice(0, 8)}`);
            }
        }
        if (item.idempotencyKey) idempSet.add(String(item.idempotencyKey).trim());
        const firstName = (item.firstName || '').trim();
        const lastName = (item.lastName || '').trim();
        const fullName = String(item.name || `${firstName} ${lastName}`).trim().toLowerCase();
        if (fullName) nameSet.add(fullName);
    }

    const { rows } = await pool.query(
        `SELECT data FROM kyorix_athletes
         WHERE id = ANY($1::text[])
            OR athlete_id = ANY($1::text[])
            OR kyorix_athlete_id = ANY($1::text[])
            OR registration_id = ANY($2::text[])
            OR kyorix_registration_id = ANY($2::text[])
            OR idempotency_key = ANY($3::text[])
            OR lower(trim(COALESCE(name, ''))) = ANY($4::text[])`,
        [Array.from(idSet), Array.from(regSet), Array.from(idempSet), Array.from(nameSet)]
    );
    return rows.map(r => r.data).filter(Boolean);
}

async function pgSyncClearState() {
    const row = await pgReadKv('clear_state');
    if (row && row.data && typeof row.data === 'object') {
        if (typeof row.data.clearTimestamp === 'number') {
            _lastClearTimestamp = row.data.clearTimestamp;
        }
        if (typeof row.data.timestamp === 'number' && row.data.timestamp > _lastSyncTimestamp) {
            _lastSyncTimestamp = row.data.timestamp;
        }
        return row.data;
    }
    return { clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp };
}

async function ensurePgInitialized() {
    if (!isPgEnabled()) return false;
    if (_pgInitPromise) return _pgInitPromise;
    _pgInitPromise = (async () => {
        const pool = getPgPool();
        await pool.query(`
            CREATE TABLE IF NOT EXISTS kyorix_athletes (
                id TEXT PRIMARY KEY,
                athlete_id TEXT DEFAULT '',
                kyorix_athlete_id TEXT DEFAULT '',
                registration_id TEXT DEFAULT '',
                kyorix_registration_id TEXT DEFAULT '',
                idempotency_key TEXT DEFAULT '',
                name TEXT DEFAULT '',
                dojang_name TEXT DEFAULT '',
                synced_from TEXT DEFAULT '',
                updated_ms BIGINT NOT NULL DEFAULT 0,
                data JSONB NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_kyorix_athletes_updated_ms ON kyorix_athletes (updated_ms DESC);
            CREATE INDEX IF NOT EXISTS idx_kyorix_athletes_athlete_id ON kyorix_athletes (athlete_id);
            CREATE INDEX IF NOT EXISTS idx_kyorix_athletes_reg_id ON kyorix_athletes (registration_id);
            CREATE INDEX IF NOT EXISTS idx_kyorix_athletes_idemp ON kyorix_athletes (idempotency_key);
            CREATE INDEX IF NOT EXISTS idx_kyorix_athletes_name_lower ON kyorix_athletes (lower(trim(COALESCE(name, ''))));
            CREATE TABLE IF NOT EXISTS kyorix_kv (
                key TEXT PRIMARY KEY,
                data JSONB NOT NULL,
                updated_ms BIGINT NOT NULL DEFAULT 0
            );
        `);

        const { rows: kvRows } = await pool.query(
            `SELECT key, data FROM kyorix_kv WHERE key IN ('clear_state', 'blob_migrated_v1')`
        );
        const kvMap = new Map(kvRows.map(r => [r.key, r.data]));
        const existingClear = kvMap.get('clear_state');
        if (existingClear && typeof existingClear === 'object') {
            if (typeof existingClear.clearTimestamp === 'number') _lastClearTimestamp = existingClear.clearTimestamp;
            if (typeof existingClear.timestamp === 'number' && existingClear.timestamp > _lastSyncTimestamp) {
                _lastSyncTimestamp = existingClear.timestamp;
            }
        }

        // One-time seamless migration of already-synced athletes/brackets from Vercel Blob -> Neon Postgres
        if (!kvMap.has('blob_migrated_v1') && isBlobEnabled()) {
            try {
                const [{ rows: cntRows }, blobAthletes, blobClear, blobBrackets, blobCompetitors, blobCourts] = await Promise.all([
                    pool.query('SELECT COUNT(*)::int AS cnt FROM kyorix_athletes'),
                    getAthletesFromBlobInternal(),
                    syncClearStateFromBlob(),
                    blobReadJson(BLOB_BRACKETS_PATH),
                    blobReadJson(BLOB_COMPETITORS_PATH),
                    blobReadJson(BLOB_COURTS_PATH)
                ]);
                const pgCount = cntRows && cntRows[0] ? cntRows[0].cnt : 0;
                const clearTs = (blobClear && typeof blobClear.clearTimestamp === 'number') ? blobClear.clearTimestamp : 0;
                let migratedCount = 0;

                if (pgCount === 0 && Array.isArray(blobAthletes) && blobAthletes.length > 0 && clearTs === 0) {
                    await pgUpsertAthletesBatch(blobAthletes, { doNothingOnConflict: true });
                    migratedCount = blobAthletes.length;
                }
                if (!existingClear) {
                    await pgUpsertKv('clear_state', {
                        clearTimestamp: migratedCount > 0 ? 0 : clearTs,
                        timestamp: (blobClear && blobClear.timestamp) || Date.now()
                    });
                }
                if (blobBrackets && typeof blobBrackets === 'object') {
                    await pool.query(
                        `INSERT INTO kyorix_kv (key, data, updated_ms) VALUES ('brackets', $1::jsonb, $2) ON CONFLICT (key) DO NOTHING`,
                        [JSON.stringify(sanitizeBrackets(blobBrackets)), Date.now()]
                    );
                }
                if (Array.isArray(blobCompetitors)) {
                    await pool.query(
                        `INSERT INTO kyorix_kv (key, data, updated_ms) VALUES ('competitors', $1::jsonb, $2) ON CONFLICT (key) DO NOTHING`,
                        [JSON.stringify(sanitizeCompetitors(blobCompetitors)), Date.now()]
                    );
                }
                if (blobCourts && typeof blobCourts === 'object') {
                    await pool.query(
                        `INSERT INTO kyorix_kv (key, data, updated_ms) VALUES ('courts', $1::jsonb, $2) ON CONFLICT (key) DO NOTHING`,
                        [JSON.stringify(sanitizeCourts(blobCourts)), Date.now()]
                    );
                }
                await pgUpsertKv('blob_migrated_v1', {
                    migrated: true,
                    count: migratedCount,
                    at: new Date().toISOString()
                });
            } catch (migErr) {
                console.warn('[PG] One-time Blob migration warning:', migErr && migErr.message);
            }
        }
        return true;
    })().catch(err => {
        _pgInitPromise = null;
        throw err;
    });
    return _pgInitPromise;
}

let _pgMemVersionKey = '';
let _pgLastError = '';

async function mirrorAthletesToBlobSafe(athletesList, versionKey = '', ts = Date.now(), clearTs = 0) {
    if (!isBlobEnabled() || !Array.isArray(athletesList) || athletesList.length === 0) return;
    try {
        await Promise.all([
            blobWriteJson(BLOB_ATHLETES_MASTER_PATH, {
                version: 3,
                versionKey: versionKey || `${athletesList.length}:${ts}`,
                timestamp: ts,
                clearTimestamp: clearTs,
                athletes: athletesList
            }),
            blobWriteJson(BLOB_CLEAR_STATE_PATH, {
                clearTimestamp: clearTs,
                timestamp: ts
            })
        ]);
    } catch (e) {
        console.warn('[BLOB] Mirror backup warning:', e && e.message);
    }
}

async function getAthletesServerAsync() {
    if (isPgEnabled()) {
        try {
            await ensurePgInitialized();
            const pool = getPgPool();
            const { rows: metaRows } = await pool.query(`
                SELECT
                    (SELECT COUNT(*)::int FROM kyorix_athletes) AS ath_cnt,
                    (SELECT COALESCE(MAX(updated_ms), 0)::bigint FROM kyorix_athletes) AS ath_max,
                    (SELECT data FROM kyorix_kv WHERE key = 'clear_state' LIMIT 1) AS clr
            `);
            const meta = (metaRows && metaRows[0]) || {};
            const athCnt = Number(meta.ath_cnt || 0);
            const athMax = Number(meta.ath_max || 0);
            const clearState = (meta.clr && typeof meta.clr === 'object') ? meta.clr : null;
            const stateClrTs = (clearState && typeof clearState.clearTimestamp === 'number') ? clearState.clearTimestamp : 0;
            const pgVersionKey = `${athCnt}:${athMax}:${stateClrTs}`;
            _pgLastError = '';

            // 1. Warm RAM cache hit -> 0 KB Postgres egress
            if (_pgMemVersionKey === pgVersionKey && Array.isArray(_memAthletes) && _memAthletes.length === athCnt) {
                _lastClearTimestamp = athCnt > 0 ? 0 : stateClrTs;
                if (athMax > _lastSyncTimestamp) _lastSyncTimestamp = athMax;
                return _memAthletes;
            }

            // 2. Read-through Vercel Blob cache hit -> 0 KB Postgres egress even on cold serverless boot!
            if (athCnt > 0 && isBlobEnabled()) {
                const master = await blobReadJson(BLOB_ATHLETES_MASTER_PATH);
                if (master && master.versionKey === pgVersionKey && Array.isArray(master.athletes) && master.athletes.length === athCnt) {
                    _memAthletes = master.athletes;
                    _pgMemVersionKey = pgVersionKey;
                    _lastClearTimestamp = 0;
                    if (athMax > _lastSyncTimestamp) _lastSyncTimestamp = athMax;
                    try { fs.writeFileSync(ATHLETES_FILE, JSON.stringify(master.athletes, null, 2), 'utf8'); } catch (e) {}
                    return master.athletes;
                }
            }

            // 3. Cache miss -> fetch once from Postgres and mirror to Blob
            const { rows: athRows } = await pool.query('SELECT data FROM kyorix_athletes ORDER BY updated_ms DESC');
            const result = (athRows || []).map(r => r.data).filter(Boolean);
            _memAthletes = result;
            _pgMemVersionKey = pgVersionKey;
            _lastClearTimestamp = result.length > 0 ? 0 : stateClrTs;
            if (athMax > _lastSyncTimestamp) _lastSyncTimestamp = athMax;
            if (clearState && typeof clearState.timestamp === 'number' && clearState.timestamp > _lastSyncTimestamp) {
                _lastSyncTimestamp = clearState.timestamp;
            }
            try { fs.writeFileSync(ATHLETES_FILE, JSON.stringify(result, null, 2), 'utf8'); } catch (e) {}
            if (result.length > 0) {
                await mirrorAthletesToBlobSafe(result, pgVersionKey, athMax || Date.now(), 0);
            }
            return result;
        } catch (err) {
            _pgLastError = (err && err.message) ? err.message : 'Database unavailable';
            console.warn('[PG] getAthletesServerAsync error:', _pgLastError);
            if (Array.isArray(_memAthletes) && _memAthletes.length > 0) {
                _lastClearTimestamp = 0;
                return _memAthletes;
            }
            if (isBlobEnabled()) {
                const master = await blobReadJson(BLOB_ATHLETES_MASTER_PATH);
                if (master && Array.isArray(master.athletes) && master.athletes.length > 0 && !(master.clearTimestamp > 0)) {
                    _memAthletes = master.athletes;
                    _lastClearTimestamp = 0;
                    return master.athletes;
                }
            }
            const dbErr = new Error('Primary database temporarily unavailable: ' + _pgLastError);
            dbErr.isDbUnavailable = true;
            throw dbErr;
        }
    }
    return await getAthletesFromBlobInternal();
}

async function persistAthletesMasterAsync(allAthletes, options = {}) {
    const list = Array.isArray(allAthletes) ? allAthletes : [];
    const nowTs = Math.max(Date.now(), _lastSyncTimestamp + 1);
    _lastSyncTimestamp = nowTs;
    const clearTsToWrite = options.resetClearTimestamp !== false && list.length > 0 ? 0 : _lastClearTimestamp;
    if (options.resetClearTimestamp !== false && list.length > 0) {
        _lastClearTimestamp = 0;
    }

    if (isPgEnabled()) {
        await ensurePgInitialized();
        if (options.upsertedOnly && Array.isArray(options.upsertedOnly) && options.upsertedOnly.length > 0) {
            await Promise.all([
                pgUpsertAthletesBatch(options.upsertedOnly),
                pgUpsertKv('clear_state', { clearTimestamp: clearTsToWrite, timestamp: nowTs }, nowTs)
            ]);
            const mem = Array.isArray(_memAthletes) ? [..._memAthletes] : [];
            const memMap = new Map(mem.filter(x => x && x.id).map(x => [x.id, x]));
            options.upsertedOnly.forEach(x => { if (x && x.id) memMap.set(x.id, x); });
            _memAthletes = Array.from(memMap.values());
            _pgMemVersionKey = '';
            if (_memAthletes.length > 0 && clearTsToWrite === 0) {
                mirrorAthletesToBlobSafe(_memAthletes, '', nowTs, 0).catch(() => {});
            }
        } else {
            saveAthletesServer(list);
            _lastSyncTimestamp = nowTs;
            await Promise.all([
                pgUpsertAthletesBatch(list),
                pgUpsertKv('clear_state', { clearTimestamp: clearTsToWrite, timestamp: nowTs }, nowTs)
            ]);
            _pgMemVersionKey = `${list.length}:${nowTs}:${clearTsToWrite}`;
            if (list.length > 0 && clearTsToWrite === 0) {
                mirrorAthletesToBlobSafe(list, _pgMemVersionKey, nowTs, 0).catch(() => {});
            }
        }
        return list;
    }

    saveAthletesServer(list);
    _lastSyncTimestamp = nowTs;
    if (!isBlobEnabled()) return list;
    await Promise.all([
        blobWriteJson(BLOB_ATHLETES_MASTER_PATH, {
            version: 2,
            timestamp: nowTs,
            clearTimestamp: clearTsToWrite,
            athletes: list
        }),
        blobWriteJson(BLOB_CLEAR_STATE_PATH, {
            clearTimestamp: clearTsToWrite,
            timestamp: nowTs
        })
    ]);
    return list;
}

async function upsertAthleteBlobsAsync(athletesToWrite, fullList = null) {
    const toWrite = Array.isArray(athletesToWrite) ? athletesToWrite : [];
    if (toWrite.length === 0) return;
    if (isPgEnabled()) {
        await ensurePgInitialized();
        const nowTs = Math.max(Date.now(), _lastSyncTimestamp + 1);
        _lastSyncTimestamp = nowTs;
        _lastClearTimestamp = 0;
        await Promise.all([
            pgUpsertAthletesBatch(toWrite),
            pgUpsertKv('clear_state', { clearTimestamp: 0, timestamp: nowTs }, nowTs)
        ]);
        _pgMemVersionKey = '';
        // Merge updated rows into in-memory list and refresh Blob mirror if full dataset is warm
        if (Array.isArray(_memAthletes) && _memAthletes.length > 0) {
            const memMap = new Map(_memAthletes.filter(x => x && x.id).map(x => [x.id, x]));
            toWrite.forEach(x => { if (x && x.id) memMap.set(x.id, x); });
            _memAthletes = Array.from(memMap.values());
            await mirrorAthletesToBlobSafe(_memAthletes, '', nowTs, 0);
        }
        return;
    }
    const list = Array.isArray(fullList) ? fullList : getAthletesServer();
    if (!isBlobEnabled()) return;
    await persistAthletesMasterAsync(list, { resetClearTimestamp: true });
}

async function replaceAllAthletesAsync(athletesList) {
    const list = Array.isArray(athletesList) ? athletesList : [];
    const nowTs = Math.max(Date.now(), _lastSyncTimestamp + 1);
    if (list.length === 0) {
        _lastClearTimestamp = nowTs;
        _lastSyncTimestamp = nowTs;
        _blobJsonCache.clear();
        saveAthletesServer([]);
        _lastSyncTimestamp = nowTs;
        if (isPgEnabled()) {
            await ensurePgInitialized();
            const pool = getPgPool();
            await Promise.all([
                pool.query('DELETE FROM kyorix_athletes'),
                pgUpsertKv('clear_state', { clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp }, nowTs),
                pgUpsertKv('blob_migrated_v1', { migrated: true, cleared: true, timestamp: nowTs }, nowTs)
            ]);
        }
        if (isBlobEnabled()) {
            await Promise.all([
                blobDeleteAllByPrefix(BLOB_ATHLETES_PREFIX),
                blobWriteJson(BLOB_ATHLETES_MASTER_PATH, {
                    version: 2,
                    timestamp: nowTs,
                    clearTimestamp: _lastClearTimestamp,
                    athletes: []
                }),
                blobWriteJson(BLOB_CLEAR_STATE_PATH, { clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp })
            ]);
        }
        return [];
    }
    _lastClearTimestamp = 0;
    if (isPgEnabled()) {
        await ensurePgInitialized();
        const pool = getPgPool();
        await pool.query('DELETE FROM kyorix_athletes');
        await Promise.all([
            pgUpsertAthletesBatch(list),
            pgUpsertKv('clear_state', { clearTimestamp: 0, timestamp: nowTs }, nowTs),
            pgUpsertKv('blob_migrated_v1', { migrated: true, count: list.length, timestamp: nowTs }, nowTs)
        ]);
        saveAthletesServer(list);
        _lastSyncTimestamp = nowTs;
        return list;
    }
    await persistAthletesMasterAsync(list, { resetClearTimestamp: true });
    return list;
}

async function getBracketsServerAsync() {
    if (isPgEnabled()) {
        try {
            await ensurePgInitialized();
            const row = await pgReadKv('brackets');
            if (row && row.data && typeof row.data === 'object') {
                _memBrackets = sanitizeBrackets(row.data);
                try { fs.writeFileSync(BRACKETS_FILE, JSON.stringify(_memBrackets, null, 2), 'utf8'); } catch (e) {}
                return _memBrackets;
            }
        } catch (err) {
            console.warn('[PG] getBracketsServerAsync fallback:', err && err.message);
        }
    }
    if (!isBlobEnabled()) return getBracketsServer();
    const data = await blobReadJson(BLOB_BRACKETS_PATH);
    if (data && typeof data === 'object') {
        _memBrackets = sanitizeBrackets(data);
        try { fs.writeFileSync(BRACKETS_FILE, JSON.stringify(_memBrackets, null, 2), 'utf8'); } catch (e) {}
        return _memBrackets;
    }
    return getBracketsServer();
}

async function saveBracketsServerAsync(incoming, isClearAll = false) {
    const changed = saveBracketsServer(incoming, isClearAll);
    const payload = isClearAll ? {} : _memBrackets;
    if (changed || isClearAll) {
        if (isPgEnabled()) {
            await ensurePgInitialized();
            await pgUpsertKv('brackets', payload, _lastSyncTimestamp);
        } else if (isBlobEnabled()) {
            await blobWriteJson(BLOB_BRACKETS_PATH, payload);
        }
    }
    return changed;
}

async function getCompetitorsServerAsync() {
    if (isPgEnabled()) {
        try {
            await ensurePgInitialized();
            const row = await pgReadKv('competitors');
            if (row && Array.isArray(row.data)) {
                _memCompetitors = sanitizeCompetitors(row.data);
                try { fs.writeFileSync(COMPETITORS_FILE, JSON.stringify(_memCompetitors, null, 2), 'utf8'); } catch (e) {}
                return _memCompetitors;
            }
        } catch (err) {
            console.warn('[PG] getCompetitorsServerAsync fallback:', err && err.message);
        }
    }
    if (!isBlobEnabled()) return getCompetitorsServer();
    const data = await blobReadJson(BLOB_COMPETITORS_PATH);
    if (Array.isArray(data)) {
        _memCompetitors = sanitizeCompetitors(data);
        try { fs.writeFileSync(COMPETITORS_FILE, JSON.stringify(_memCompetitors, null, 2), 'utf8'); } catch (e) {}
        return _memCompetitors;
    }
    return getCompetitorsServer();
}

async function saveCompetitorsServerAsync(incoming, isClearAll = false) {
    const changed = saveCompetitorsServer(incoming, isClearAll);
    const payload = isClearAll ? [] : _memCompetitors;
    if (changed || isClearAll) {
        if (isPgEnabled()) {
            await ensurePgInitialized();
            await pgUpsertKv('competitors', payload, _lastSyncTimestamp);
        } else if (isBlobEnabled()) {
            await blobWriteJson(BLOB_COMPETITORS_PATH, payload);
        }
    }
    return changed;
}

async function getCourtsServerAsync() {
    if (isPgEnabled()) {
        try {
            await ensurePgInitialized();
            const row = await pgReadKv('courts');
            if (row && row.data && typeof row.data === 'object') {
                _memCourts = sanitizeCourts(row.data);
                try { fs.writeFileSync(COURTS_FILE, JSON.stringify(_memCourts, null, 2), 'utf8'); } catch (e) {}
                return _memCourts;
            }
        } catch (err) {
            console.warn('[PG] getCourtsServerAsync fallback:', err && err.message);
        }
    }
    if (!isBlobEnabled()) return getCourtsServer();
    const data = await blobReadJson(BLOB_COURTS_PATH);
    if (data && typeof data === 'object') {
        _memCourts = sanitizeCourts(data);
        try { fs.writeFileSync(COURTS_FILE, JSON.stringify(_memCourts, null, 2), 'utf8'); } catch (e) {}
        return _memCourts;
    }
    return getCourtsServer();
}

async function saveCourtsServerAsync(courts, isClearAll = false) {
    const changed = saveCourtsServer(courts);
    const payload = isClearAll ? {} : _memCourts;
    if (changed || isClearAll) {
        if (isPgEnabled()) {
            await ensurePgInitialized();
            await pgUpsertKv('courts', payload, _lastSyncTimestamp);
        } else if (isBlobEnabled()) {
            await blobWriteJson(BLOB_COURTS_PATH, payload);
        }
    }
    return changed;
}

function getPayments() {
    try {
        if (fs.existsSync(PAYMENTS_FILE)) {
            const raw = fs.readFileSync(PAYMENTS_FILE, 'utf8');
            _memPayments = JSON.parse(raw);
            return _memPayments;
        }
    } catch (e) {
        console.error('Error reading payments file:', e);
    }
    return _memPayments;
}

function savePayments(payments) {
    _memPayments = payments;
    try {
        fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(payments, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error('Error saving payments to file:', e);
        return true; // Still preserved in memory
    }
}

function getPaymentSettings() {
    try {
        if (fs.existsSync(SETTINGS_FILE)) {
            const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
            _memSettings = JSON.parse(raw);
            return _memSettings;
        }
    } catch (e) {
        console.error('Error reading settings file:', e);
    }
    return _memSettings;
}

function savePaymentSettings(settings) {
    _memSettings = settings;
    try {
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error('Error saving settings to file:', e);
        return true;
    }
}

function parseJsonBody(req) {
    return new Promise((resolve, reject) => {
        if (req.body && typeof req.body === 'object') {
            return resolve(req.body);
        }
        if (typeof req.body === 'string') {
            try {
                return resolve(req.body ? JSON.parse(req.body) : {});
            } catch (e) {
                return reject(e);
            }
        }
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 10 * 1024 * 1024) {
                req.destroy();
                reject(new Error('Request entity too large'));
            }
        });
        req.on('end', () => {
            try {
                resolve(body.trim() ? JSON.parse(body) : {});
            } catch (err) {
                reject(err);
            }
        });
        req.on('error', reject);
    });
}

function loadEnvVariables() {
    try {
        const candidatePaths = [
            path.join(__dirname, '.env'),
            path.join(__dirname, '../.env')
        ];
        for (const p of candidatePaths) {
            if (fs.existsSync(p)) {
                const lines = fs.readFileSync(p, 'utf8').split('\n');
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (trimmed && !trimmed.startsWith('#')) {
                        const idx = trimmed.indexOf('=');
                        if (idx > 0) {
                            const key = trimmed.slice(0, idx).trim();
                            const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
                            if (!process.env[key]) process.env[key] = val;
                        }
                    }
                }
                break;
            }
        }
    } catch (e) {}
}
loadEnvVariables();

function authenticateApiKey(req) {
    const configuredKey = (process.env.KYORIX_API_KEY || 'kyorix_sec_kukkiwon2026_live_token').trim();
    const headerKey = req.headers['x-kyorix-api-key'] || req.headers['X-Kyorix-API-Key'];
    const authHeader = req.headers['authorization'] || req.headers['Authorization'] || '';
    const bearerToken = String(authHeader).startsWith('Bearer ') ? String(authHeader).slice(7).trim() : '';
    const provided = (headerKey || bearerToken || '').toString().trim();
    return Boolean(provided && configuredKey && provided === configuredKey);
}

function deduceCategoryFromDob(dobStr, gender) {
    let division = 'Senior';
    if (dobStr) {
        try {
            const dob = new Date(dobStr);
            if (!isNaN(dob.getTime())) {
                const now = new Date();
                let age = now.getFullYear() - dob.getFullYear();
                const m = now.getMonth() - dob.getMonth();
                if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) {
                    age--;
                }
                if (age < 8) division = 'Children';
                else if (age <= 11) division = 'Sub-Junior';
                else if (age <= 14) division = 'Cadet';
                else if (age <= 17) division = 'Junior';
                else division = 'Senior';
            }
        } catch (e) {}
    }
    const gen = (gender || 'Male').toLowerCase().startsWith('f') ? 'Female' : 'Male';
    return `${division} ${gen}`;
}

function formatBeltRank(beltRank) {
    if (!beltRank) return 'Black Belt';
    const clean = beltRank.replace(/_/g, ' ').toLowerCase();
    return clean.replace(/\b\w/g, c => c.toUpperCase());
}

function normalizePodiumForKukkiwon(pod, athletes = null) {
    if (!athletes) athletes = typeof getAthletesServer === 'function' ? getAthletesServer() : [];

    if (pod.discipline && pod.category_name && pod.gold && pod.gold.athlete_name) {
        return pod;
    }

    const catName = pod.category_name || pod.division || pod.category || 'Senior Male Kyorugi';
    const lowerCat = catName.toLowerCase();
    const catCode = pod.category_code || pod.categoryCode || '';

    let discipline = 'KYORUGI';
    if (lowerCat.includes('poomsae') || lowerCat.startsWith('po-') || catCode.startsWith('PO-')) discipline = 'POOMSAE';
    else if (lowerCat.includes('kyukpa') || lowerCat.includes('breaking') || lowerCat.startsWith('brk-') || catCode.startsWith('BRK-')) discipline = 'KYUKPA';
    else if (lowerCat.includes('speed') || lowerCat.startsWith('sk-') || catCode.startsWith('SK-')) discipline = 'SPEED_KICKING';
    else if (lowerCat.includes('virtual') || lowerCat.startsWith('vt-') || catCode.startsWith('VT-')) discipline = 'VIRTUAL_TKD';

    let division = 'SENIOR';
    if (lowerCat.includes('child') || lowerCat.includes('under 8') || lowerCat.includes('-chi-') || catCode.includes('-CHI-')) division = 'CHILDREN';
    else if (lowerCat.includes('sub-junior') || lowerCat.includes('sub junior') || lowerCat.includes('-sub-') || lowerCat.includes('subjun') || catCode.includes('-SUB-')) division = 'SUB-JUNIOR';
    else if (lowerCat.includes('cadet') || lowerCat.includes('-cad-') || catCode.includes('-CAD-')) division = 'CADET';
    else if (lowerCat.includes('junior') || lowerCat.includes('-jun-') || catCode.includes('-JUN-')) division = 'JUNIOR';
    else if (lowerCat.includes('senior') || lowerCat.includes('-sen-') || catCode.includes('-SEN-')) division = 'SENIOR';
    else if (lowerCat.includes('master')) division = 'MASTERS';
    else if (lowerCat.includes('peewee')) division = 'CHILDREN';

    let tier = 'REGULAR';
    if (lowerCat.includes('fresh') || lowerCat.includes('-fr-') || catCode.includes('-FR-')) tier = 'FRESHERS';

    let gender = 'MALE';
    if (lowerCat.includes('female') || lowerCat.includes('women') || lowerCat.includes('girl') || lowerCat.includes('-f-') || catCode.includes('-F-')) {
        gender = 'FEMALE';
    }

    const findAthleteKukkiwonId = (name, compId) => {
        if (!name && !compId) return '';
        const norm = (name || '').trim().toLowerCase();
        const found = athletes.find(a => 
            (compId && (a.id === compId || a.athleteId === compId)) ||
            (norm && (a.name || '').trim().toLowerCase() === norm)
        );
        return found ? (found.kukkiwonDanNumber || found.kukkiwonId || '') : '';
    };

    const formatWinnerObj = (winner) => {
        if (!winner) return null;
        const athName = winner.athlete_name || winner.athlete || winner.name || '';
        const acadName = winner.academy_name || winner.academy || winner.dojang || winner.club || 'Independent';
        const kId = winner.kukkiwon_id || winner.kukkiwonDanNumber || findAthleteKukkiwonId(athName, winner.id);
        const res = {
            athlete_name: athName,
            academy_name: acadName
        };
        if (kId) res.kukkiwon_id = kId;
        return res;
    };

    const gold = formatWinnerObj(pod.gold);
    const silver = formatWinnerObj(pod.silver);

    let bronze1 = null;
    let bronze2 = null;

    if (pod.bronze_1) {
        bronze1 = formatWinnerObj(pod.bronze_1);
    } else if (Array.isArray(pod.bronze) && pod.bronze.length > 0) {
        bronze1 = formatWinnerObj(pod.bronze[0]);
        if (pod.bronze.length > 1) {
            bronze2 = formatWinnerObj(pod.bronze[1]);
        }
    } else if (pod.bronze && typeof pod.bronze === 'object') {
        bronze1 = formatWinnerObj(pod.bronze);
    }

    const result = {
        discipline,
        division,
        tier,
        category_name: catName,
        category_code: catCode,
        gender,
        gold,
        silver
    };

    if (bronze1) result.bronze_1 = bronze1;
    if (bronze2) result.bronze_2 = bronze2;

    return result;
}

function compileCompletedPodiumsFromBrackets() {
    const brackets = getBracketsServer();
    const athletes = getAthletesServer();
    const podiums = [];

    const resolveWinner = (match) => {
        if (!match || (match.status !== 'completed' && match.status !== 'COMPLETED')) return null;
        let wId = String(match.winnerId || '').trim().toLowerCase();
        if (match.p1 && (String(match.p1.id).toLowerCase() === wId || (match.p1.name && match.p1.name.toLowerCase() === wId))) return match.p1;
        if (match.p2 && (String(match.p2.id).toLowerCase() === wId || (match.p2.name && match.p2.name.toLowerCase() === wId))) return match.p2;
        if (wId === 'chung' || wId === 'blue' || wId === 'p1') return match.p1 || match.chung;
        if (wId === 'hong' || wId === 'red' || wId === 'p2') return match.p2 || match.hong;
        if (match.winner && match.winner.name) return match.winner;
        return match.p1 || match.chung || null;
    };

    const resolveLoser = (match) => {
        if (!match || (match.status !== 'completed' && match.status !== 'COMPLETED')) return null;
        const w = resolveWinner(match);
        if (!w) return null;
        const wName = (w.name || '').trim().toLowerCase();
        if (match.p1 && (match.p1.name || '').trim().toLowerCase() !== wName) return match.p1;
        if (match.p2 && (match.p2.name || '').trim().toLowerCase() !== wName) return match.p2;
        if (match.chung && (match.chung.name || '').trim().toLowerCase() !== wName) return match.chung;
        if (match.hong && (match.hong.name || '').trim().toLowerCase() !== wName) return match.hong;
        return null;
    };

    for (const divKey of Object.keys(brackets)) {
        const rounds = brackets[divKey];
        if (!Array.isArray(rounds) || rounds.length === 0) continue;

        const finalRound = rounds[rounds.length - 1];
        if (!Array.isArray(finalRound) || finalRound.length === 0) continue;

        const finalMatch = finalRound[0];
        if (!finalMatch || (finalMatch.status !== 'completed' && finalMatch.status !== 'COMPLETED')) continue;

        const goldComp = resolveWinner(finalMatch);
        const silverComp = resolveLoser(finalMatch);
        if (!goldComp) continue;

        const bronzes = [];
        if (rounds.length >= 2) {
            const semiRound = rounds[rounds.length - 2];
            if (Array.isArray(semiRound)) {
                semiRound.forEach(sm => {
                    const semiLoser = resolveLoser(sm);
                    if (semiLoser && semiLoser.name) {
                        bronzes.push(semiLoser);
                    }
                });
            }
        }

        const rawPodium = {
            category_name: divKey,
            gold: goldComp,
            silver: silverComp,
            bronze: bronzes
        };

        podiums.push(normalizePodiumForKukkiwon(rawPodium, athletes));
    }

    return podiums;
}

function sendJson(res, statusCode, data) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, X-Kyorix-API-Key, x-kyorix-api-key, X-Idempotency-Key, x-idempotency-key, X-Kyorix-Signature, x-kyorix-signature'
    });
    res.end(JSON.stringify(data));
}

function normalizeIncomingGender(rawGender) {
    const g = String(rawGender || 'Male').trim().toUpperCase();
    if (g.startsWith('F')) return 'Female';
    if (g.startsWith('O')) return 'Other';
    return 'Male';
}

function slugifyAcademyKey(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'academy';
}

function isIndividualAcademyName(name) {
    const low = String(name || '').trim().toLowerCase();
    return !low || low === 'independent' || low === 'independent competitor' || low === 'individual competitor' || low === 'individual (unattached)' || low === 'individual';
}

function buildAcademyCode(name, explicitCode) {
    if (explicitCode && String(explicitCode).trim()) return String(explicitCode).trim().toUpperCase();
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return 'IND';
    const initials = words.map(w => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return (initials || words[0].slice(0, 4)).slice(0, 4).toUpperCase();
}

function computeAgeFromDob(dobStr) {
    if (!dobStr) return null;
    try {
        const dob = new Date(dobStr);
        if (isNaN(dob.getTime())) return null;
        const now = new Date();
        let age = now.getFullYear() - dob.getFullYear();
        const m = now.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
        return age >= 0 && age < 120 ? age : null;
    } catch (e) {
        return null;
    }
}

function mapBeltRankToId(beltRank) {
    const b = String(beltRank || '').toLowerCase();
    if (b.includes('white')) return 'white';
    if (b.includes('yellow')) return 'yellow';
    if (b.includes('green')) return 'green';
    if (b.includes('blue')) return 'blue';
    if (b.includes('red')) return 'red';
    if (b.includes('poom')) return 'poom-1';
    if (b.includes('4') || b.includes('5') || b.includes('6') || b.includes('7') || b.includes('8') || b.includes('9') || b.includes('master')) return 'dan-4';
    if (b.includes('3')) return 'dan-3';
    if (b.includes('2')) return 'dan-2';
    if (b.includes('dan') || b.includes('black')) return 'dan-1';
    return 'dan-1';
}

function deriveSyncedDiscipline(item, catText, wtText, catCode) {
    const explicit = String(item.discipline || '').trim().toLowerCase();
    const code = String(catCode || '').toUpperCase();
    const combined = `${explicit} ${catText} ${wtText}`.toLowerCase();
    if (code.startsWith('PO-') || combined.includes('poomsae') || combined.includes('recognised individual') || combined.includes('mix pair') || combined.includes('recognised team')) return 'Poomsae';
    if (code.startsWith('BRK-') || combined.includes('kyukpa') || combined.includes('breaking') || combined.includes('knife hand') || combined.includes('jireugi')) return 'Kyukpa';
    if (code.startsWith('SK-') || combined.includes('speed kicking') || combined.includes('front kick') || combined.includes('round house') || combined.includes('turning kick')) return 'Speed Kicking';
    if (code.startsWith('VT-') || combined.includes('virtual')) return 'Virtual Taekwondo';
    return 'Kyorugi';
}

function deriveSyncedTier(item, catText, wtText, catCode, beltRank) {
    const explicit = String(item.tier || '').trim().toLowerCase();
    if (explicit === 'freshers' || explicit === 'fresher') return 'freshers';
    if (explicit === 'regular') return 'regular';
    const code = String(catCode || '').toUpperCase();
    if (code.includes('-FR-') || code.startsWith('PO-IND-FR') || code.startsWith('PO-PAIR-FR') || code.startsWith('PO-TEAM-FR')) return 'freshers';
    if (code.includes('-REG-')) return 'regular';
    const combined = `${catText} ${wtText}`.toLowerCase();
    if (combined.includes('fresher')) return 'freshers';
    if (combined.includes('regular')) return 'regular';
    const b = String(beltRank || '').toLowerCase();
    if (/white|yellow|green|blue|red|orange|purple|brown|kup|geup|color/.test(b) && !/black|dan|poom/.test(b)) {
        return 'freshers';
    }
    return 'regular';
}

function deriveSyncedDivision(item, catText, wtText, catCode, age) {
    const explicit = String(item.division || '').trim().toLowerCase();
    if (['children', 'sub-junior', 'cadet', 'junior', 'senior'].includes(explicit)) return explicit;
    const code = String(catCode || '').toUpperCase();
    if (code.includes('-CHI-') || code.includes('-CHILD-')) return 'children';
    if (code.includes('-SUB-') || code.includes('-SUBJUN-')) return 'sub-junior';
    if (code.includes('-CAD-')) return 'cadet';
    if (code.includes('-JUN-') && !code.includes('SUBJUN')) return 'junior';
    if (code.includes('-SEN-') || code.includes('-U30') || code.includes('-A30') || code.includes('-MAS')) return 'senior';
    const combined = `${explicit} ${catText} ${wtText}`.toLowerCase();
    if (combined.includes('sub-junior') || combined.includes('sub junior') || combined.includes('subjun')) return 'sub-junior';
    if (combined.includes('children') || combined.includes('under 8') || combined.includes('under 12')) return 'children';
    if (combined.includes('cadet')) return 'cadet';
    if (combined.includes('junior') && !combined.includes('sub')) return 'junior';
    if (combined.includes('senior') || combined.includes('over 17') || combined.includes('18+') || combined.includes('master')) return 'senior';
    if (typeof age === 'number') {
        if (age < 8) return 'children';
        if (age <= 11) return 'sub-junior';
        if (age <= 14) return 'cadet';
        if (age <= 17) return 'junior';
        return 'senior';
    }
    return 'senior';
}

function normalizeSyncedStatus(rawStatus, existingStatus) {
    if (existingStatus === 'Passed') return 'Passed';
    const s = String(rawStatus || '').trim().toUpperCase();
    if (s === 'SUBMITTED' || s === 'PENDING') return 'Pending';
    if (s === 'APPROVED' || s === 'CONFIRMED') return 'Confirmed';
    return existingStatus || 'Confirmed';
}

function resolveRequestedPath(req, parsedUrl) {
    let pathname = (parsedUrl && parsedUrl.pathname) ? parsedUrl.pathname : '/';
    if ((pathname === '/api/index' || pathname === '/api/index.js' || pathname === '/api') && parsedUrl.query && parsedUrl.query.__path) {
        pathname = Array.isArray(parsedUrl.query.__path) ? parsedUrl.query.__path[0] : parsedUrl.query.__path;
        delete parsedUrl.query.__path;
    }
    if (!pathname.startsWith('/')) pathname = '/' + pathname;
    if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
    return pathname;
}

module.exports = async function handler(req, res) {
    // Handle CORS preflight
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, HEAD, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, X-Kyorix-API-Key, x-kyorix-api-key, X-Idempotency-Key, x-idempotency-key, X-Kyorix-Signature, x-kyorix-signature'
        });
        res.end();
        return;
    }

    const parsedUrl = url.parse(req.url, true);
    const pathname = resolveRequestedPath(req, parsedUrl);
    const method = req.method;

    // =========================================================================
    // KUKKIWON CUP INTEGRATION ENDPOINTS
    // =========================================================================

    // 0A. GET /api/v1/health (Public health check)
    if ((method === 'GET' || method === 'HEAD') && pathname === '/api/v1/health') {
        if (method === 'HEAD') {
            res.writeHead(200, {
                'Content-Type': 'application/json; charset=utf-8',
                'Access-Control-Allow-Origin': '*'
            });
            res.end();
            return;
        }
        let dbHealth = {};
        if (isPgEnabled()) {
            try {
                await ensurePgInitialized();
                const pool = getPgPool();
                const { rows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM kyorix_athletes');
                dbHealth = { database: 'neon-postgres', athleteCount: rows[0] ? rows[0].cnt : 0 };
            } catch (dbErr) {
                let fallbackCount = Array.isArray(_memAthletes) ? _memAthletes.length : 0;
                if (fallbackCount === 0 && isBlobEnabled()) {
                    try {
                        const master = await blobReadJson(BLOB_ATHLETES_MASTER_PATH);
                        if (master && Array.isArray(master.athletes) && !(master.clearTimestamp > 0)) {
                            fallbackCount = master.athletes.length;
                        }
                    } catch (e) {}
                }
                dbHealth = { database: 'fallback', athleteCount: fallbackCount, dbWarning: dbErr && dbErr.message };
            }
        }
        return sendJson(res, 200, {
            status: 'ok',
            version: '1.0',
            serverTime: new Date().toISOString(),
            ...dbHealth
        });
    }

    // 0B-GET. GET /api/v1/athletes/sync (Inspect synced athletes via JSON)
    if (method === 'GET' && pathname === '/api/v1/athletes/sync') {
        if (!authenticateApiKey(req)) {
            return sendJson(res, 401, {
                success: false,
                error: 'Unauthorized: Invalid or missing X-Kyorix-API-Key header.'
            });
        }
        let allAthletes;
        try {
            allAthletes = await getAthletesServerAsync();
        } catch (err) {
            return sendJson(res, 503, { success: false, dbUnavailable: true, error: err && err.message ? err.message : 'Database temporarily unavailable.' });
        }
        const synced = allAthletes.filter(a => a && a.syncedFrom === 'kukkiwon-cup-championship');
        const limitParam = parseInt(String(parsedUrl.query?.limit || '0'), 10);
        const sliced = !isNaN(limitParam) && limitParam > 0 ? synced.slice(0, limitParam) : synced;
        return sendJson(res, 200, {
            success: true,
            count: sliced.length,
            totalCount: synced.length,
            athletes: sliced,
            timestamp: _lastSyncTimestamp
        });
    }

    // 0B. POST /api/v1/athletes/sync (Protected: ingest registered athletes)
    if (method === 'POST' && pathname === '/api/v1/athletes/sync') {
        if (!authenticateApiKey(req)) {
            return sendJson(res, 401, {
                success: false,
                error: 'Unauthorized: Invalid or missing X-Kyorix-API-Key header.'
            });
        }

        try {
            const headerIdempotencyKey = (req.headers['x-idempotency-key'] || '').toString().trim();
            const body = await parseJsonBody(req);
            const rawList = Array.isArray(body)
                ? body
                : (Array.isArray(body.athletes) ? body.athletes : (body && typeof body === 'object' && Object.keys(body).length > 0 ? [body] : []));

            if (rawList.length === 0) {
                return sendJson(res, 400, {
                    success: false,
                    error: 'Empty athlete payload received.'
                });
            }

            let currentAthletes;
            if (isPgEnabled()) {
                await ensurePgInitialized();
                currentAthletes = await pgFindMatchingAthletes(rawList);
            } else {
                currentAthletes = await getAthletesServerAsync();
            }
            const ingestedAthletes = [];

            for (const item of rawList) {
                if (!item || typeof item !== 'object') continue;

                const localId = (item.athleteId || item.localAthleteId || item.id || '').toString().trim();
                const incomingRegId = (item.registrationId || item.kyorixRegistrationId || '').toString().trim();
                const itemIdempotencyKey = (item.idempotencyKey || (rawList.length === 1 ? headerIdempotencyKey : '') || '').toString().trim();

                const firstName = (item.firstName || '').trim();
                const lastName = (item.lastName || '').trim();
                let fullName = (item.name || `${firstName} ${lastName}`).trim();
                if (!fullName && localId) fullName = `Athlete ${localId}`;

                const academy = (item.academyName || item.dojangName || item.club || 'Independent Competitor').toString().trim();
                const gender = normalizeIncomingGender(item.gender);
                const dob = (item.dateOfBirth || item.dob || '').toString().trim();
                const kukkiwonDan = (
                    item.kukkiwonDanNumber ||
                    item.kukkiwonId ||
                    item.kukkiwon_id ||
                    item.athleteKukkiwonId ||
                    ''
                ).toString().trim();
                const beltRank = (item.beltRank || item.rank || '1ST_DAN_BLACK').toString().trim();
                const beltName = formatBeltRank(beltRank);

                // Idempotent upsert matching: match registrationId first; never merge distinct registrationIds even if athleteId matches
                const existingIdx = currentAthletes.findIndex(a => {
                    if (!a) return false;
                    const existingRegId = (a.registrationId || a.kyorixRegistrationId || '').toString().trim();
                    const existingLocalId = (a.localAthleteId || a.athleteId || '').toString().trim();
                    const hasConflictingRegId = Boolean(incomingRegId && existingRegId && existingRegId !== incomingRegId);
                    if (hasConflictingRegId) return false;

                    if (incomingRegId && existingRegId && existingRegId === incomingRegId) {
                        return true;
                    }
                    if (itemIdempotencyKey && (a.idempotencyKey === itemIdempotencyKey || (Array.isArray(a.idempotencyKeys) && a.idempotencyKeys.includes(itemIdempotencyKey)))) {
                        return true;
                    }
                    if (localId && (
                        a.athleteId === localId ||
                        a.localAthleteId === localId ||
                        a.id === localId ||
                        a.kyorixAthleteId === localId ||
                        a.id === `ath-${localId}`
                    )) {
                        return true;
                    }
                    const hasConflictingLocalId = Boolean(localId && existingLocalId && existingLocalId !== localId);
                    const dobA = (a.dateOfBirth || a.dob || '').toString().slice(0, 10);
                    const dobB = (dob || '').toString().slice(0, 10);
                    const dobCompatible = !dobA || !dobB || dobA === dobB;

                    if (!hasConflictingLocalId && dobCompatible &&
                        fullName && academy &&
                        (a.name || '').trim().toLowerCase() === fullName.toLowerCase() &&
                        (a.dojangName || a.academyName || a.club || '').trim().toLowerCase() === academy.toLowerCase()) {
                        return true;
                    }
                    return false;
                });

                const existing = existingIdx >= 0 ? currentAthletes[existingIdx] : null;
                const candidateBaseId = localId ? (localId.startsWith('ath-') ? localId : `ath-${localId}`) : '';
                const baseIdTakenByOtherReg = Boolean(
                    candidateBaseId &&
                    incomingRegId &&
                    currentAthletes.some(a =>
                        a &&
                        a.id === candidateBaseId &&
                        (a.registrationId || a.kyorixRegistrationId || '').toString().trim() &&
                        (a.registrationId || a.kyorixRegistrationId || '').toString().trim() !== incomingRegId
                    )
                );
                const uniqueFallbackId = incomingRegId
                    ? `ath-reg-${incomingRegId}`
                    : ('ath-' + Date.now().toString(36) + '-' + Math.floor(100 + Math.random() * 900));
                const assignedKyorixAthleteId = (existing && (existing.kyorixAthleteId || existing.id))
                    || (candidateBaseId
                        ? (baseIdTakenByOtherReg ? `${candidateBaseId}-${incomingRegId.slice(0, 8)}` : candidateBaseId)
                        : uniqueFallbackId);
                const assignedKyorixRegId = (existing && (existing.kyorixRegistrationId || existing.registrationId))
                    || incomingRegId
                    || ('KKC-REG-' + (localId || Date.now().toString(36)));

                const incomingPhoto = (item.photo || item.photoUrl || item.avatar || (existing && (existing.photo || existing.photoUrl)) || '').toString().trim();
                const incomingWeightClass = (item.weightClass || item.weightCategory || item.weightDivision || (item.weightKg ? `${item.weightKg}kg` : '') || (existing && existing.weightClass) || '').toString().trim();
                const incomingWeightKg = item.weightKg !== undefined && item.weightKg !== null && item.weightKg !== ''
                    ? item.weightKg
                    : (item.measuredWeight !== undefined ? item.measuredWeight : (existing ? (existing.weightKg ?? existing.measuredWeight ?? null) : null));
                const numericWeight = (incomingWeightKg !== null && incomingWeightKg !== '' && !isNaN(parseFloat(incomingWeightKg)))
                    ? parseFloat(incomingWeightKg)
                    : (existing && existing.weight ? existing.weight : null);
                const incomingPaymentStatus = (item.paymentStatus || (existing && existing.paymentStatus) || 'Paid').toString().trim();
                const resolvedStatus = normalizeSyncedStatus(item.status, existing && existing.status);

                const rawCatText = (item.category || item.categoryName || item.ageCategory || (existing && existing.category) || '').toString().trim();
                const incomingCatCode = (item.categoryCode || (existing && existing.categoryCode) || '').toString().trim().toUpperCase();
                const computedAge = computeAgeFromDob(dob) ?? (existing && typeof existing.age === 'number' ? existing.age : null);
                const resolvedDiscipline = deriveSyncedDiscipline(item, rawCatText, incomingWeightClass, incomingCatCode);
                const resolvedTier = deriveSyncedTier(item, rawCatText, incomingWeightClass, incomingCatCode, beltRank);
                const resolvedDivision = deriveSyncedDivision(item, rawCatText, incomingWeightClass, incomingCatCode, computedAge);
                const resolvedBeltId = mapBeltRankToId(beltRank);
                const divDisplayMap = {
                    'children': 'Children',
                    'sub-junior': 'Sub-Junior',
                    'cadet': 'Cadet',
                    'junior': 'Junior',
                    'senior': 'Senior'
                };
                const resolvedCategory = rawCatText || deduceCategoryFromDob(dob, gender) || `${divDisplayMap[resolvedDivision] || 'Senior'} ${gender}`;
                const isIndAcad = isIndividualAcademyName(academy);
                const existingDojangId = existing && existing.dojangId && existing.dojangId !== 'ind-competitor' ? existing.dojangId : '';
                const resolvedDojangId = isIndAcad ? 'ind-competitor' : (existingDojangId || ('dojang-' + slugifyAcademyKey(academy)));
                const resolvedDojangCode = isIndAcad ? 'IND' : buildAcademyCode(academy, item.academyCode || item.dojangCode || (existing && existing.dojangCode));

                const idempotencyKeys = Array.from(new Set([
                    ...(existing && Array.isArray(existing.idempotencyKeys) ? existing.idempotencyKeys : []),
                    existing && existing.idempotencyKey,
                    itemIdempotencyKey
                ].filter(Boolean)));

                const athleteRecord = {
                    ...(existing || {}),
                    id: assignedKyorixAthleteId,
                    kyorixAthleteId: assignedKyorixAthleteId,
                    athleteId: localId || (existing && existing.athleteId) || ('ATH-' + Math.floor(100000 + Math.random() * 900000)),
                    localAthleteId: localId || (existing && existing.localAthleteId) || '',
                    registrationId: incomingRegId || (existing && existing.registrationId) || assignedKyorixRegId,
                    kyorixRegistrationId: assignedKyorixRegId,
                    idempotencyKey: itemIdempotencyKey || (existing && existing.idempotencyKey) || '',
                    idempotencyKeys,
                    name: fullName,
                    firstName: firstName || (fullName.split(' ')[0] || ''),
                    lastName: lastName || (fullName.split(' ').slice(1).join(' ') || ''),
                    photo: incomingPhoto,
                    photoUrl: incomingPhoto,
                    avatar: incomingPhoto,
                    gender: gender,
                    dateOfBirth: dob,
                    dob: dob,
                    age: computedAge,
                    beltRank: beltRank,
                    beltName: beltName,
                    belt: beltName,
                    beltId: resolvedBeltId,
                    rank: beltRank,
                    kukkiwonDanNumber: kukkiwonDan,
                    kukkiwonId: kukkiwonDan,
                    kukkiwon_id: kukkiwonDan,
                    athleteKukkiwonId: kukkiwonDan,
                    kukkiwonNo: kukkiwonDan,
                    academyName: academy,
                    dojangName: isIndAcad ? 'Individual Competitor' : academy,
                    club: isIndAcad ? 'Individual Competitor' : academy,
                    dojangId: resolvedDojangId,
                    dojangCode: resolvedDojangCode,
                    isIndividual: isIndAcad,
                    discipline: resolvedDiscipline,
                    tier: resolvedTier,
                    division: resolvedDivision,
                    category: resolvedCategory,
                    categoryCode: incomingCatCode,
                    weightClass: incomingWeightClass,
                    weightCategory: (item.weightCategory || incomingWeightClass || '').toString().trim(),
                    weightKg: incomingWeightKg,
                    weight: numericWeight,
                    status: resolvedStatus,
                    weighInStatus: (existing && existing.weighInStatus === 'Passed') ? 'Passed' : 'Pending',
                    measuredWeight: (existing && existing.measuredWeight) || numericWeight || incomingWeightKg || null,
                    paymentStatus: incomingPaymentStatus,
                    feeStatus: incomingPaymentStatus,
                    tournId: item.tournId || 'tourn-kukkiwon-2026',
                    tournamentId: item.tournId || 'tourn-kukkiwon-2026',
                    tournamentTitle: 'Kukkiwon Cup India Taekwondo Championship 2026',
                    registeredTournaments: Array.from(new Set([
                        ...(existing && Array.isArray(existing.registeredTournaments) ? existing.registeredTournaments : []),
                        item.tournId,
                        'tourn-kukkiwon-2026',
                        'tourn-state-2026',
                        'tourn-1',
                        'all'
                    ].filter(Boolean))),
                    syncedFrom: 'kukkiwon-cup-championship',
                    syncedAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                };

                if (!athleteRecord.createdAt) athleteRecord.createdAt = new Date().toISOString();

                if (existingIdx >= 0) {
                    currentAthletes[existingIdx] = athleteRecord;
                } else {
                    currentAthletes.unshift(athleteRecord);
                }
                ingestedAthletes.push(athleteRecord);
            }

            if (isPgEnabled()) {
                await upsertAthleteBlobsAsync(ingestedAthletes);
            } else {
                saveAthletesServer(currentAthletes);
                await persistAthletesMasterAsync(currentAthletes, {
                    resetClearTimestamp: true,
                    upsertedOnly: ingestedAthletes
                });
            }

            const primarySynced = ingestedAthletes[0] || {};
            return sendJson(res, 200, {
                success: true,
                kyorixAthleteId: primarySynced.kyorixAthleteId || primarySynced.id || '',
                kyorixRegistrationId: primarySynced.kyorixRegistrationId || primarySynced.registrationId || '',
                message: `Successfully synced ${ingestedAthletes.length} athlete(s) ready for weigh-in and ring assignment.`,
                count: ingestedAthletes.length,
                athletes: ingestedAthletes,
                timestamp: _lastSyncTimestamp
            });
        } catch (err) {
            console.error('Athlete sync error:', err);
            return sendJson(res, 500, {
                success: false,
                error: 'Failed to process athlete sync ingestion: ' + err.message
            });
        }
    }

    // 0C. POST /api/v1/results/publish (Export results & medalists webhook to main site)
    if (method === 'POST' && pathname === '/api/v1/results/publish') {
        try {
            const body = await parseJsonBody(req);
            let podiumsToPublish = [];

            if (body && body.gold && body.category_name) {
                podiumsToPublish.push(body);
            } else if (Array.isArray(body?.podiums)) {
                podiumsToPublish = body.podiums;
            } else if (body && body.podium) {
                podiumsToPublish.push(body.podium);
            } else if (body && body.publishAll === true) {
                podiumsToPublish = compileCompletedPodiumsFromBrackets();
            }

            if (podiumsToPublish.length === 0) {
                return sendJson(res, 400, {
                    success: false,
                    error: 'No valid category podium data provided to publish.'
                });
            }

            const targetUrl = (process.env.KUKKIWON_API_URL || 'https://kukkiwon-cup-championship.vercel.app').replace(/\/$/, '') + '/api/admin/results';
            const apiKey = process.env.KYORIX_API_KEY || '';
            const publishResults = [];

            for (const pod of podiumsToPublish) {
                const formatted = normalizePodiumForKukkiwon(pod);
                try {
                    const fetchRes = await fetch(targetUrl, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'X-Kyorix-API-Key': apiKey
                        },
                        body: JSON.stringify(formatted)
                    });
                    const resText = await fetchRes.text();
                    let resData = null;
                    try { resData = JSON.parse(resText); } catch(e) { resData = resText; }

                    publishResults.push({
                        category_name: formatted.category_name,
                        status: fetchRes.status,
                        ok: fetchRes.ok,
                        response: resData
                    });
                } catch (fetchErr) {
                    publishResults.push({
                        category_name: formatted.category_name,
                        status: 500,
                        ok: false,
                        error: fetchErr.message
                    });
                }
            }

            const allOk = publishResults.every(r => r.ok);
            return sendJson(res, allOk ? 200 : 207, {
                success: allOk,
                message: allOk 
                    ? `Successfully published ${publishResults.length} category podium(s) to Kukkiwon Cup site.`
                    : `Published with partial status: ${publishResults.filter(r => r.ok).length}/${publishResults.length} succeeded.`,
                targetUrl,
                results: publishResults
            });
        } catch (err) {
            console.error('Publish results error:', err);
            return sendJson(res, 500, { success: false, error: 'Failed to publish results: ' + err.message });
        }
    }

    // 1. POST /api/payments/submit-utr
    if (method === 'POST' && pathname === '/api/payments/submit-utr') {
        try {
            const body = await parseJsonBody(req);
            let { utr, userName, mobile, email, purpose, amount, notes, metadata } = body;

            utr = (utr || '').toString().trim().replace(/\s+/g, '');
            if (!/^\d{12}$/.test(utr)) {
                return sendJson(res, 400, {
                    success: false,
                    error: 'Invalid UTR Number. Must be exactly 12 numeric digits.'
                });
            }

            if (!userName || !userName.trim()) {
                return sendJson(res, 400, {
                    success: false,
                    error: 'Payer name is required.'
                });
            }

            const parsedAmount = parseFloat(amount) || 0;
            if (parsedAmount <= 0) {
                return sendJson(res, 400, {
                    success: false,
                    error: 'Amount must be greater than 0.'
                });
            }

            const payments = getPayments();

            const existing = payments.find(p => p.utr === utr);
            if (existing) {
                if (existing.status === 'Approved') {
                    return sendJson(res, 409, {
                        success: false,
                        error: 'This 12-digit UTR has already been approved and settled.',
                        payment: existing
                    });
                } else if (existing.status === 'Pending') {
                    return sendJson(res, 200, {
                        success: true,
                        message: 'This UTR is already submitted and currently under verification.',
                        payment: existing
                    });
                }
            }

            const newPayment = {
                id: 'PAY-' + Date.now().toString().slice(-6) + Math.floor(100 + Math.random() * 900),
                utr: utr,
                userName: userName.trim(),
                mobile: (mobile || '').toString().trim(),
                email: (email || '').toString().trim(),
                purpose: (purpose || 'Championship Entry Fee').toString().trim(),
                amount: parsedAmount,
                notes: (notes || '').toString().trim(),
                metadata: metadata || {},
                entityId: body.entityId || null,
                entityType: body.entityType || null,
                userId: body.userId || null,
                dojangId: body.dojangId || null,
                status: 'Pending',
                createdAt: new Date().toISOString(),
                approvedAt: null,
                rejectedAt: null,
                rejectReason: null
            };

            // If athleteData or entityType === 'athlete', persist athlete in server storage
            let savedAthlete = null;
            try {
                const athletes = getAthletesServer();
                let athData = body.athleteData || body.athlete;
                let parsedAthName = userName.trim();
                let parsedDojangName = 'Individual Competitor';
                const userAcMatch = parsedAthName.match(/^(.+?)\s*\(([^)]+)\)$/);
                if (userAcMatch) {
                    parsedDojangName = userAcMatch[1].trim();
                    parsedAthName = userAcMatch[2].trim();
                }

                if (!athData && (body.entityType === 'athlete' || !body.entityType)) {
                    athData = {
                        id: body.entityId || ('ath-' + Date.now().toString(36)),
                        athleteId: body.athleteId || ('ATH-' + Math.floor(100000 + Math.random() * 900000)),
                        name: parsedAthName,
                        phone: (mobile || '').toString().trim(),
                        email: (email || '').toString().trim(),
                        dojangName: parsedDojangName,
                        dojangId: 'ind-competitor',
                        dojangCode: 'IND',
                        tournId: body.tournamentId || 'tourn-state-2026',
                        registeredTournaments: [body.tournamentId || 'tourn-state-2026'],
                        status: 'Pending',
                        paymentStatus: 'Pending',
                        feeStatus: 'Pending',
                        utr: utr
                    };
                } else if (athData && athData.name) {
                    const m = athData.name.match(/^(.+?)\s*\(([^)]+)\)$/);
                    if (m) {
                        if (!athData.dojangName || athData.dojangName === 'Individual Competitor') {
                            athData.dojangName = m[1].trim();
                        }
                        athData.name = m[2].trim();
                    }
                }
                if (athData) {
                    const athIdx = athletes.findIndex(a => 
                        (athData.id && a.id === athData.id) || 
                        (athData.athleteId && a.athleteId === athData.athleteId) ||
                        (a.name && a.name.toLowerCase() === athData.name.toLowerCase()) ||
                        (athData.phone && a.phone && a.phone.includes(athData.phone))
                    );
                    const mergedAth = {
                        ...(athIdx >= 0 ? athletes[athIdx] : {}),
                        ...athData,
                        paymentStatus: 'Pending',
                        feeStatus: 'Pending',
                        utr: utr,
                        lastSubmittedUtr: utr,
                        updatedAt: new Date().toISOString()
                    };
                    if (athIdx >= 0) {
                        athletes[athIdx] = mergedAth;
                    } else {
                        athletes.unshift(mergedAth);
                    }
                    saveAthletesServer(athletes);
                    savedAthlete = mergedAth;
                }
            } catch (errAth) {
                console.warn('Could not auto-save athlete on payment submission:', errAth);
            }

            newPayment.athleteData = savedAthlete;
            payments.unshift(newPayment);
            savePayments(payments);

            return sendJson(res, 201, {
                success: true,
                message: 'Payment proof submitted successfully! Verification in progress.',
                payment: newPayment,
                athlete: savedAthlete
            });
        } catch (err) {
            console.error('Submit UTR Error:', err);
            return sendJson(res, 500, { success: false, error: 'Internal server error processing payment submission.' });
        }
    }

    // 2. GET /api/admin/payments
    if (method === 'GET' && pathname === '/api/admin/payments') {
        let payments = getPayments();

        // Auto-reconcile payments from athletes if payments list is empty
        if (!payments || payments.length === 0) {
            try {
                const athletes = getAthletesServer();
                const reconciled = [];
                athletes.forEach((a, idx) => {
                    if (a && (a.paymentStatus === 'Paid' || a.feeStatus === 'Paid' || a.utr)) {
                        reconciled.push({
                            id: a.txnId || ('PAY-' + (a.athleteId || a.id)),
                            utr: a.utr || ('982601000' + String(idx + 1).padStart(2, '0') + '99'),
                            userName: a.name || 'Competitor',
                            mobile: (a.phone || '').replace(/\D/g, '').slice(-10) || '9845110001',
                            email: a.email || '',
                            purpose: `Championship Entry Fee - ${a.name || 'Competitor'}`,
                            amount: 1500,
                            notes: 'Official registration fee settlement',
                            metadata: {},
                            entityId: a.id,
                            entityType: 'athlete',
                            athleteId: a.athleteId || a.id,
                            tournamentId: a.tournId || 'tourn-state-2026',
                            status: (a.paymentStatus === 'Paid' || a.feeStatus === 'Paid') ? 'Approved' : 'Pending',
                            createdAt: a.paidDate ? new Date(a.paidDate).toISOString() : new Date().toISOString(),
                            approvedAt: (a.paymentStatus === 'Paid' || a.feeStatus === 'Paid') ? (a.paidDate ? new Date(a.paidDate).toISOString() : new Date().toISOString()) : null,
                            rejectedAt: null,
                            rejectReason: null
                        });
                    }
                });
                if (reconciled.length > 0) {
                    payments = reconciled;
                    savePayments(payments);
                }
            } catch (errRec) {
                console.warn('Reconcile payments error:', errRec);
            }
        }

        const statusFilter = parsedUrl.query.status;
        const searchQuery = (parsedUrl.query.q || '').toLowerCase().trim();

        let filtered = payments;
        if (statusFilter && statusFilter !== 'All') {
            filtered = filtered.filter(p => p.status.toLowerCase() === statusFilter.toLowerCase());
        }
        if (searchQuery) {
            filtered = filtered.filter(p => 
                (p.utr && p.utr.includes(searchQuery)) ||
                (p.userName && p.userName.toLowerCase().includes(searchQuery)) ||
                (p.mobile && p.mobile.includes(searchQuery)) ||
                (p.purpose && p.purpose.toLowerCase().includes(searchQuery))
            );
        }

        const pendingCount = payments.filter(p => p.status === 'Pending').length;
        const approvedCount = payments.filter(p => p.status === 'Approved').length;
        const rejectedCount = payments.filter(p => p.status === 'Rejected').length;

        return sendJson(res, 200, {
            success: true,
            total: payments.length,
            pendingCount,
            approvedCount,
            rejectedCount,
            payments: filtered
        });
    }

    // 3. PATCH /api/admin/payments/:id/approve
    const approveMatch = pathname.match(/^\/api\/admin\/payments\/([^\/]+)\/approve$/);
    if (method === 'PATCH' && approveMatch) {
        const paymentId = approveMatch[1];
        const payments = getPayments();
        const index = payments.findIndex(p => p.id === paymentId || p.utr === paymentId);

        if (index === -1) {
            return sendJson(res, 404, { success: false, error: 'Payment record not found.' });
        }

        payments[index].status = 'Approved';
        payments[index].approvedAt = new Date().toISOString();
        payments[index].rejectedAt = null;
        payments[index].rejectReason = null;
        savePayments(payments);

        // Also update athlete record in server storage
        let updatedAthlete = null;
        try {
            const athletes = getAthletesServer();
            const pay = payments[index];
            let cleanUserName = pay.userName || '';
            let cleanUserAcademy = '';
            const userMatch = cleanUserName.match(/^(.+?)\s*\(([^)]+)\)$/);
            if (userMatch) {
                cleanUserAcademy = userMatch[1].trim();
                cleanUserName = userMatch[2].trim();
            }

            const athIdx = athletes.findIndex(a => 
                (pay.entityId && (a.id === pay.entityId || a.athleteId === pay.entityId)) ||
                (cleanUserName && a.name && a.name.toLowerCase() === cleanUserName.toLowerCase()) ||
                (pay.userName && a.name && a.name.toLowerCase() === pay.userName.toLowerCase()) ||
                (pay.mobile && a.phone && a.phone.includes(pay.mobile))
            );
            if (athIdx >= 0) {
                const targetTourn = pay.tournamentId || athletes[athIdx].tournId || 'tourn-state-2026';
                const curRegs = Array.isArray(athletes[athIdx].registeredTournaments) ? athletes[athIdx].registeredTournaments : [];
                const updatedRegs = Array.from(new Set([...curRegs, targetTourn, 'tourn-state-2026']));
                
                // If athlete's name was in Academy (Name) format, split it
                let curAthName = athletes[athIdx].name || cleanUserName;
                let curDojang = athletes[athIdx].dojangName || cleanUserAcademy;
                const mAth = curAthName.match(/^(.+?)\s*\(([^)]+)\)$/);
                if (mAth) {
                    if (!curDojang || curDojang === 'Individual Competitor') curDojang = mAth[1].trim();
                    curAthName = mAth[2].trim();
                }

                athletes[athIdx] = {
                    ...athletes[athIdx],
                    name: curAthName,
                    dojangName: curDojang || athletes[athIdx].dojangName || 'Individual Competitor',
                    paymentStatus: 'Paid',
                    feeStatus: 'Paid',
                    paidDate: payments[index].approvedAt.split('T')[0],
                    txnId: payments[index].id,
                    utr: payments[index].utr,
                    tournId: targetTourn,
                    registeredTournaments: updatedRegs,
                    updatedAt: new Date().toISOString()
                };
                saveAthletesServer(athletes);
                updatedAthlete = athletes[athIdx];
            } else if (pay.entityType === 'athlete' || !pay.dojangId) {
                const athData = pay.athleteData || {};
                const targetTourn = pay.tournamentId || athData.tournId || 'tourn-state-2026';
                let athName = cleanUserName || athData.name || 'Competitor';
                let athDojang = cleanUserAcademy || athData.dojangName || 'Individual Competitor';
                const mAth = athName.match(/^(.+?)\s*\(([^)]+)\)$/);
                if (mAth) {
                    if (!athDojang || athDojang === 'Individual Competitor') athDojang = mAth[1].trim();
                    athName = mAth[2].trim();
                }

                const newAth = {
                    id: pay.entityId || athData.id || ('ath-' + Date.now().toString(36)),
                    athleteId: pay.athleteId || athData.athleteId || ('ATH-' + Math.floor(100000 + Math.random() * 900000)),
                    name: athName,
                    phone: pay.mobile || athData.phone || '',
                    email: pay.email || athData.email || '',
                    dojangName: athDojang,
                    dojangId: athData.dojangId || 'ind-competitor',
                    dojangCode: athData.dojangCode || 'IND',
                    category: athData.category || 'Junior (15–17 yrs)',
                    weightClass: athData.weightClass || 'Junior Male U-55 kg',
                    weight: athData.weight || 54.0,
                    beltId: athData.beltId || 'white',
                    beltName: athData.beltName || 'White Belt',
                    gender: athData.gender || 'Male',
                    photo: athData.photo || '',
                    aadharDoc: athData.aadharDoc || '',
                    birthCertDoc: athData.birthCertDoc || '',
                    docStatus: athData.docStatus || 'Pending',
                    status: 'Pending',
                    weighInStatus: 'Pending',
                    measuredWeight: null,
                    paymentStatus: 'Paid',
                    feeStatus: 'Paid',
                    paidDate: payments[index].approvedAt.split('T')[0],
                    txnId: payments[index].id,
                    utr: payments[index].utr,
                    tournId: targetTourn,
                    registeredTournaments: Array.from(new Set([targetTourn, 'tourn-state-2026'])),
                    createdAt: new Date().toISOString()
                };
                athletes.unshift(newAth);
                saveAthletesServer(athletes);
                updatedAthlete = newAth;
            }
        } catch (errAth) {
            console.warn('Could not update athlete on payment approval:', errAth);
        }

        return sendJson(res, 200, {
            success: true,
            message: 'Payment approved successfully.',
            payment: payments[index],
            athlete: updatedAthlete
        });
    }

    // 4. PATCH /api/admin/payments/:id/reject
    const rejectMatch = pathname.match(/^\/api\/admin\/payments\/([^\/]+)\/reject$/);
    if (method === 'PATCH' && rejectMatch) {
        try {
            const paymentId = rejectMatch[1];
            const body = await parseJsonBody(req);
            const reason = body.reason || 'Invalid transaction reference or amount mismatch.';

            const payments = getPayments();
            const index = payments.findIndex(p => p.id === paymentId || p.utr === paymentId);

            if (index === -1) {
                return sendJson(res, 404, { success: false, error: 'Payment record not found.' });
            }

            payments[index].status = 'Rejected';
            payments[index].rejectedAt = new Date().toISOString();
            payments[index].rejectReason = reason;
            savePayments(payments);

            return sendJson(res, 200, {
                success: true,
                message: 'Payment rejected.',
                payment: payments[index]
            });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Error rejecting payment.' });
        }
    }

    // 5. GET /api/payments/user-history
    if (method === 'GET' && pathname === '/api/payments/user-history') {
        const query = (parsedUrl.query.q || '').toLowerCase().trim();
        const payments = getPayments();
        if (!query) {
            return sendJson(res, 200, { success: true, payments });
        }
        const filtered = payments.filter(p => 
            (p.userId && p.userId.toLowerCase().includes(query)) ||
            (p.entityId && p.entityId.toLowerCase().includes(query)) ||
            (p.userName && p.userName.toLowerCase().includes(query)) ||
            (p.mobile && p.mobile.includes(query)) ||
            (p.dojangId && p.dojangId.toLowerCase().includes(query))
        );
        return sendJson(res, 200, { success: true, payments: filtered });
    }

    // 5B. GET /api/payments/:id
    const statusMatch = pathname.match(/^\/api\/payments\/([^\/]+)$/);
    if (method === 'GET' && statusMatch) {
        const idOrUtr = statusMatch[1];
        const payments = getPayments();
        const payment = payments.find(p => p.id === idOrUtr || p.utr === idOrUtr);

        if (!payment) {
            return sendJson(res, 404, { success: false, error: 'Payment not found.' });
        }

        return sendJson(res, 200, {
            success: true,
            payment
        });
    }

    // 6. GET /api/config/bank-details
    if (method === 'GET' && pathname === '/api/config/bank-details') {
        return sendJson(res, 200, {
            success: true,
            config: getPaymentSettings()
        });
    }

    // 7. POST /api/config/bank-details
    if (method === 'POST' && pathname === '/api/config/bank-details') {
        try {
            const body = await parseJsonBody(req);
            const current = getPaymentSettings();
            const updated = {
                ...current,
                ...body,
                updatedAt: new Date().toISOString()
            };
            savePaymentSettings(updated);
            return sendJson(res, 200, {
                success: true,
                message: 'Payment QR & Bank Details updated successfully.',
                config: updated
            });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to update payment settings.' });
        }
    }

    // 8. GET /api/athletes
    if (method === 'GET' && pathname === '/api/athletes') {
        let athletes;
        try {
            athletes = await getAthletesServerAsync();
        } catch (err) {
            return sendJson(res, 503, {
                success: false,
                dbUnavailable: true,
                error: err && err.message ? err.message : 'Database temporarily unavailable.'
            });
        }
        const tournId = parsedUrl.query.tournId;
        const q = (parsedUrl.query.q || '').toLowerCase().trim();
        let filtered = athletes;
        if (tournId && tournId !== 'all') {
            filtered = filtered.filter(a => 
                (Array.isArray(a.registeredTournaments) && a.registeredTournaments.includes(tournId)) ||
                a.tournId === tournId ||
                a.syncedFrom === 'kukkiwon-cup-championship' ||
                ((tournId === 'tourn-kukkiwon-2026' || tournId === 'tourn-state-2026') && (
                    (Array.isArray(a.registeredTournaments) && (a.registeredTournaments.includes('tourn-kukkiwon-2026') || a.registeredTournaments.includes('tourn-state-2026'))) ||
                    a.tournId === 'tourn-kukkiwon-2026' || a.tournId === 'tourn-state-2026'
                )) ||
                !a.registeredTournaments ||
                a.registeredTournaments.length === 0 ||
                a.dojangId === 'ind-competitor' ||
                a.dojangName === 'Individual Competitor' ||
                a.isIndividual
            );
        }
        if (q) {
            filtered = filtered.filter(a => 
                (a.name && a.name.toLowerCase().includes(q)) ||
                (a.athleteId && a.athleteId.toLowerCase().includes(q)) ||
                (a.id && a.id.toLowerCase().includes(q)) ||
                (a.phone && a.phone.includes(q))
            );
        }
        return sendJson(res, 200, {
            success: true,
            count: filtered.length,
            athletes: filtered,
            database: _pgLastError ? 'mirror-backup' : (isPgEnabled() ? 'neon-postgres' : 'blob'),
            dbWarning: _pgLastError || undefined,
            timestamp: _lastSyncTimestamp,
            clearTimestamp: _pgLastError ? 0 : _lastClearTimestamp
        });
    }

    // 8B. DELETE /api/athletes (clear all athletes - ONLY when explicitly confirmed)
    if (method === 'DELETE' && pathname === '/api/athletes') {
        const confirmHeader = String(req.headers['x-confirm-clear-athletes'] || '').toLowerCase() === 'true';
        if (!confirmHeader) {
            return sendJson(res, 400, {
                success: false,
                ignored: true,
                error: 'Blocked unconfirmed DELETE /api/athletes. Explicit confirmation required.'
            });
        }
        await replaceAllAthletesAsync([]);
        return sendJson(res, 200, { success: true, count: 0, message: 'All athletes cleared successfully.', clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp });
    }

    // 9. POST /api/athletes
    if (method === 'POST' && pathname === '/api/athletes') {
        try {
            const body = await parseJsonBody(req);
            const confirmHeader = String(req.headers['x-confirm-clear-athletes'] || '').toLowerCase() === 'true';
            if (Array.isArray(body)) {
                if (body.length === 0) {
                    if (!confirmHeader) {
                        return sendJson(res, 400, { success: false, ignored: true, error: 'Refused empty array overwrite without confirmation.' });
                    }
                    await replaceAllAthletesAsync([]);
                    return sendJson(res, 200, { success: true, count: 0, athletes: [], clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp });
                }
                if (isPgEnabled() && !confirmHeader) {
                    // Upsert batch non-destructively instead of wiping synced Kukkiwon athletes
                    const normalizedBatch = body.filter(x => x && typeof x === 'object' && (x.id || x.athleteId || x.name)).map(x => ({
                        ...x,
                        id: x.id || x.kyorixAthleteId || x.athleteId || ('ath-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)),
                        updatedAt: x.updatedAt || new Date().toISOString()
                    }));
                    await upsertAthleteBlobsAsync(normalizedBatch);
                    return sendJson(res, 200, { success: true, count: normalizedBatch.length, athletes: normalizedBatch, clearTimestamp: 0, timestamp: _lastSyncTimestamp });
                }
                await replaceAllAthletesAsync(body);
                return sendJson(res, 200, { success: true, count: body.length, athletes: body, clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp });
            }
            if (body && body.clearAll === true) {
                if (!confirmHeader && body.confirmClearAthletes !== true) {
                    return sendJson(res, 400, { success: false, ignored: true, error: 'Blocked unconfirmed clearAll on /api/athletes.' });
                }
                await replaceAllAthletesAsync([]);
                return sendJson(res, 200, { success: true, count: 0, message: 'All athletes cleared successfully.', clearTimestamp: _lastClearTimestamp, timestamp: _lastSyncTimestamp });
            }
            if (!body || !body.name) {
                return sendJson(res, 400, { success: false, error: 'Athlete name is required.' });
            }
            let athletes;
            if (isPgEnabled()) {
                await ensurePgInitialized();
                athletes = await pgFindMatchingAthletes([body]);
            } else {
                athletes = await getAthletesServerAsync();
            }
            const athId = body.id || ('ath-' + Date.now().toString(36));
            const athIdx = athletes.findIndex(a => 
                (body.id && a.id === body.id) ||
                (body.athleteId && a.athleteId === body.athleteId) ||
                ((a.name || '').trim().toLowerCase() === (body.name || '').trim().toLowerCase() && body.phone && a.phone && a.phone.includes(body.phone))
            );
            const savedAth = {
                id: athId,
                athleteId: body.athleteId || ('ATH-' + Math.floor(100000 + Math.random() * 900000)),
                status: 'Pending',
                paymentStatus: 'Pending',
                feeStatus: 'Pending',
                dojangName: 'Individual Competitor',
                dojangId: 'ind-competitor',
                dojangCode: 'IND',
                tournId: body.tournId || 'tourn-state-2026',
                registeredTournaments: [body.tournId || 'tourn-state-2026'],
                createdAt: new Date().toISOString(),
                ...(athIdx >= 0 ? athletes[athIdx] : {}),
                ...body,
                updatedAt: new Date().toISOString()
            };
            if (athIdx >= 0) {
                athletes[athIdx] = savedAth;
            } else {
                athletes.unshift(savedAth);
            }
            if (isPgEnabled()) {
                await upsertAthleteBlobsAsync([savedAth], athletes);
            } else {
                saveAthletesServer(athletes);
                await persistAthletesMasterAsync(athletes, { resetClearTimestamp: true });
            }
            return sendJson(res, 201, { success: true, athlete: savedAth });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save athlete.' });
        }
    }

    // 10. PATCH /api/athletes/:id
    const athPatchMatch = pathname.match(/^\/api\/athletes\/([^\/]+)$/);
    if ((method === 'PATCH' || method === 'PUT') && athPatchMatch) {
        try {
            const targetId = athPatchMatch[1];
            const body = await parseJsonBody(req);
            if (isPgEnabled()) {
                await ensurePgInitialized();
                const pool = getPgPool();
                const { rows } = await pool.query(
                    `SELECT data FROM kyorix_athletes
                     WHERE id = $1 OR athlete_id = $1 OR kyorix_athlete_id = $1
                     LIMIT 1`,
                    [targetId]
                );
                if (!rows || rows.length === 0) {
                    return sendJson(res, 404, { success: false, error: 'Athlete not found.' });
                }
                const updatedAth = {
                    ...rows[0].data,
                    ...body,
                    updatedAt: new Date().toISOString()
                };
                await upsertAthleteBlobsAsync([updatedAth]);
                return sendJson(res, 200, { success: true, athlete: updatedAth });
            }
            const athletes = await getAthletesServerAsync();
            const idx = athletes.findIndex(a => a.id === targetId || a.athleteId === targetId);
            if (idx === -1) {
                return sendJson(res, 404, { success: false, error: 'Athlete not found.' });
            }
            athletes[idx] = {
                ...athletes[idx],
                ...body,
                updatedAt: new Date().toISOString()
            };
            saveAthletesServer(athletes);
            await persistAthletesMasterAsync(athletes, { resetClearTimestamp: true });
            return sendJson(res, 200, { success: true, athlete: athletes[idx] });
        } catch (err) {
            const isQuotaOrDb = Boolean(err && (err.code === '53000' || /quota|limit|unavailable|timeout|ECONN/i.test(err.message || '')));
            return sendJson(res, isQuotaOrDb ? 503 : 500, {
                success: false,
                dbUnavailable: isQuotaOrDb,
                error: 'Failed to update athlete: ' + (err && err.message ? err.message : 'Server error')
            });
        }
    }

    // 11. GET /api/brackets
    if (method === 'GET' && pathname === '/api/brackets') {
        const brackets = await getBracketsServerAsync();
        return sendJson(res, 200, { success: true, brackets, timestamp: _lastSyncTimestamp });
    }

    // 12. POST /api/brackets
    if (method === 'POST' && pathname === '/api/brackets') {
        try {
            const body = await parseJsonBody(req);
            const brackets = body.brackets || body || {};
            await saveBracketsServerAsync(brackets);
            return sendJson(res, 200, { success: true, timestamp: _lastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save brackets.' });
        }
    }

    // 13. GET /api/competitors
    if (method === 'GET' && pathname === '/api/competitors') {
        const competitors = await getCompetitorsServerAsync();
        return sendJson(res, 200, { success: true, competitors, timestamp: _lastSyncTimestamp });
    }

    // 14. POST /api/competitors
    if (method === 'POST' && pathname === '/api/competitors') {
        try {
            const body = await parseJsonBody(req);
            const competitors = Array.isArray(body) ? body : (body.competitors || []);
            await saveCompetitorsServerAsync(competitors);
            return sendJson(res, 200, { success: true, timestamp: _lastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save competitors.' });
        }
    }

    // 15. GET /api/courts
    if (method === 'GET' && pathname === '/api/courts') {
        const divisionCourts = await getCourtsServerAsync();
        return sendJson(res, 200, { success: true, divisionCourts, timestamp: _lastSyncTimestamp });
    }

    // 16. POST /api/courts
    if (method === 'POST' && pathname === '/api/courts') {
        try {
            const body = await parseJsonBody(req);
            const courts = body.divisionCourts || body || {};
            await saveCourtsServerAsync(courts);
            return sendJson(res, 200, { success: true, timestamp: _lastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save courts.' });
        }
    }

    // 17. GET /api/live-sync
    if (method === 'GET' && pathname === '/api/live-sync') {
        const sinceTs = parseInt(String(parsedUrl.query?.since || '0'), 10) || 0;
        const sinceCount = parseInt(String(parsedUrl.query?.sinceCount || '-1'), 10);
        if (isPgEnabled() && sinceTs > 0 && sinceCount >= 0) {
            try {
                await ensurePgInitialized();
                const pool = getPgPool();
                const { rows } = await pool.query(`
                    SELECT
                        (SELECT COUNT(*)::int FROM kyorix_athletes) AS ath_cnt,
                        (SELECT COALESCE(MAX(updated_ms), 0)::bigint FROM kyorix_athletes) AS ath_max,
                        (SELECT COALESCE(MAX(updated_ms), 0)::bigint FROM kyorix_kv) AS kv_max,
                        (SELECT data FROM kyorix_kv WHERE key = 'clear_state' LIMIT 1) AS clr
                `);
                const r = rows && rows[0];
                const athCnt = Number(r?.ath_cnt || 0);
                const athMax = Number(r?.ath_max || 0);
                const kvMax = Number(r?.kv_max || 0);
                const maxUpdated = Math.max(athMax, kvMax);
                const clrTs = Number(r?.clr?.clearTimestamp || 0);
                if (maxUpdated > 0 && maxUpdated <= sinceTs && athCnt === sinceCount && clrTs <= sinceTs) {
                    return sendJson(res, 200, {
                        success: true,
                        unchanged: true,
                        athleteCount: athCnt,
                        timestamp: maxUpdated,
                        clearTimestamp: clrTs
                    });
                }
            } catch (e) {}
        }
        let brackets, competitors, divisionCourts, athletes;
        try {
            [brackets, competitors, divisionCourts, athletes] = await Promise.all([
                getBracketsServerAsync(),
                getCompetitorsServerAsync(),
                getCourtsServerAsync(),
                getAthletesServerAsync()
            ]);
        } catch (err) {
            return sendJson(res, 503, {
                success: false,
                dbUnavailable: true,
                error: err && err.message ? err.message : 'Database temporarily unavailable.'
            });
        }
        let latestTs = _lastSyncTimestamp;
        if (isPgEnabled() && !_pgLastError) {
            try {
                const pool = getPgPool();
                const { rows } = await pool.query(`
                    SELECT GREATEST(
                        (SELECT COALESCE(MAX(updated_ms), 0)::bigint FROM kyorix_athletes),
                        (SELECT COALESCE(MAX(updated_ms), 0)::bigint FROM kyorix_kv)
                    ) AS max_ms
                `);
                const pgMax = Number(rows?.[0]?.max_ms || 0);
                if (pgMax > 0) latestTs = pgMax;
            } catch (e) {}
        }
        return sendJson(res, 200, {
            success: true,
            brackets,
            competitors,
            divisionCourts,
            athletes,
            athleteCount: athletes.length,
            database: _pgLastError ? 'mirror-backup' : (isPgEnabled() ? 'neon-postgres' : 'blob'),
            dbWarning: _pgLastError || undefined,
            timestamp: latestTs,
            clearTimestamp: _pgLastError ? 0 : _lastClearTimestamp
        });
    }

    // 18. POST /api/live-sync
    if (method === 'POST' && pathname === '/api/live-sync') {
        try {
            const body = await parseJsonBody(req);
            const confirmHeader = String(req.headers['x-confirm-clear-athletes'] || '').toLowerCase() === 'true';
            const isConfirmAthleteClear = confirmHeader && body && body.confirmClearAthletes === true;
            const isClearAll = !!(body && body.clearAll === true);
            if (isClearAll) {
                const clearOps = [
                    saveBracketsServerAsync({}, true),
                    saveCompetitorsServerAsync([], true),
                    saveCourtsServerAsync({}, true)
                ];
                // Only wipe synced athletes if explicitly confirmed by the Clear All Athletes button
                if (isConfirmAthleteClear) {
                    clearOps.push(replaceAllAthletesAsync([]));
                }
                await Promise.all(clearOps);
            } else {
                const ops = [];
                if (body.brackets) ops.push(saveBracketsServerAsync(body.brackets, false));
                if (body.competitors) ops.push(saveCompetitorsServerAsync(body.competitors, false));
                if (body.divisionCourts) ops.push(saveCourtsServerAsync(body.divisionCourts, false));
                if (Array.isArray(body.athletes) && body.athletes.length > 0) {
                    if (isPgEnabled() && !isConfirmAthleteClear) {
                        const normalizedBatch = body.athletes.filter(x => x && typeof x === 'object' && (x.id || x.athleteId || x.name)).map(x => ({
                            ...x,
                            id: x.id || x.kyorixAthleteId || x.athleteId || ('ath-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)),
                            updatedAt: x.updatedAt || new Date().toISOString()
                        }));
                        ops.push(upsertAthleteBlobsAsync(normalizedBatch));
                    } else if (isConfirmAthleteClear) {
                        ops.push(replaceAllAthletesAsync(body.athletes));
                    }
                }
                await Promise.all(ops);
            }
            const [brackets, competitors, divisionCourts, athletes] = await Promise.all([
                getBracketsServerAsync(),
                getCompetitorsServerAsync(),
                getCourtsServerAsync(),
                getAthletesServerAsync()
            ]);
            return sendJson(res, 200, {
                success: true,
                timestamp: _lastSyncTimestamp,
                clearTimestamp: _lastClearTimestamp,
                brackets,
                competitors,
                divisionCourts,
                athletes
            });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to sync live data.' });
        }
    }

    // Fallback 404 for unknown API routes
    return sendJson(res, 404, {
        success: false,
        error: `Endpoint not found: ${method} ${pathname}`
    });
};
