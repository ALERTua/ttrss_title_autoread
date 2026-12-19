<?php
// Tests Title_Autoread::_title_shape on real titles of a GitHub feed.
// Run: php tests/shape_test.php

// init.php needs only the base class of tt-rss to load
abstract class Plugin {}

require __DIR__ . '/../init.php';

$shape = new ReflectionMethod('Title_Autoread', '_title_shape');

$cases = [
	'lklynet released v3.4.2-nightly.20261219.1574 at lklynet/aurral'
		=> 'lklynet released v#.#.#-nightly.#.# at lklynet/aurral',
	// digits in the repo name stay
	'pingdotgg released v0.1.17-nightly.20261218.6444 at pingdotgg/t3code'
		=> 'pingdotgg released v#.#.#-nightly.#.# at pingdotgg/t3code',
	'fluxerapp released fluxer-admin@2026.1219.32200 at fluxerapp/fluxer'
		=> 'fluxerapp released fluxer-admin@#.#.# at fluxerapp/fluxer',
	// no " at owner/repo" tail: each digit run changes
	'craigbarratt contributed to custom-components/pyscript 2'
		=> 'craigbarratt contributed to custom-components/pyscript #',
];

$failed = 0;

foreach ($cases as $title => $expected) {
	$actual = $shape->invoke(null, $title);

	if ($actual === $expected) {
		echo "ok   $title\n";
	} else {
		$failed++;
		echo "FAIL $title: $actual\n";
	}
}

echo $failed ? "$failed failed\n" : "all passed\n";
exit($failed ? 1 : 0);
