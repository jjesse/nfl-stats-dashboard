// Run: node --test scripts/nfl-week.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { getDefaultScheduleWeek } = require('./nfl-week.js');

const schedulePath = path.join(__dirname, '..', 'data', 'schedule.json');
const liveSchedule = JSON.parse(fs.readFileSync(schedulePath, 'utf8'));

function game({ week, date, state, completed, name, shortName, omitStatus = false }) {
    const status = omitStatus ? undefined : {
        type: {
            name: completed ? 'STATUS_FINAL' : (state === 'in' ? 'STATUS_IN_PROGRESS' : 'STATUS_SCHEDULED'),
            state: state || (completed ? 'post' : 'pre'),
            completed: Boolean(completed)
        }
    };
    return {
        date,
        name: name || `Week ${week} game`,
        shortName: shortName || `W${week}`,
        season: { year: 2026, type: 2 },
        week: { number: week },
        competitions: [{ date, status }]
    };
}

function week17Fixture({ tnfFinal = true, sundayState = 'pre', mondayState = 'pre', omitStatus = false } = {}) {
    return [
        game({
            week: 16,
            date: '2026-12-29T01:15:00Z',
            completed: true,
            name: 'New York Giants at Detroit Lions',
            shortName: 'NYG @ DET'
        }),
        game({
            week: 17,
            date: '2027-01-01T01:15:00Z',
            completed: tnfFinal,
            omitStatus,
            name: 'Baltimore Ravens at Cincinnati Bengals',
            shortName: 'BAL @ CIN'
        }),
        game({
            week: 17,
            date: '2027-01-03T21:25:00Z',
            state: sundayState,
            completed: sundayState === 'post',
            omitStatus,
            name: 'Detroit Lions at Chicago Bears',
            shortName: 'DET @ CHI'
        }),
        game({
            week: 17,
            date: '2027-01-05T01:15:00Z',
            state: mondayState,
            completed: mondayState === 'post',
            omitStatus,
            name: 'Houston Texans at Green Bay Packers',
            shortName: 'HOU @ GB'
        }),
        game({
            week: 18,
            date: '2027-01-10T05:00:00Z',
            omitStatus,
            name: 'Detroit Lions at Green Bay Packers',
            shortName: 'DET @ GB'
        })
    ];
}

test('saved schedule contains Week 17 Detroit at Chicago on Sunday Jan 3 4:25 PM ET', () => {
    const detChi = liveSchedule.find(event =>
        event?.week?.number === 17 &&
        event?.season?.type === 2 &&
        /Detroit Lions at Chicago Bears/.test(event.name || '')
    );
    assert.ok(detChi, 'Week 17 DET @ CHI should be in data/schedule.json');
    assert.strictEqual(detChi.date, '2027-01-03T21:25Z');
});

test('Saturday Jan 2 2027 12:50 PM ET defaults to Week 17, not Week 18', () => {
    const now = new Date('2027-01-02T17:50:00Z'); // 12:50 PM America/New_York
    assert.strictEqual(getDefaultScheduleWeek(liveSchedule, now), 17);
    assert.strictEqual(getDefaultScheduleWeek(week17Fixture(), now), 17);
});

test('Week 17 stays current while Detroit at Chicago is still unplayed', () => {
    const now = new Date('2027-01-03T20:00:00Z'); // Sunday 3:00 PM ET, before 4:25 kickoff
    assert.strictEqual(getDefaultScheduleWeek(week17Fixture(), now), 17);
});

test('in-progress Week 17 game keeps the default on Week 17', () => {
    const now = new Date('2027-01-03T23:00:00Z');
    const schedule = week17Fixture({ sundayState: 'in' });
    assert.strictEqual(getDefaultScheduleWeek(schedule, now), 17);
});

test('default week advances to 18 only after every Week 17 game is final', () => {
    const stillMondayLeft = week17Fixture({ sundayState: 'post' });
    const afterSundayNight = new Date('2027-01-04T05:00:00Z');
    assert.strictEqual(getDefaultScheduleWeek(stillMondayLeft, afterSundayNight), 17);

    const allFinal = week17Fixture({ sundayState: 'post', mondayState: 'post' });
    assert.strictEqual(getDefaultScheduleWeek(allFinal, afterSundayNight), 18);
});

test('without status, Week 17 remains current until the last kickoff day ends in America/New_York', () => {
    const schedule = week17Fixture({ omitStatus: true });
    // Last Week 17 kickoff is Monday Jan 4 8:15 PM ET. Late Monday night ET is still Week 17.
    const mondayNightEt = new Date('2027-01-05T04:30:00Z'); // 11:30 PM ET Jan 4
    assert.strictEqual(getDefaultScheduleWeek(schedule, mondayNightEt), 17);

    // Tuesday Jan 5 12:30 AM ET is after that kickoff day ended.
    const tuesdayEt = new Date('2027-01-05T05:30:00Z');
    assert.strictEqual(getDefaultScheduleWeek(schedule, tuesdayEt), 18);
});

test('UTC date rollover does not flip the week before the Eastern kickoff day ends', () => {
    const schedule = week17Fixture({ omitStatus: true });
    // 2027-01-05T04:30:00Z is already Jan 5 in UTC, but still Jan 4 in America/New_York.
    const utcAlreadyTuesday = new Date('2027-01-05T04:30:00Z');
    assert.strictEqual(utcAlreadyTuesday.toISOString().startsWith('2027-01-05'), true);
    assert.strictEqual(getDefaultScheduleWeek(schedule, utcAlreadyTuesday), 17);
});

test('before the season, default week is 1; after Week 18 is complete, default stays 18', () => {
    const upcoming = [
        game({
            week: 1,
            date: '2026-09-11T00:20:00Z',
            name: 'New England Patriots at Seattle Seahawks',
            shortName: 'NE @ SEA'
        }),
        ...week17Fixture({ tnfFinal: false })
    ];
    assert.strictEqual(getDefaultScheduleWeek(upcoming, new Date('2026-09-01T00:00:00Z')), 1);

    const finished = upcoming.map(event => game({
        week: event.week.number,
        date: event.date,
        completed: true,
        name: event.name,
        shortName: event.shortName
    }));
    assert.strictEqual(getDefaultScheduleWeek(finished, new Date('2027-02-01T00:00:00Z')), 18);
});
