/**
 * Mock Draft page: board, by-team cards, and accuracy vs the real draft.
 * Scoring and validation live in scripts/mock-draft.js.
 */

function mockDraftEscape(value) {
    if (typeof escapeHtml === 'function') return escapeHtml(value);
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

async function fetchJsonResult(url) {
    try {
        const response = await fetch(url);
        if (response.status === 404) return { status: 'missing', data: null };
        if (!response.ok) return { status: 'unavailable', data: null };
        try {
            return { status: 'ok', data: await response.json() };
        } catch (error) {
            console.warn(`Invalid JSON in ${url}:`, error.message);
            return { status: 'invalid', data: null };
        }
    } catch (error) {
        console.warn(`Could not load ${url}:`, error.message);
        return { status: 'unavailable', data: null };
    }
}

async function loadLatestMockDraftFiles() {
    const MD = window.MockDraft;
    const years = MD && typeof MD.candidateDraftYears === 'function'
        ? MD.candidateDraftYears()
        : [2027];

    for (const year of years) {
        const mock = await fetchJsonResult(`data/mock-draft/${year}.json`);
        if (mock.status === 'ok' && mock.data) {
            const actual = await fetchJsonResult(`data/mock-draft/${year}-actual.json`);
            return { year, data: mock.data, actual };
        }
    }
    return null;
}

function teamLogoHtml(code) {
    const MD = window.MockDraft;
    const abbr = MD.normalizeTeam(code);
    const name = MD.teamName(abbr);
    return `<span class="mock-draft-team">
        <img class="mock-draft-logo" src="${mockDraftEscape(MD.teamLogoUrl(abbr))}" alt="" width="28" height="28" onerror="this.style.display='none'">
        <span>${mockDraftEscape(name)}</span>
    </span>`;
}

function viaNote(pick) {
    const MD = window.MockDraft;
    if (!pick || MD.normalizeTeam(pick.team) === MD.normalizeTeam(pick.original_team)) return '';
    return `<span class="mock-draft-via">via ${mockDraftEscape(MD.normalizeTeam(pick.original_team))}</span>`;
}

function renderBoard(version) {
    const tbody = document.querySelector('#mock-draft-board tbody');
    if (!tbody) return;
    const picks = Array.isArray(version && version.picks) ? [...version.picks] : [];
    picks.sort((a, b) => Number(a.pick) - Number(b.pick));
    if (!picks.length) {
        tbody.innerHTML = '<tr><td colspan="6" class="loading">No picks in this mock draft version.</td></tr>';
        return;
    }
    tbody.innerHTML = picks.map(pick => `
        <tr>
            <td>${mockDraftEscape(pick.pick)}</td>
            <td>${teamLogoHtml(pick.team)} ${viaNote(pick)}</td>
            <td>${mockDraftEscape(pick.player)}</td>
            <td>${mockDraftEscape(pick.position)}</td>
            <td>${mockDraftEscape(pick.school)}</td>
            <td class="mock-draft-reason">${mockDraftEscape(pick.reason || '')}</td>
        </tr>
    `).join('');
}

function pickLine(pick, { showReason }) {
    const MD = window.MockDraft;
    const via = MD.normalizeTeam(pick.team) !== MD.normalizeTeam(pick.original_team)
        ? ` <span class="mock-draft-via">via ${mockDraftEscape(MD.normalizeTeam(pick.original_team))}</span>`
        : '';
    const trade = pick.trade_note ? `<div class="mock-draft-trade">${mockDraftEscape(pick.trade_note)}</div>` : '';
    const reason = showReason && pick.reason
        ? `<div class="mock-draft-reason">${mockDraftEscape(pick.reason)}</div>`
        : '';
    return `<div class="mock-draft-team-pick">
        <div><strong>#${mockDraftEscape(pick.pick)}</strong> ${mockDraftEscape(pick.player)}
            <span class="mock-draft-pos">${mockDraftEscape(pick.position)}</span>${via}</div>
        <div class="mock-draft-school">${mockDraftEscape(pick.school)}</div>
        ${reason}${trade}
    </div>`;
}

function renderTeams(version, actual) {
    const grid = document.getElementById('mock-draft-teams');
    if (!grid) return;
    const MD = window.MockDraft;
    const projected = MD.picksByTeam(version && version.picks);
    const actualGrouped = MD.hasActualPicks(actual) ? MD.picksByTeam(actual.picks) : null;

    grid.innerHTML = MD.ALL_TEAMS.map(team => {
        const projPicks = projected[team] || [];
        const actualPicks = actualGrouped ? (actualGrouped[team] || []) : [];
        const projectedHtml = projPicks.length
            ? projPicks.map(p => pickLine(p, { showReason: true })).join('')
            : '<p class="mock-draft-empty">No first-round pick</p>';
        const actualHtml = actualGrouped
            ? `<div class="mock-draft-actual-block">
                    <h4>Actual</h4>
                    ${actualPicks.length
                        ? actualPicks.map(p => pickLine(p, { showReason: false })).join('')
                        : '<p class="mock-draft-empty">No first-round pick</p>'}
               </div>`
            : '';
        return `<article class="mock-draft-team-card">
            <div class="mock-draft-team-card-title">
                ${teamLogoHtml(team)}
            </div>
            <h4>Projected</h4>
            ${projectedHtml}
            ${actualHtml}
        </article>`;
    }).join('');
}

function resultClass(result) {
    if (result === 'Exact') return 'mock-draft-result-exact';
    if (result === 'Right team') return 'mock-draft-result-team';
    if (result === 'In round 1') return 'mock-draft-result-round';
    return 'mock-draft-result-miss';
}

function actualResultsState(actualResult, MD) {
    if (!actualResult || actualResult.status === 'missing' || actualResult.status === 'unavailable') {
        return { kind: 'unavailable', actual: null, message: 'Actual draft results could not be loaded.' };
    }
    if (actualResult.status === 'invalid') {
        return { kind: 'unavailable', actual: null, message: 'Actual draft results file is not valid JSON.' };
    }
    const problems = MD.validateActualDraft(actualResult.data);
    if (problems.length) {
        return { kind: 'unavailable', actual: null, message: `Actual draft results could not be used: ${problems[0]}` };
    }
    if (!MD.hasActualPicks(actualResult.data)) {
        return { kind: 'empty', actual: actualResult.data, message: '' };
    }
    return { kind: 'ready', actual: actualResult.data, message: '' };
}

function renderAccuracy(mockData, actualState) {
    const root = document.getElementById('mock-draft-accuracy');
    if (!root) return;
    const MD = window.MockDraft;

    if (!actualState || actualState.kind === 'unavailable') {
        root.innerHTML = `<div class="mock-draft-message">
            <h4>Actual results unavailable</h4>
            <p>${mockDraftEscape((actualState && actualState.message) || 'Actual draft results could not be loaded.')} The projected board is still shown.</p>
        </div>`;
        return;
    }

    if (actualState.kind === 'empty') {
        root.innerHTML = `<div class="mock-draft-message">
            <h4>Results after the April 22-24 draft</h4>
            <p>Accuracy is scored after the real first round is written to the actual-results file. Check back once the draft is complete.</p>
        </div>`;
        return;
    }

    const actual = actualState.actual;

    const scoredVersion = MD.finalVersion(mockData && mockData.versions);
    if (!scoredVersion) {
        root.innerHTML = `<div class="mock-draft-message">
            <h4>Waiting for the final mock draft</h4>
            <p>The real draft results are in, but no version is marked <code>final: true</code> yet. Accuracy is scored against the final version only.</p>
        </div>`;
        return;
    }

    const scored = MD.scoreAccuracy(scoredVersion.picks, actual.picks);
    const points = MD.ACCURACY_POINTS;
    root.innerHTML = `
        <p class="subtitle">Scored against <strong>${mockDraftEscape(scoredVersion.label)}</strong>
            (${mockDraftEscape(scoredVersion.published)}).
            Exact ${points.exact}, Right team ${points.rightTeam}, In round 1 ${points.inRound1}, Miss ${points.miss}.</p>
        <div class="predictions-summary-grid">
            <div class="prediction-summary-card">
                <span class="prediction-summary-label">Score</span>
                <strong class="prediction-summary-team">${mockDraftEscape(scored.score)} / ${mockDraftEscape(scored.maxScore)}</strong>
                <span class="prediction-summary-detail">Final mock vs actual round 1</span>
            </div>
            <div class="prediction-summary-card">
                <span class="prediction-summary-label">Exact</span>
                <strong class="prediction-summary-team">${mockDraftEscape(scored.counts.exact)}</strong>
                <span class="prediction-summary-detail">Same player at the same pick</span>
            </div>
            <div class="prediction-summary-card">
                <span class="prediction-summary-label">Right team</span>
                <strong class="prediction-summary-team">${mockDraftEscape(scored.counts.rightTeam)}</strong>
                <span class="prediction-summary-detail">Player went to the projected team at another pick</span>
            </div>
            <div class="prediction-summary-card">
                <span class="prediction-summary-label">In round 1 / Miss</span>
                <strong class="prediction-summary-team">${mockDraftEscape(scored.counts.inRound1)} / ${mockDraftEscape(scored.counts.miss)}</strong>
                <span class="prediction-summary-detail">Taken elsewhere in round 1, or not in round 1</span>
            </div>
        </div>
        <div class="table-container">
            <table id="mock-draft-accuracy-table" aria-label="Mock draft accuracy by pick">
                <thead>
                    <tr>
                        <th>Pick</th>
                        <th>Projected</th>
                        <th>Team</th>
                        <th>Actual</th>
                        <th>Result</th>
                        <th>Pts</th>
                    </tr>
                </thead>
                <tbody>
                    ${scored.picks.map(row => `
                        <tr>
                            <td>${mockDraftEscape(row.pick)}</td>
                            <td>${mockDraftEscape(row.player)}</td>
                            <td>${mockDraftEscape(MD.normalizeTeam(row.team))}</td>
                            <td>${row.actualPick
                                ? `#${mockDraftEscape(row.actualPick)} ${mockDraftEscape(MD.normalizeTeam(row.actualTeam))}`
                                : '—'}</td>
                            <td><span class="mock-draft-result ${resultClass(row.result)}">${mockDraftEscape(row.result)}</span></td>
                            <td>${mockDraftEscape(row.points)}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
}

function showMockDraftError(message) {
    const errorEl = document.getElementById('mock-draft-error');
    const status = document.getElementById('mock-draft-status');
    if (status) status.textContent = '';
    if (errorEl) {
        errorEl.hidden = false;
        errorEl.innerHTML = `<h4>Mock draft unavailable</h4><p>${mockDraftEscape(message)}</p>`;
    }
    const tbody = document.querySelector('#mock-draft-board tbody');
    if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" class="loading">${mockDraftEscape(message)}</td></tr>`;
    }
    const teams = document.getElementById('mock-draft-teams');
    if (teams) teams.innerHTML = `<p class="loading">${mockDraftEscape(message)}</p>`;
    const accuracy = document.getElementById('mock-draft-accuracy');
    if (accuracy) accuracy.innerHTML = `<p class="loading">${mockDraftEscape(message)}</p>`;
}

