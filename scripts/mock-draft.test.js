// Run: node --test scripts/mock-draft.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const {
    ALL_TEAMS,
    ACCURACY_POINTS,
    normalizeTeam,
    validateMockDraft,
    validateActualDraft,
    selectDefaultVersion,
    scoreAccuracy,
    picksByTeam,
    hasActualPicks,
    candidateDraftYears
} = require('./mock-draft.js');

function pick(n, team, player, extra = {}) {
    return {
        pick: n,
        team,
        original_team: extra.original_team || team,
        player,
        position: extra.position || 'QB',
        school: extra.school || 'State',
        reason: extra.reason || 'Need',
        ...extra
    };
}

function board(overrides = {}) {
    const picks = [];
    for (let i = 1; i <= 32; i++) {
        const team = ALL_TEAMS[(i - 1) % ALL_TEAMS.length];
        picks.push(pick(i, team, `Player ${i}`));
    }
    return {
        year: 2027,
        round: 1,
        versions: [
            {
                id: '2027-01-02',
                label: 'Early look (Jan 2)',
                published: '2027-01-02',
                author: 'Research',
                final: false,
                picks,
                ...overrides
            }
        ]
    };
}

test('ALL_TEAMS lists 32 standard NFL abbreviations including WAS', () => {
    assert.strictEqual(ALL_TEAMS.length, 32);
    assert.ok(ALL_TEAMS.includes('WAS'));
    assert.ok(ALL_TEAMS.includes('LAR'));
    assert.ok(ALL_TEAMS.includes('LAC'));
    assert.ok(!ALL_TEAMS.includes('WSH'));
});

test('normalizeTeam maps WSH to WAS and uppercases codes', () => {
    assert.strictEqual(normalizeTeam('was'), 'WAS');
    assert.strictEqual(normalizeTeam('WSH'), 'WAS');
    assert.strictEqual(normalizeTeam(' mia '), 'MIA');
});

test('valid 32-pick board passes validation', () => {
    assert.deepStrictEqual(validateMockDraft(board()), []);
});

test('validation rejects missing picks, duplicate pick numbers, and out-of-range picks', () => {
    const data = board();
    data.versions[0].picks = data.versions[0].picks.slice(0, 31);
    assert.match(validateMockDraft(data).join('\n'), /32/);

    const dup = board();
    dup.versions[0].picks[1].pick = 1;
    assert.match(validateMockDraft(dup).join('\n'), /duplicate|unique/i);

    const range = board();
    range.versions[0].picks[0].pick = 0;
    assert.match(validateMockDraft(range).join('\n'), /1-32|1–32|pick/i);
});

test('validation rejects invalid team codes and duplicate players', () => {
    const badTeam = board();
    badTeam.versions[0].picks[0].team = 'XXX';
    assert.match(validateMockDraft(badTeam).join('\n'), /team/i);

    const badOriginal = board();
    badOriginal.versions[0].picks[3].original_team = 'FOO';
    assert.match(validateMockDraft(badOriginal).join('\n'), /original_team|team/i);

    const dupPlayer = board();
    dupPlayer.versions[0].picks[1].player = dupPlayer.versions[0].picks[0].player;
    assert.match(validateMockDraft(dupPlayer).join('\n'), /player/i);
});

test('validation accepts WSH as Washington and WAS as Washington', () => {
    const data = board();
    data.versions[0].picks[0].team = 'WSH';
    data.versions[0].picks[0].original_team = 'WAS';
    assert.deepStrictEqual(validateMockDraft(data), []);
});

test('actual draft may have an empty picks array before the draft', () => {
    assert.deepStrictEqual(validateActualDraft({ year: 2027, round: 1, picks: [] }), []);
});

test('actual draft with picks must have 32 unique picks 1-32 and valid teams', () => {
    const picks = board().versions[0].picks.map(({ reason, ...rest }) => rest);
    assert.deepStrictEqual(validateActualDraft({ year: 2027, round: 1, picks }), []);

    const short = { year: 2027, round: 1, picks: picks.slice(0, 10) };
    assert.match(validateActualDraft(short).join('\n'), /32/);
});

test('selectDefaultVersion prefers the final version, otherwise the latest', () => {
    const versions = [
        { id: 'a', published: '2027-01-02', final: false, picks: [] },
        { id: 'b', published: '2027-01-16', final: false, picks: [] },
        { id: 'c', published: '2027-01-30', final: true, picks: [] }
    ];
    assert.strictEqual(selectDefaultVersion(versions).id, 'c');
    assert.strictEqual(selectDefaultVersion(versions.slice(0, 2)).id, 'b');
    assert.strictEqual(selectDefaultVersion([]), null);
});

test('accuracy: Exact when the same player is taken at the same pick', () => {
    const projected = [pick(1, 'MIA', 'Drew Mestemaker')];
    const actual = [pick(1, 'MIA', 'Drew Mestemaker')];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'Exact');
    assert.strictEqual(result.picks[0].points, ACCURACY_POINTS.exact);
});

