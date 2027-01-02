#!/usr/bin/env node
/**
 * Validate data/mock-draft/*.json files.
 * Usage: node scripts/validate-mock-draft.js [dataDir]
 * Missing mock-draft files are reported; empty actual picks are allowed.
 */
const fs = require('fs');
const path = require('path');
const { validateMockDraft, validateActualDraft } = require('./mock-draft.js');

const dataDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data'));
const mockDir = path.join(dataDir, 'mock-draft');
const errors = [];

function loadJson(filePath, label) {
    if (!fs.existsSync(filePath)) {
        errors.push(`${label}: missing`);
        return undefined;
    }
    try {
        return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (e) {
        errors.push(`${label}: invalid JSON (${e.message})`);
        return undefined;
    }
}

if (!fs.existsSync(mockDir)) {
    errors.push('mock-draft/: missing directory');
} else {
    const files = fs.readdirSync(mockDir).filter(name => name.endsWith('.json')).sort();
    if (files.length === 0) errors.push('mock-draft/: no JSON files');

    for (const name of files) {
        const label = `mock-draft/${name}`;
        const data = loadJson(path.join(mockDir, name), label);
        if (data === undefined) continue;
        const yearMatch = name.match(/^(\d{4})(-actual)?\.json$/);
        if (!yearMatch) {
            errors.push(`${label}: filename must be YEAR.json or YEAR-actual.json`);
            continue;
        }
        const year = Number(yearMatch[1]);
        const isActual = Boolean(yearMatch[2]);
        if (data.year !== year) errors.push(`${label}: "year" is ${data.year}, expected ${year}`);
        const problems = isActual ? validateActualDraft(data) : validateMockDraft(data);
        problems.forEach(msg => errors.push(`${label}: ${msg}`));
    }

    // Require the current draft-year pair so a writer cannot drop 2027 files.
    for (const required of ['2027.json', '2027-actual.json']) {
        if (!files.includes(required)) errors.push(`mock-draft/${required}: missing`);
    }
}

if (errors.length) {
    console.error(`✗ Mock draft validation failed (${errors.length} problem${errors.length === 1 ? '' : 's'}):`);
    errors.slice(0, 50).forEach(e => console.error(`  - ${e}`));
    if (errors.length > 50) console.error(`  ...and ${errors.length - 50} more`);
    process.exit(1);
}
console.log(`✓ Mock draft validation passed for ${mockDir}`);
