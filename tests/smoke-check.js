'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const app = fs.readFileSync('app.js', 'utf8');
const config = fs.readFileSync('config.js', 'utf8');

assert.match(html, /name="viewport"/, 'Mobile viewport metadata is required');
if (fs.existsSync('version.json')) {\n  const version = JSON.parse(fs.readFileSync('version.json', 'utf8'));\n  assert.ok(version.version, 'Stamped deployment version must be present');\n  assert.doesNotMatch(html, /__BUILD_ID__/, 'Build ID placeholder must be replaced in deployed HTML');\n} else {\n  assert.match(html, /__BUILD_ID__/, 'Build ID placeholder must exist before deployment stamping');\n}
assert.match(app, /Number\(q\.seconds\)/, 'The client must use the server-provided question time limit');
assert.match(app, /pubkviz_question/, 'Question RPC must remain wired');
assert.match(app, /pubkviz_answer/, 'Answer RPC must remain wired');
assert.match(app, /pubkviz_start/, 'Quiz start RPC must remain wired');
assert.doesNotMatch(config, /service_role|sb_secret_/, 'Server-side Supabase keys must never be shipped to the browser');

console.log('MOZKOVNA smoke checks passed.');
