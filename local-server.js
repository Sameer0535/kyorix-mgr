const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

let PORT = parseInt(process.env.PORT, 10) || 3001;
const DATA_DIR = path.join(__dirname, 'data');
const PAYMENTS_FILE = path.join(DATA_DIR, 'payments.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'payment-settings.json');
const ATHLETES_FILE = path.join(DATA_DIR, 'athletes.json');
const BRACKETS_FILE = path.join(DATA_DIR, 'brackets.json');
const COMPETITORS_FILE = path.join(DATA_DIR, 'competitors.json');
const COURTS_FILE = path.join(DATA_DIR, 'division-courts.json');

// Ensure data directory and file exist
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(PAYMENTS_FILE)) {
    fs.writeFileSync(PAYMENTS_FILE, '[]', 'utf8');
}
if (!fs.existsSync(ATHLETES_FILE)) {
    fs.writeFileSync(ATHLETES_FILE, '[]', 'utf8');
}
if (!fs.existsSync(BRACKETS_FILE)) {
    fs.writeFileSync(BRACKETS_FILE, '{}', 'utf8');
}
if (!fs.existsSync(COMPETITORS_FILE)) {
    fs.writeFileSync(COMPETITORS_FILE, '[]', 'utf8');
}
if (!fs.existsSync(COURTS_FILE)) {
    fs.writeFileSync(COURTS_FILE, '{}', 'utf8');
}
if (!fs.existsSync(SETTINGS_FILE)) {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify({
        enablePaymentPage: true,
        qrImageUrl: '/payment-qr.png',
        accountName: 'DARSHAN A',
        upiId: '9482797451@kotakbank',
        paymentInstructions: 'Please mention student name and program while making payment',
        accountHolderName: 'DARSHAN A',
        accountNumber: '0047818057',
        ifscCode: 'KKBK0008094',
        bankName: 'Kotak Mahindra Bank'
    }, null, 2), 'utf8');
}

