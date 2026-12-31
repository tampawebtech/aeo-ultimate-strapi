// Writes the licences of the packages that are bundled into dist.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const BUNDLED = ['marked', 'htmlparser2', 'domutils', 'domhandler', 'domelementtype', 'dom-serializer', 'entities'];
const root = join(import.meta.dirname, '..');
const from = createRequire(join(root, 'node_modules/htmlparser2/package.json'));

/** The copy that htmlparser2 uses, or the one at the top. */
function folder(name) {
	for (const base of from.resolve.paths(name) ?? []) if (existsSync(join(base, name, 'package.json'))) return join(base, name);
	throw new Error(`${name} is not installed`);
}

const parts = BUNDLED.map((name) => {
	const dir = folder(name);
	const file = readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
	if (!file) throw new Error(`${name} has no licence file`);
	return `${name} ${JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version}\n\n${readFileSync(join(dir, file), 'utf8').trim()}\n`;
});
writeFileSync(join(root, 'dist/THIRD_PARTY_LICENSES.txt'), `This package includes the following software.\n\n${parts.join(`\n${'-'.repeat(70)}\n\n`)}`);
