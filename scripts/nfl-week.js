/**
 * Default NFL schedule week selection.
 *
 * The current week is the one containing the next unplayed or in-progress game.
 * Stay on that week until every game is final. If a game has no status, treat it
 * as complete only after its kickoff calendar day ends in America/New_York.
 *
 * Works in Node (module.exports) and in the browser (global NFLWeek).
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    root.NFLWeek = api;
    root.getDefaultScheduleWeek = api.getDefaultScheduleWeek;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const NFL_TIME_ZONE = 'America/New_York';
    const FINAL_WEEK = 18;

    function easternDateKey(date) {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone: NFL_TIME_ZONE,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(date);
    }

    function gameStatus(event) {
        return event?.competitions?.[0]?.status?.type || event?.status?.type || null;
    }

    function hasUsableStatus(status) {
        if (!status || typeof status !== 'object') return false;
        return status.completed === true
            || status.completed === false
            || Boolean(status.state)
            || Boolean(status.name);
    }

    function isFinalStatus(status) {
        if (status.completed === true) return true;
        if (status.state === 'post') return true;
        return typeof status.name === 'string' && /FINAL/i.test(status.name);
    }

    function kickoffDate(event) {
        const raw = event?.date || event?.competitions?.[0]?.date;
        const parsed = raw ? new Date(raw) : null;
        return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
    }

    function isGameComplete(event, now) {
        const status = gameStatus(event);
        if (hasUsableStatus(status)) {
            return isFinalStatus(status);
        }

        const kickoff = kickoffDate(event);
        if (!kickoff) return false;
        return easternDateKey(now) > easternDateKey(kickoff);
    }

    function regularSeasonGames(schedule, seasonYear) {
        return (Array.isArray(schedule) ? schedule : []).filter(event => {
            if (event?.season?.type !== 2) return false;
            if (!Number.isInteger(event?.week?.number)) return false;
            if (seasonYear && event?.season?.year !== seasonYear) return false;
            return Boolean(kickoffDate(event) || event?.week?.number);
        });
    }

    /**
     * @param {Array} schedule ESPN-style schedule events
     * @param {Date} [now]
     * @param {number} [seasonYear]
     * @returns {number} Week 1-18
     */
    function getDefaultScheduleWeek(schedule, now = new Date(), seasonYear) {
        const games = regularSeasonGames(schedule, seasonYear);
        if (!games.length) return 1;

        const remaining = games.filter(event => !isGameComplete(event, now));
        if (!remaining.length) {
            return Math.min(Math.max(...games.map(event => event.week.number)), FINAL_WEEK);
        }

        return Math.min(...remaining.map(event => event.week.number));
    }

    return {
        getDefaultScheduleWeek,
        isGameComplete
    };
});