async function populateMockDraftPage() {
    const MD = window.MockDraft;
    if (!MD) {
        showMockDraftError('Mock draft helpers failed to load.');
        return;
    }

    const loaded = await loadLatestMockDraftFiles();
    if (!loaded) {
        showMockDraftError('No mock draft file was found. Expected data/mock-draft/2027.json.');
        return;
    }

    const problems = MD.validateMockDraft(loaded.data);
    if (problems.length) {
        showMockDraftError(`The mock draft file could not be used: ${problems[0]}`);
        return;
    }

    const versions = loaded.data.versions;
    const defaultVersion = MD.selectDefaultVersion(versions);
    const select = document.getElementById('mock-draft-version');
    const controls = document.getElementById('mock-draft-controls');
    const tabs = document.getElementById('mock-draft-tabs');
    const status = document.getElementById('mock-draft-status');
    const subtitle = document.getElementById('mock-draft-subtitle');

    if (subtitle) {
        subtitle.textContent = `${loaded.year} first-round projections, team-by-team boards, and accuracy after the real draft.`;
    }

    if (select) {
        select.innerHTML = versions.map(version => {
            const suffix = version.final ? ' — Final' : '';
            return `<option value="${mockDraftEscape(version.id)}">${mockDraftEscape(version.label)}${suffix}</option>`;
        }).join('');
        select.value = defaultVersion.id;
    }
    if (controls) controls.hidden = false;
    if (tabs) tabs.hidden = false;

    const actualState = actualResultsState(loaded.actual, MD);

    const render = () => {
        const version = versions.find(v => v.id === select.value) || defaultVersion;
        if (status) {
            let actualNote = 'Actual results will appear after the April 22-24 draft.';
            if (actualState.kind === 'ready') actualNote = 'Actual first-round results are available.';
            if (actualState.kind === 'unavailable') actualNote = actualState.message;
            status.textContent = `${version.label} · ${version.author} · published ${version.published}. ${actualNote}`;
        }
        renderBoard(version);
        renderTeams(version, actualState.kind === 'ready' ? actualState.actual : null);
        renderAccuracy(loaded.data, actualState);
    };

    if (select) select.addEventListener('change', render);
    render();
}
