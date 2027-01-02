/**
 * Mock draft helpers: validation, version selection, and accuracy scoring.
 * Used by Node tests/CI and by mock-draft.html in the browser.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    } else {
        root.MockDraft = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    // Standard NFL abbreviations used in mock-draft JSON. WAS is Washington;
    // ESPN/this site also uses WSH, which normalizeTeam maps to WAS.
    const ALL_TEAMS = [
        'ARI', 'ATL', 'BAL', 'BUF', 'CAR', 'CHI', 'CIN', 'CLE',
        'DAL', 'DEN', 'DET', 'GB', 'HOU', 'IND', 'JAX', 'KC',
        'LAC', 'LAR', 'LV', 'MIA', 'MIN', 'NE', 'NO', 'NYG',
        'NYJ', 'PHI', 'PIT', 'SEA', 'SF', 'TB', 'TEN', 'WAS'
    ];

    const TEAM_NAMES = {
        ARI: 'Arizona Cardinals',
        ATL: 'Atlanta Falcons',
        BAL: 'Baltimore Ravens',
        BUF: 'Buffalo Bills',
        CAR: 'Carolina Panthers',
        CHI: 'Chicago Bears',
        CIN: 'Cincinnati Bengals',
        CLE: 'Cleveland Browns',
        DAL: 'Dallas Cowboys',
        DEN: 'Denver Broncos',
        DET: 'Detroit Lions',
        GB: 'Green Bay Packers',
        HOU: 'Houston Texans',
        IND: 'Indianapolis Colts',
        JAX: 'Jacksonville Jaguars',
        KC: 'Kansas City Chiefs',
        LAC: 'Los Angeles Chargers',
        LAR: 'Los Angeles Rams',
        LV: 'Las Vegas Raiders',
        MIA: 'Miami Dolphins',
        MIN: 'Minnesota Vikings',
        NE: 'New England Patriots',
        NO: 'New Orleans Saints',
        NYG: 'New York Giants',
        NYJ: 'New York Jets',
        PHI: 'Philadelphia Eagles',
        PIT: 'Pittsburgh Steelers',
        SEA: 'Seattle Seahawks',
        SF: 'San Francisco 49ers',
        TB: 'Tampa Bay Buccaneers',
        TEN: 'Tennessee Titans',
        WAS: 'Washington Commanders'
    };

    // ESPN logo slugs. Washington is wsh on ESPN's CDN.
    const ESPN_LOGO_SLUG = { WAS: 'wsh' };

    const ACCURACY_POINTS = { exact: 3, rightTeam: 2, inRound1: 1, miss: 0 };

    const VALID_TEAMS = new Set([...ALL_TEAMS, 'WSH']);

    function normalizeTeam(code) {
        const value = String(code || '').trim().toUpperCase();
        return value === 'WSH' ? 'WAS' : value;
    }

    function isValidTeam(code) {
        return VALID_TEAMS.has(String(code || '').trim().toUpperCase());
    }

    function normalizePlayer(name) {
        return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    function teamName(code) {
        return TEAM_NAMES[normalizeTeam(code)] || String(code || '');
    }

    function teamLogoUrl(code) {
        const abbr = normalizeTeam(code);
        const slug = ESPN_LOGO_SLUG[abbr] || abbr.toLowerCase();
        return `https://a.espncdn.com/i/teamlogos/nfl/500/${slug}.png`;
    }

    function requirePickFields(pick, index, errors, { requireReason }) {
        const label = `picks[${index}]`;
        if (pick == null || typeof pick !== 'object') {
            errors.push(`${label} is not an object`);
            return;
        }
        for (const key of ['pick', 'team', 'original_team', 'player', 'position', 'school']) {
            if (pick[key] === undefined || pick[key] === null || pick[key] === '') {
                errors.push(`${label} missing "${key}"`);
            }
        }
        if (requireReason && (pick.reason === undefined || pick.reason === null || pick.reason === '')) {
            errors.push(`${label} missing "reason"`);
        }
        if (pick.pick !== undefined && pick.pick !== null && pick.pick !== '') {
            const n = Number(pick.pick);
            if (!Number.isInteger(n) || n < 1 || n > 32) {
                errors.push(`${label} pick must be an integer 1-32`);
            }
        }
        if (pick.team && !isValidTeam(pick.team)) {
            errors.push(`${label} invalid team code "${pick.team}"`);
        }
        if (pick.original_team && !isValidTeam(pick.original_team)) {
            errors.push(`${label} invalid original_team code "${pick.original_team}"`);
        }
    }

    function validatePickList(picks, errors, { requireReason, allowEmpty }) {
        if (!Array.isArray(picks)) {
            errors.push('"picks" is not an array');
            return;
        }
        if (picks.length === 0) {
            if (!allowEmpty) errors.push('must have 32 picks');
            return;
        }
        if (picks.length !== 32) {
            errors.push(`has ${picks.length} picks, expected 32`);
        }

        const seenPicks = new Set();
        const seenPlayers = new Set();
        picks.forEach((pick, i) => {
            requirePickFields(pick, i, errors, { requireReason });
            if (!pick || typeof pick !== 'object') return;
            const n = Number(pick.pick);
            if (Number.isInteger(n)) {
                if (seenPicks.has(n)) errors.push(`duplicate pick number ${n}`);
                seenPicks.add(n);
            }
            const playerKey = normalizePlayer(pick.player);
            if (playerKey) {
                if (seenPlayers.has(playerKey)) errors.push(`duplicate player "${pick.player}"`);
                seenPlayers.add(playerKey);
            }
        });

        for (let n = 1; n <= 32; n++) {
            if (picks.length === 32 && !seenPicks.has(n)) {
                errors.push(`missing pick number ${n}`);
            }
        }
    }

    function validateMockDraft(data) {
        const errors = [];
        if (data == null || typeof data !== 'object') {
            return ['file is not an object'];
        }
        if (!Number.isInteger(data.year)) errors.push('missing integer "year"');
        if (data.round !== 1) errors.push('"round" must be 1');
        if (!Array.isArray(data.versions) || data.versions.length === 0) {
            errors.push('"versions" must be a non-empty array');
            return errors;
        }
        const seenIds = new Set();
        data.versions.forEach((version, i) => {
            const label = `versions[${i}]`;
            if (version == null || typeof version !== 'object') {
                errors.push(`${label} is not an object`);
                return;
            }
            for (const key of ['id', 'label', 'published', 'author']) {
                if (!version[key]) errors.push(`${label} missing "${key}"`);
            }
            if (typeof version.final !== 'boolean') {
                errors.push(`${label} missing boolean "final"`);
            }
            if (version.id) {
                if (seenIds.has(version.id)) errors.push(`duplicate version id "${version.id}"`);
                seenIds.add(version.id);
            }
            const pickErrors = [];
            validatePickList(version.picks, pickErrors, { requireReason: true, allowEmpty: false });
            pickErrors.forEach(msg => errors.push(`${label} ${msg}`));
        });
        return errors;
    }

    function validateActualDraft(data) {
        const errors = [];
        if (data == null || typeof data !== 'object') {
            return ['file is not an object'];
        }
        if (!Number.isInteger(data.year)) errors.push('missing integer "year"');
        if (data.round !== 1) errors.push('"round" must be 1');
        validatePickList(data.picks, errors, { requireReason: false, allowEmpty: true });
        return errors;
    }

    function selectDefaultVersion(versions) {
        if (!Array.isArray(versions) || versions.length === 0) return null;
        const finals = versions.filter(v => v && v.final);
        const pool = finals.length ? finals : versions;
        return pool.reduce((best, current) => {
            if (!best) return current;
            const bestDate = String(best.published || best.id || '');
            const currentDate = String(current.published || current.id || '');
            return currentDate >= bestDate ? current : best;
        }, null);
    }

    function scoreAccuracy(projectedPicks, actualPicks) {
        const projected = Array.isArray(projectedPicks) ? projectedPicks : [];
        const actual = Array.isArray(actualPicks) ? actualPicks : [];
        const actualByPlayer = new Map();
        actual.forEach(p => {
            const key = normalizePlayer(p && p.player);
            if (key && !actualByPlayer.has(key)) actualByPlayer.set(key, p);
        });

        const counts = { exact: 0, rightTeam: 0, inRound1: 0, miss: 0 };
        const picks = projected.map(proj => {
            const actualPick = actualByPlayer.get(normalizePlayer(proj.player));
            let result = 'Miss';
            let key = 'miss';
            if (actualPick) {
                const samePick = Number(actualPick.pick) === Number(proj.pick);
                const sameTeam = normalizeTeam(actualPick.team) === normalizeTeam(proj.team);
                if (samePick && normalizePlayer(actualPick.player) === normalizePlayer(proj.player)) {
                    result = 'Exact';
                    key = 'exact';
                } else if (sameTeam) {
                    result = 'Right team';
                    key = 'rightTeam';
                } else {
                    result = 'In round 1';
                    key = 'inRound1';
                }
            }
            counts[key] += 1;
            return {
                pick: proj.pick,
                team: proj.team,
                player: proj.player,
                result,
                points: ACCURACY_POINTS[key],
                actualPick: actualPick ? actualPick.pick : null,
                actualTeam: actualPick ? actualPick.team : null
            };
        });

        const score = picks.reduce((sum, row) => sum + row.points, 0);
        return {
            picks,
            counts,
            score,
            maxScore: projected.length * ACCURACY_POINTS.exact
        };
    }

    function picksByTeam(picks) {
        const grouped = {};
        ALL_TEAMS.forEach(team => { grouped[team] = []; });
        (Array.isArray(picks) ? picks : []).forEach(pick => {
            const team = normalizeTeam(pick && pick.team);
            if (!grouped[team]) grouped[team] = [];
            grouped[team].push(pick);
        });
        Object.values(grouped).forEach(list => list.sort((a, b) => Number(a.pick) - Number(b.pick)));
        return grouped;
    }

    function hasActualPicks(actual) {
        return Boolean(actual && Array.isArray(actual.picks) && actual.picks.length > 0);
    }

    function finalVersion(versions) {
        if (!Array.isArray(versions)) return null;
        const finals = versions.filter(v => v && v.final);
        if (!finals.length) return null;
        return selectDefaultVersion(finals);
    }

    function candidateDraftYears(now = new Date()) {
        const newest = Math.max(now.getFullYear() + 1, 2027);
        const years = [];
        for (let year = newest; year >= 2027; year--) years.push(year);
        return years;
    }

    return {
        ALL_TEAMS,
        TEAM_NAMES,
        ACCURACY_POINTS,
        normalizeTeam,
        isValidTeam,
        normalizePlayer,
        teamName,
        teamLogoUrl,
        validateMockDraft,
        validateActualDraft,
        selectDefaultVersion,
        scoreAccuracy,
        picksByTeam,
        hasActualPicks,
        finalVersion,
        candidateDraftYears
    };
});