let _localLastSyncTimestamp = Date.now();
let _localLastClearTimestamp = 0;
function sanitizeCompetitors(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(item => {
        if (!item) return false;
        const name = (item.name || '').trim();
        const lowerName = name.toLowerCase();
        const id = String(item.id || '');
        const wt = String(item.weightClass || '').toLowerCase();
        const age = String(item.ageCategory || '').toLowerCase();

        // 1. Completely eliminate Senior U-58 or any weight class containing 58
        if (wt.includes('58') || wt.includes('u-58') || (age.includes('senior') && wt.includes('58'))) return false;

        // 2. Remove dummy Player 1..52
        if (/^Player\s+\d+/i.test(name) || id.startsWith('c_large_')) return false;

        // 3. Remove old demo Olympic athletes
        const demoOlympicNames = new Set([
            'lee dae-hoon', 'alexei denisenko', 'joel gonzalez', 'servet tazegul',
            'ahmad abughaush', 'jade jones', 'eva calvo', 'hedaya malak',
            'kimia alizadeh', 'marc-andre', 'park tae-joon', "vito dell'aquila",
            'cheick sallah cisse', 'lutalo muhammad', 'milad beigi', 'albert gaun',
            'oussama oueslati', 'steven lopez', 'aaron cook', 'nikita rafalovich'
        ]);
        if (demoOlympicNames.has(lowerName)) return false;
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
        if (fs.existsSync(BRACKETS_FILE)) return sanitizeBrackets(JSON.parse(fs.readFileSync(BRACKETS_FILE, 'utf8')));
    } catch(e) {}
    return {};
}
function saveBracketsServer(incoming, isClearAll = false) {
    if (!incoming || typeof incoming !== 'object') return false;
    incoming = sanitizeBrackets(incoming);
    const existing = getBracketsServer();
    if (JSON.stringify(existing) === JSON.stringify(incoming)) {
        return false; // Prevent ping-pong loop when data hasn't changed
    }
    if (Object.keys(incoming).length === 0) {
        if (!isClearAll) return false;
        _localLastSyncTimestamp = Date.now();
        try { fs.writeFileSync(BRACKETS_FILE, '{}', 'utf8'); } catch(e) {}
        return true;
    }
    _localLastSyncTimestamp = Date.now();
    try { fs.writeFileSync(BRACKETS_FILE, JSON.stringify(incoming, null, 2), 'utf8'); } catch(e) {}
    return true;
}
function getCompetitorsServer() {
    try {
        if (fs.existsSync(COMPETITORS_FILE)) return sanitizeCompetitors(JSON.parse(fs.readFileSync(COMPETITORS_FILE, 'utf8')));
    } catch(e) {}
    return [];
}
function saveCompetitorsServer(incoming, isClearAll = false) {
    if (!incoming || !Array.isArray(incoming)) return false;
    incoming = sanitizeCompetitors(incoming);
    const existing = getCompetitorsServer();
    if (JSON.stringify(existing) === JSON.stringify(incoming)) {
        return false; // Prevent ping-pong loop when data hasn't changed
    }
    if (incoming.length === 0) {
        if (!isClearAll) return false;
        _localLastSyncTimestamp = Date.now();
        try { fs.writeFileSync(COMPETITORS_FILE, '[]', 'utf8'); } catch(e) {}
        return true;
    }
    _localLastSyncTimestamp = Date.now();
    try { fs.writeFileSync(COMPETITORS_FILE, JSON.stringify(incoming, null, 2), 'utf8'); } catch(e) {}
    return true;
}
function getCourtsServer() {
    try {
        if (fs.existsSync(COURTS_FILE)) return sanitizeCourts(JSON.parse(fs.readFileSync(COURTS_FILE, 'utf8')));
    } catch(e) {}
    return {};
}
function saveCourtsServer(c) {
    c = sanitizeCourts(c);
    const existing = getCourtsServer();
    if (JSON.stringify(existing) === JSON.stringify(c)) {
        return false; // Prevent ping-pong loop when data hasn't changed
    }
    _localLastSyncTimestamp = Date.now();
    try { fs.writeFileSync(COURTS_FILE, JSON.stringify(c, null, 2), 'utf8'); } catch(e) {}
    return true;
}

// Helper to read payments
function getPayments() {
    try {
        const raw = fs.readFileSync(PAYMENTS_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        console.error('Error reading payments:', e);
        return [];
    }
}

// Helper to read payment settings
function getPaymentSettings() {
    try {
        if (fs.existsSync(SETTINGS_FILE)) {
            return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
        }
    } catch (e) {
        console.error('Error reading settings:', e);
    }
    return {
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
}

function savePaymentSettings(settings) {
    try {
        fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error('Error saving settings:', e);
        return false;
    }
}

// Helper to save payments
function savePayments(payments) {
    try {
        fs.writeFileSync(PAYMENTS_FILE, JSON.stringify(payments, null, 2), 'utf8');
        return true;
    } catch (e) {
        console.error('Error saving payments:', e);
        return false;
    }
}

// Helper to get athletes
function getAthletesServer() {
    try {
        if (fs.existsSync(ATHLETES_FILE)) {
            const raw = fs.readFileSync(ATHLETES_FILE, 'utf8');
            return JSON.parse(raw);
        }
    } catch (e) {
        console.error('Error reading athletes:', e);
    }
    return [];
}

// Helper to save athletes
function saveAthletesServer(athletes) {
    try {
        fs.writeFileSync(ATHLETES_FILE, JSON.stringify(athletes, null, 2), 'utf8');
        _localLastSyncTimestamp = Date.now();
        return true;
    } catch (e) {
        console.error('Error saving athletes:', e);
        return false;
    }
}

// Helper to parse JSON request body
function parseJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk.toString();
            if (body.length > 10 * 1024 * 1024) { // 10MB limit for base64 images
                req.destroy();
                reject(new Error('Request entity too large'));
            }
        });
        req.on('end', () => {
            try {
                if (!body.trim()) {
                    resolve({});
                } else {
                    resolve(JSON.parse(body));
                }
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
    const configuredKey = process.env.KYORIX_API_KEY;
    if (!configuredKey) {
        console.warn('[AUTH] KYORIX_API_KEY environment variable is not configured.');
        return false;
    }
    const headerKey = req.headers['x-kyorix-api-key'] || req.headers['X-Kyorix-API-Key'];
    return !!headerKey && headerKey.trim() === configuredKey.trim();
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

// Helper for JSON responses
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

// MIME types map
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf'
};

// Main Server
const server = http.createServer(async (req, res) => {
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
    let pathname = parsedUrl.pathname || '/';
    if (pathname.length > 1) pathname = pathname.replace(/\/+$/, '');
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
        return sendJson(res, 200, {
            status: 'ok',
            version: '1.0',
            serverTime: new Date().toISOString()
        });
    }

    // 0B-GET. GET /api/v1/athletes/sync
    if (method === 'GET' && pathname === '/api/v1/athletes/sync') {
        if (!authenticateApiKey(req)) {
            return sendJson(res, 401, {
                success: false,
                error: 'Unauthorized: Invalid or missing X-Kyorix-API-Key header.'
            });
        }
        const synced = getAthletesServer().filter(a => a && a.syncedFrom === 'kukkiwon-cup-championship');
        return sendJson(res, 200, {
            success: true,
            count: synced.length,
            athletes: synced,
            timestamp: _localLastSyncTimestamp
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

            const currentAthletes = getAthletesServer();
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

                const existingIdx = currentAthletes.findIndex(a => {
                    if (!a) return false;
                    if (itemIdempotencyKey && (a.idempotencyKey === itemIdempotencyKey || (Array.isArray(a.idempotencyKeys) && a.idempotencyKeys.includes(itemIdempotencyKey)))) {
                        return true;
                    }
                    if (incomingRegId && (a.registrationId === incomingRegId || a.kyorixRegistrationId === incomingRegId)) {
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
                    if (fullName && academy &&
                        (a.name || '').trim().toLowerCase() === fullName.toLowerCase() &&
                        (a.dojangName || a.academyName || a.club || '').trim().toLowerCase() === academy.toLowerCase()) {
                        return true;
                    }
                    return false;
                });

                const existing = existingIdx >= 0 ? currentAthletes[existingIdx] : null;
                const assignedKyorixAthleteId = (existing && (existing.kyorixAthleteId || existing.id))
                    || (localId ? (localId.startsWith('ath-') ? localId : `ath-${localId}`) : ('ath-' + Date.now().toString(36) + '-' + Math.floor(100 + Math.random() * 900)));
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

            saveAthletesServer(currentAthletes);

            const primarySynced = ingestedAthletes[0] || {};
            return sendJson(res, 200, {
                success: true,
                kyorixAthleteId: primarySynced.kyorixAthleteId || primarySynced.id || '',
                kyorixRegistrationId: primarySynced.kyorixRegistrationId || primarySynced.registrationId || '',
                message: `Successfully synced ${ingestedAthletes.length} athlete(s) ready for weigh-in and ring assignment.`,
                count: ingestedAthletes.length,
                athletes: ingestedAthletes,
                timestamp: _localLastSyncTimestamp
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

    // =========================================================================
    // API ROUTES
    // =========================================================================

    // 1. POST /api/payments/submit-utr
    if (method === 'POST' && pathname === '/api/payments/submit-utr') {
        try {
            const body = await parseJsonBody(req);
            let { utr, userName, mobile, email, purpose, amount, notes, metadata } = body;

            // Strict Validation: UTR must be exactly 12 numeric digits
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

            // Check if UTR already exists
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
                    dojangCode: 'IND',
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

    // 5. GET /api/payments/user-history (fetch user payment records)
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

    // 5B. GET /api/payments/:id (check status by ID or UTR)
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
        const athletes = getAthletesServer();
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
        return sendJson(res, 200, { success: true, count: filtered.length, athletes: filtered, timestamp: _localLastSyncTimestamp, clearTimestamp: _localLastClearTimestamp });
    }

    // 8B. DELETE /api/athletes (clear all athletes)
    if (method === 'DELETE' && pathname === '/api/athletes') {
        _localLastClearTimestamp = Date.now();
        saveAthletesServer([]);
        _localLastSyncTimestamp = _localLastClearTimestamp;
        return sendJson(res, 200, { success: true, count: 0, message: 'All athletes cleared successfully.', clearTimestamp: _localLastClearTimestamp, timestamp: _localLastSyncTimestamp });
    }

    // 9. POST /api/athletes
    if (method === 'POST' && pathname === '/api/athletes') {
        try {
            const body = await parseJsonBody(req);
            if (Array.isArray(body)) {
                if (body.length === 0) {
                    _localLastClearTimestamp = Date.now();
                }
                saveAthletesServer(body);
                return sendJson(res, 200, { success: true, count: body.length, athletes: body, clearTimestamp: _localLastClearTimestamp });
            }
            if (body && body.clearAll === true) {
                _localLastClearTimestamp = Date.now();
                saveAthletesServer([]);
                _localLastSyncTimestamp = _localLastClearTimestamp;
                return sendJson(res, 200, { success: true, count: 0, message: 'All athletes cleared successfully.', clearTimestamp: _localLastClearTimestamp, timestamp: _localLastSyncTimestamp });
            }
            if (!body || !body.name) {
                return sendJson(res, 400, { success: false, error: 'Athlete name is required.' });
            }
            const athletes = getAthletesServer();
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
            saveAthletesServer(athletes);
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
            const athletes = getAthletesServer();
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
            return sendJson(res, 200, { success: true, athlete: athletes[idx] });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to update athlete.' });
        }
    }

    // 11. GET /api/brackets
    if (method === 'GET' && pathname === '/api/brackets') {
        const brackets = getBracketsServer();
        return sendJson(res, 200, { success: true, brackets, timestamp: _localLastSyncTimestamp });
    }

    // 12. POST /api/brackets
    if (method === 'POST' && pathname === '/api/brackets') {
        try {
            const body = await parseJsonBody(req);
            const brackets = body.brackets || body || {};
            saveBracketsServer(brackets);
            return sendJson(res, 200, { success: true, timestamp: _localLastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save brackets.' });
        }
    }

    // 13. GET /api/competitors
    if (method === 'GET' && pathname === '/api/competitors') {
        const competitors = getCompetitorsServer();
        return sendJson(res, 200, { success: true, competitors, timestamp: _localLastSyncTimestamp });
    }

    // 14. POST /api/competitors
    if (method === 'POST' && pathname === '/api/competitors') {
        try {
            const body = await parseJsonBody(req);
            const competitors = Array.isArray(body) ? body : (body.competitors || []);
            saveCompetitorsServer(competitors);
            return sendJson(res, 200, { success: true, timestamp: _localLastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save competitors.' });
        }
    }

    // 15. GET /api/courts
    if (method === 'GET' && pathname === '/api/courts') {
        const divisionCourts = getCourtsServer();
        return sendJson(res, 200, { success: true, divisionCourts, timestamp: _localLastSyncTimestamp });
    }

    // 16. POST /api/courts
    if (method === 'POST' && pathname === '/api/courts') {
        try {
            const body = await parseJsonBody(req);
            const courts = body.divisionCourts || body || {};
            saveCourtsServer(courts);
            return sendJson(res, 200, { success: true, timestamp: _localLastSyncTimestamp });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to save courts.' });
        }
    }

    // 17. GET /api/live-sync
    if (method === 'GET' && pathname === '/api/live-sync') {
        return sendJson(res, 200, {
            success: true,
            brackets: getBracketsServer(),
            competitors: getCompetitorsServer(),
            divisionCourts: getCourtsServer(),
            athletes: getAthletesServer(),
            timestamp: _localLastSyncTimestamp,
            clearTimestamp: _localLastClearTimestamp
        });
    }

    // 18. POST /api/live-sync
    if (method === 'POST' && pathname === '/api/live-sync') {
        try {
            const body = await parseJsonBody(req);
            const isClearAll = !!(body && body.clearAll === true);
            if (isClearAll) {
                _localLastClearTimestamp = Date.now();
                saveBracketsServer({}, true);
                saveCompetitorsServer([], true);
                saveCourtsServer({});
                saveAthletesServer([]);
            } else {
                if (body.brackets) saveBracketsServer(body.brackets, false);
                if (body.competitors) saveCompetitorsServer(body.competitors, false);
                if (body.divisionCourts) saveCourtsServer(body.divisionCourts);
                if (body.athletes) saveAthletesServer(body.athletes);
            }
            return sendJson(res, 200, {
                success: true,
                timestamp: _localLastSyncTimestamp,
                clearTimestamp: _localLastClearTimestamp,
                brackets: getBracketsServer(),
                competitors: getCompetitorsServer(),
                divisionCourts: getCourtsServer(),
                athletes: getAthletesServer()
            });
        } catch (err) {
            return sendJson(res, 500, { success: false, error: 'Failed to sync live data.' });
        }
    }

// Custom 404 Error Page
function render404Html(requestPath) {
    const cleanPath = String(requestPath || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 - Page Not Found • Kyorix Tournament Platform</title>
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">
    <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: #070F26;
            background-image: radial-gradient(circle at 50% 20%, #152C63 0%, #070F26 70%);
            color: #F8FAFC;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            padding: 20px;
        }
        .error-container {
            background: #ffffff;
            color: #0F172A;
            border-radius: 28px;
            padding: 44px 36px;
            max-width: 480px;
            width: 100%;
            text-align: center;
            box-shadow: 0 25px 60px -15px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.1);
        }
        .error-tag {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: #FEE2E2;
            color: #DC2626;
            padding: 5px 14px;
            border-radius: 9999px;
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 0.08em;
            text-transform: uppercase;
            margin-bottom: 20px;
        }
        .error-code {
            font-size: 80px;
            font-weight: 900;
            line-height: 1;
            letter-spacing: -3px;
            color: #0052FF;
            margin-bottom: 8px;
        }
        .error-title {
            font-size: 22px;
            font-weight: 800;
            color: #0F172A;
            margin-bottom: 12px;
        }
        .error-desc {
            font-size: 13px;
            line-height: 1.6;
            color: #64748B;
            margin-bottom: 22px;
        }
        .error-endpoint {
            background: #F1F5F9;
            border: 1px solid #E2E8F0;
            border-radius: 12px;
            padding: 10px 14px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 12px;
            color: #EF4444;
            font-weight: 600;
            margin-bottom: 28px;
            word-break: break-all;
        }
        .actions-wrap {
            display: flex;
            flex-direction: column;
            gap: 10px;
        }
        .btn-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            background: #0052FF;
            color: #ffffff;
            font-size: 13px;
            font-weight: 700;
            padding: 13px 24px;
            border-radius: 14px;
            text-decoration: none;
            box-shadow: 0 4px 12px rgba(0, 82, 255, 0.3);
            transition: all 0.15s ease;
        }
        .btn-primary:hover {
            background: #0040CC;
            transform: translateY(-1px);
        }
        .footer-brand {
            margin-top: 24px;
            font-size: 11px;
            font-weight: 600;
            color: #94A3B8;
            letter-spacing: 0.05em;
            text-transform: uppercase;
        }
    </style>
</head>
<body>
    <div class="error-container">
        <div class="error-tag">
            <i class="fa-solid fa-triangle-exclamation"></i>
            404 Error • Resource Not Found
        </div>
        <div class="error-code">404</div>
        <h1 class="error-title">Page Not Found</h1>
        <p class="error-desc">
            The requested path does not exist on this server. Direct URL paths such as administrative routes cannot be accessed directly in the address bar and must be opened through verified portal login.
        </p>
        <div class="error-endpoint">
            Cannot GET ${cleanPath}
        </div>
        <div class="actions-wrap">
            <a href="/" class="btn-primary">
                <i class="fa-solid fa-house"></i> Return to Tournament Platform
            </a>
        </div>
        <div class="footer-brand">
            Kyorix Sports Technology
        </div>
    </div>
</body>
</html>`;
}

    // =========================================================================
    // STATIC FILE SERVING
    // =========================================================================
    let safePath = path.normalize(pathname).replace(/^(\.\.[\/\\])+/, '');
    if (safePath === '/' || safePath === '\\') {
        safePath = 'index.html';
    } else if (safePath.startsWith('/') || safePath.startsWith('\\')) {
        safePath = safePath.slice(1);
    }
    if (safePath.startsWith('app/') || safePath.startsWith('app\\')) {
        safePath = 'ess-' + safePath;
    }

    const filePath = path.join(__dirname, safePath);

    fs.stat(filePath, (err, stats) => {
        let actualFilePath = filePath;
        if (!err && stats.isDirectory()) {
            if (!pathname.endsWith('/')) {
                res.writeHead(301, { Location: pathname + '/' + (parsedUrl.search || '') });
                res.end();
                return;
            }
            const dirIndex = path.join(filePath, 'index.html');
            if (fs.existsSync(dirIndex)) {
                actualFilePath = dirIndex;
            }
        }

        fs.stat(actualFilePath, (statErr, finalStats) => {
            if (statErr || !finalStats.isFile()) {
                // If this is a SPA navigation route without a file extension (e.g. /organizer, /admin, /dashboard), serve index.html
                const cleanExt = path.extname(pathname);
                if (!cleanExt) {
                    const indexPath = path.join(__dirname, 'index.html');
                    if (fs.existsSync(indexPath)) {
                        res.writeHead(200, {
                            'Content-Type': 'text/html; charset=utf-8',
                            'Cache-Control': 'no-cache, must-revalidate'
                        });
                        fs.createReadStream(indexPath).pipe(res);
                        return;
                    }
                }

                // Return custom 404 page immediately with HTTP status 404
                res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(render404Html(pathname));
                return;
            }

            const ext = path.extname(actualFilePath).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';

            res.writeHead(200, {
                'Content-Type': contentType,
                'Cache-Control': 'no-cache, must-revalidate'
            });

            const stream = fs.createReadStream(actualFilePath);
            stream.pipe(res);
        });
    });
});

function startServer(portToTry) {
    server.listen(portToTry, () => {
        console.log(`[Kyorix API & Web Server] running on http://localhost:${portToTry}`);
    });
}

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.warn(`[Kyorix API & Web Server] Port ${PORT} is in use, trying port ${PORT + 1}...`);
        PORT += 1;
        startServer(PORT);
    } else {
        console.error('[Kyorix API & Web Server] Server error:', err);
    }
});

startServer(PORT);

