// Tests the regex builder of title_autoread.js on real titles of a GitHub feed.
// Run: node tests/regex_test.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, '..', 'title_autoread.js'), 'utf8');

// the helper functions sit between escapeRegex and el() in the plugin file
const start = src.indexOf('function escapeRegex');
const end = src.indexOf('function el(');

if (start < 0 || end < 0)
	throw new Error('helper functions not found in title_autoread.js');

const {regexFromTitle, repoOfTitle, componentOfTitle, fillTemplate} = new Function(
	src.substring(start, end) + '; return {regexFromTitle, repoOfTitle, componentOfTitle, fillTemplate};')();

const cases = [
	{
		title: 'lklynet released v3.4.2-nightly.20261219.1574 at lklynet/aurral',
		regex: '^lklynet released v\\d+\\.\\d+\\.\\d+-nightly\\.\\d+\\.\\d+ at lklynet/aurral$',
		repo: 'lklynet/aurral',
	},
	{
		title: 'fluxerapp released fluxer-admin@2026.1219.32200 at fluxerapp/fluxer',
		regex: '^fluxerapp released fluxer-admin@\\d+\\.\\d+\\.\\d+ at fluxerapp/fluxer$',
		repo: 'fluxerapp/fluxer',
	},
	{
		title: 'sirkirby released api/v0.46.1 at sirkirby/unifi-mcp',
		regex: '^sirkirby released api/v\\d+\\.\\d+\\.\\d+ at sirkirby/unifi-mcp$',
		repo: 'sirkirby/unifi-mcp',
	},
	{
		title: 'craigbarratt contributed to custom-components/pyscript',
		regex: '^craigbarratt contributed to custom-components/pyscript$',
		repo: null,
	},
	{
		// digits in the repo name stay literal
		title: 'pingdotgg released v0.1.17-nightly.20261218.6444 at pingdotgg/t3code',
		regex: '^pingdotgg released v\\d+\\.\\d+\\.\\d+-nightly\\.\\d+\\.\\d+ at pingdotgg/t3code$',
		repo: 'pingdotgg/t3code',
	},
];

let failed = 0;

for (const c of cases) {
	const regex = regexFromTitle(c.title);
	const repo = repoOfTitle(c.title);
	const problems = [];

	if (regex !== c.regex) problems.push(`regex ${regex}`);
	if (repo !== c.repo) problems.push(`repo ${repo}`);
	if (!new RegExp(regex, 'iu').test(c.title)) problems.push('regex does not match its own title');

	if (problems.length) {
		failed++;
		console.log(`FAIL ${c.title}: ${problems.join('; ')}`);
	} else {
		console.log(`ok   ${c.title}`);
	}
}

const nightly = new RegExp(regexFromTitle(cases[0].title), 'iu');

if (!nightly.test('lklynet released v3.4.3-nightly.20261220.1600 at lklynet/aurral')) {
	failed++;
	console.log('FAIL the next nightly does not match');
}

if (nightly.test('lklynet released v3.4.3 at lklynet/aurral')) {
	failed++;
	console.log('FAIL a stable release matches');
}

// templates with <component>: the component part of a "released name@version" title
const fluxer = 'fluxerapp released fluxer-admin@2026.1219.32200 at fluxerapp/fluxer';
const others = [
	'fluxerapp released fluxer-api@2026.1218.144430 at fluxerapp/fluxer',
	'fluxerapp released fluxer-desktop-stable@2026.1218.170233 at fluxerapp/fluxer',
];

if (componentOfTitle(fluxer) !== 'fluxer-admin') {
	failed++;
	console.log(`FAIL component of ${fluxer}: ${componentOfTitle(fluxer)}`);
}

if (componentOfTitle(cases[0].title) !== null) {
	failed++;
	console.log('FAIL a title without name@version has a component');
}

const same = fillTemplate('^.* released <component>@.* at <repo>$', fluxer);
const except = fillTemplate('^.* released (?!<component>@)\\S+@.* at <repo>$', fluxer);
const sameRe = new RegExp(same.regex, 'iu');
const exceptRe = new RegExp(except.regex, 'iu');

if (same.missing || !sameRe.test(fluxer) || others.some((t) => sameRe.test(t))) {
	failed++;
	console.log(`FAIL template "this component": ${same.regex}`);
}

if (except.missing || exceptRe.test(fluxer) || !others.every((t) => exceptRe.test(t))) {
	failed++;
	console.log(`FAIL template "each component except this one": ${except.regex}`);
}

if (fillTemplate('^.* released <component>@.* at <repo>$', cases[0].title).missing !== '<component>') {
	failed++;
	console.log('FAIL a template with <component> is not disabled for a title without a component');
}

console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
