import { afterEach, describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import Finder from '../src/main';
import manifest from '../manifest.json';
import { resetPro } from '../src/pro';
import { inFolder, parseDocument, search, searchable, type SearchStore } from '../src/search';
import { normalizeSettings, rootAsEmpty } from '../src/settings';
import { validHeadingRange } from '../src/store';

afterEach(resetPro);

describe('edge-case hardening', () => {
	it('masks frontmatter and line-0 fences after a UTF-8 BOM while keeping offsets', () => {
		const lf = '\uFEFF---\ntitle: secret\n---\nBody ![[Target]]';
		const docLf = parseDocument(lf);
		expect(docLf.body).not.toContain('secret');
		expect(docLf.embeds).toHaveLength(1);
		expect(docLf.embeds[0]?.start).toBe(lf.indexOf('!'));
		expect(docLf.embeds[0]?.link).toBe('Target');

		const crlf = '\uFEFF---\r\ntitle: hidden\r\n---\r\n![[Child]]';
		const docCrlf = parseDocument(crlf);
		expect(docCrlf.body).not.toContain('hidden');
		expect(docCrlf.embeds[0]?.start).toBe(crlf.indexOf('!'));

		const fenced = '\uFEFF```\n![[Ignored]]\n```\n![[Real]]';
		const docFenced = parseDocument(fenced);
		expect(docFenced.embeds.map((e) => e.link)).toEqual(['Real']);
		expect(docFenced.embeds[0]?.start).toBe(fenced.indexOf('![[Real]]'));
	});

	it('handles empty or malformed inputs safely', () => {
		expect(searchable('')).toBe('');
		expect(searchable(null as unknown as string)).toBe('');
		expect(parseDocument('')).toEqual({ text: '', body: '', embeds: [] });
		expect(parseDocument(undefined as unknown as string)).toEqual({ text: '', body: '', embeds: [] });
	});

	it('skips empty or alias-only embed links', () => {
		const doc = parseDocument('![[   ]] and ![[|alias]] and ![[#Heading]] and ![[Note|Alias]]');
		expect(doc.embeds.map((e) => e.link)).toEqual(['#Heading', 'Note']);
	});

	it('normalizes Windows backslash paths in inFolder and settings', () => {
		expect(inFolder('Notes\\Daily\\2026.md', 'Notes\\Daily')).toBe(true);
		expect(inFolder('Notes/Daily/2026.md', '\\Notes\\Daily\\')).toBe(true);
		expect(inFolder('Other/2026.md', 'Notes\\Daily')).toBe(false);
		expect(rootAsEmpty('/')).toBe('');
		expect(rootAsEmpty('.')).toBe('');
		expect(rootAsEmpty('\\Notes\\Daily\\')).toBe('Notes/Daily');
		expect(normalizeSettings({ folder: '\\Projects\\Alpha\\', presets: [{ name: 'P', folder: '\\Work\\', query: 'q' }] })).toMatchObject({
			folder: 'Projects/Alpha',
			presets: [{ name: 'P', folder: 'Work', query: 'q' }],
		});
	});

	it('rejects NaN or out-of-bounds heading ranges and handles NaN region offsets', async () => {
		const text = '# Title\nHello world';
		expect(validHeadingRange(text, Number.NaN, text.length, 'Title', 1)).toBe(false);
		expect(validHeadingRange(text, 0, Number.NaN, 'Title', 1)).toBe(false);
		expect(validHeadingRange(text, -1, text.length, 'Title', 1)).toBe(false);
		expect(validHeadingRange(text, 0, text.length + 5, 'Title', 1)).toBe(false);

		const store: SearchStore = {
			paths: () => ['A.md'],
			read: async () => parseDocument('![[B#Heading]]'),
			resolve: () => ({ path: 'B.md', subpath: '#Heading' }),
			region: async () => ({ start: Number.NaN, end: Number.NaN }),
		};
		const result = await search(store, { folder: '', query: 'anything' });
		expect(result.matches).toEqual([]);
	});

	it('clears pro reference and closes open modals on onunload', async () => {
		const app = App.createConfigured__({ files: { 'Note.md': 'hello' } });
		const plugin = new Finder(app as never, manifest as never);
		plugin.manifest = manifest as never;
		await plugin.onload();
		expect(plugin.pro).not.toBeNull();
		plugin.openSearch();
		expect(plugin.modals.size).toBe(1);
		plugin.onunload();
		expect(plugin.pro).toBeNull();
		expect(plugin.modals.size).toBe(0);
	});
});