test('accuracy: Right team when the player went to the projected team at another pick', () => {
    const projected = [
        pick(1, 'MIA', 'Drew Mestemaker'),
        pick(2, 'TEN', 'Jeremiah Smith')
    ];
    const actual = [
        pick(1, 'TEN', 'Jeremiah Smith'),
        pick(2, 'MIA', 'Drew Mestemaker')
    ];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'Right team');
    assert.strictEqual(result.picks[0].points, ACCURACY_POINTS.rightTeam);
});

test('accuracy: In round 1 when the player went elsewhere in round 1', () => {
    const projected = [pick(1, 'MIA', 'Drew Mestemaker')];
    const actual = [pick(1, 'TEN', 'Someone Else'), pick(2, 'TEN', 'Drew Mestemaker')];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'In round 1');
    assert.strictEqual(result.picks[0].points, ACCURACY_POINTS.inRound1);
});

test('accuracy: Miss when the player was not taken in round 1', () => {
    const projected = [pick(1, 'MIA', 'Drew Mestemaker')];
    const actual = [pick(1, 'MIA', 'Someone Else')];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'Miss');
    assert.strictEqual(result.picks[0].points, ACCURACY_POINTS.miss);
});

test('accuracy: Exact beats Right team when player and pick both match even if names differ in case', () => {
    const projected = [pick(1, 'MIA', 'Drew Mestemaker')];
    const actual = [pick(1, 'mia', 'drew mestemaker')];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'Exact');
});

test('accuracy: WAS and WSH count as the same team', () => {
    const projected = [pick(15, 'WAS', 'Ellis Robinson IV')];
    const actual = [pick(16, 'WSH', 'Ellis Robinson IV')];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.picks[0].result, 'Right team');
});

test('accuracy summary uses the point constants and counts each result', () => {
    const projected = [
        pick(1, 'MIA', 'A'),
        pick(2, 'TEN', 'B'),
        pick(3, 'LAC', 'C'),
        pick(4, 'NYJ', 'D')
    ];
    const actual = [
        pick(1, 'MIA', 'A'),
        pick(2, 'NYJ', 'C'),
        pick(3, 'TEN', 'B'),
        pick(4, 'LAC', 'Z')
    ];
    const result = scoreAccuracy(projected, actual);
    assert.strictEqual(result.counts.exact, 1);
    assert.strictEqual(result.counts.rightTeam, 1);
    assert.strictEqual(result.counts.inRound1, 1);
    assert.strictEqual(result.counts.miss, 1);
    assert.strictEqual(
        result.score,
        ACCURACY_POINTS.exact + ACCURACY_POINTS.rightTeam + ACCURACY_POINTS.inRound1 + ACCURACY_POINTS.miss
    );
    assert.strictEqual(result.maxScore, 4 * ACCURACY_POINTS.exact);
});

test('ACCURACY_POINTS is Exact 3, Right team 2, In round 1 1, Miss 0', () => {
    assert.deepStrictEqual(ACCURACY_POINTS, { exact: 3, rightTeam: 2, inRound1: 1, miss: 0 });
});

test('picksByTeam groups a team with multiple first-round picks and lists teams with none', () => {
    const picks = [
        pick(4, 'NYJ', 'CJ Carr', { original_team: 'IND' }),
        pick(8, 'NYJ', 'Xavier Gilliam', { original_team: 'DAL' }),
        pick(14, 'NYJ', 'Chris Cole')
    ];
    const grouped = picksByTeam(picks);
    assert.strictEqual(grouped.NYJ.length, 3);
    assert.strictEqual(grouped.MIA.length, 0);
    assert.strictEqual(Object.keys(grouped).length, 32);
});

test('hasActualPicks is false for missing or empty actual data', () => {
    assert.strictEqual(hasActualPicks(null), false);
    assert.strictEqual(hasActualPicks({ picks: [] }), false);
    assert.strictEqual(hasActualPicks({ picks: [pick(1, 'MIA', 'A')] }), true);
});

test('candidateDraftYears searches newest year first', () => {
    assert.deepStrictEqual(candidateDraftYears(new Date('2027-01-02T00:00:00Z')), [2028, 2027]);
    assert.deepStrictEqual(candidateDraftYears(new Date('2028-03-01T00:00:00Z')), [2029, 2028, 2027]);
    assert.deepStrictEqual(candidateDraftYears(new Date('2026-12-01T00:00:00Z')), [2027]);
});

test('seeded 2027 mock draft file validates and keeps the official Jan 2 version', () => {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'mock-draft', '2027.json'), 'utf8'));
    assert.deepStrictEqual(validateMockDraft(data), []);
    const jan2 = data.versions.find(version => version.id === '2027-01-02');
    assert.ok(jan2, 'January 2 version must remain in the versions array');
    assert.strictEqual(jan2.picks[15].school, 'Miami (FL)');
    assert.strictEqual(jan2.picks[0].reason, 'Top need at 1-14; insiders and markets (Kalshi 60%) point to a QB');
});

test('seeded 2027 actual draft file validates whether picks are empty or complete', () => {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'mock-draft', '2027-actual.json'), 'utf8'));
    assert.deepStrictEqual(validateActualDraft(data), []);
    assert.ok(Array.isArray(data.picks));
    assert.ok(data.picks.length === 0 || data.picks.length === 32);
});
