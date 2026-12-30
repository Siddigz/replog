import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import shipped from '../src/library/licences.json';
import { autolinkedIn, groupsIn, listOf, nativesIn, packagesIn, problemOf, textOf } from './licenceRules';
import type { Entry } from './licenceRules';
import { AUTHORS, NATIVE } from './nativeLicences';

const entry = (name: string, text: string, more: Partial<Entry> = {}): Entry => ({ name, licence: 'MIT', text, ...more });

describe('packages in the bundle', () => {
  it('takes each one once, with those inside another one apart', () => {
    expect(packagesIn([
      '/src/app/index.tsx', '\0polyfill:external-require',
      '/node_modules/expo/build/a.js', '/node_modules/expo/build/b.js',
      '/node_modules/@expo/cli/build/require.js',
      '/node_modules/expo-router/node_modules/@expo/metro-runtime/index.js',
    ])).toEqual(['node_modules/@expo/cli', 'node_modules/expo', 'node_modules/expo-router/node_modules/@expo/metro-runtime']);
  });
});

describe('packages with native code', () => {
  const expo = { modules: [
    { packageName: '@expo/log-box', projects: [{ name: 'expo-log-box', sourceDir: '/app/node_modules/@expo/log-box/android' }] },
    { packageName: 'phone', projects: [{ name: 'phone', sourceDir: '/app/modules/phone/android' }] },
  ] };
  const reactNative = { dependencies: { 'some-view': { root: '/app/node_modules/some-view' } } };

  it('are in the app also without any JavaScript in the bundle, but its own modules are no library', () => {
    expect(packagesIn(['/node_modules/expo/a.js', ...autolinkedIn(expo, reactNative, '/app')]))
      .toEqual(['node_modules/@expo/log-box', 'node_modules/expo', 'node_modules/some-view']);
  });

  it('stops when none is found, since that cannot be', () => {
    expect(() => autolinkedIn({}, reactNative, '/app')).toThrow(/expo-modules-autolinking/);
    expect(() => autolinkedIn(expo, {}, '/app')).toThrow(/expo-modules-autolinking/);
  });

  it('are in the list of the app', () => {
    expect(shipped.libraries.map(({ name }) => name)).toEqual(expect.arrayContaining(['@expo/dom-webview', '@expo/log-box']));
  });
});

describe('what stops a build', () => {
  const free = listOf([entry('a', 'Free.')]);

  it('is a list that changed, also the first one', () => {
    const { json, problem } = problemOf(null, free);
    expect(problem).toMatch(/licences\.json.*commit.*build again/);
    expect(problemOf(json, free).problem).toBeNull();
    expect(problemOf(json, listOf([entry('a', 'Other.')])).problem).toMatch(/out of date/);
  });

  it('is a licence that nobody looked at', () => {
    expect(() => listOf([entry('a', 'Copyleft.', { licence: 'GPL-3.0-only' })])).toThrow(/a has the licence GPL-3\.0-only.*ACCEPTED/);
    expect(() => listOf([entry('a', 'Choose.', { licence: '(MIT OR GPL-3.0-only)' })])).toThrow(/ACCEPTED/);
  });

  it('is a source map without packages, which ends the script with an error', () => {
    const build = mkdtempSync(join(tmpdir(), 'licences-'));
    try {
      mkdirSync(join(build, 'generated/sourcemaps/react/release'), { recursive: true });
      writeFileSync(join(build, 'generated/sourcemaps/react/release/index.android.bundle.map'), '{"sources":[]}');
      const { status, stderr } = spawnSync('node', [join(import.meta.dirname, 'licences.ts'), build], { encoding: 'utf8' });
      expect(stderr).toMatch(/No APK\. There are no packages in the source map/);
      expect(status).toBe(1);
    } finally {
      rmSync(build, { recursive: true });
    }
  });
});

describe('the text of a package', () => {
  const standard = (licence: string) => (licence === 'MIT' ? 'Permission is hereby granted.' : null);

  it('is its own files, all of them', () => {
    expect(textOf({ name: 'a', license: 'MIT' }, ['Copyright A\r\nFree.\n', 'And B.\n'], standard)).toBe('Copyright A\nFree.\n\nAnd B.');
  });

  it('is the standard text with its author when it has no file', () => {
    const text = 'Copyright (c) Ann Lee\n\nPermission is hereby granted.';
    expect(textOf({ name: 'a', license: 'MIT', author: 'Ann Lee <ann@example.com> (https://example.com)' }, [], standard)).toBe(text);
    expect(textOf({ name: 'a', license: 'MIT', author: { name: 'Ann Lee' } }, [], standard)).toBe(text);
  });

  it('takes an author that the package does not name from the list', () => {
    expect(textOf({ name: '@some/part', license: 'MIT' }, [], standard, { '@some/': 'Some People' }))
      .toBe('Copyright (c) Some People\n\nPermission is hereby granted.');
  });

  it('stops when something is missing, and says what to do', () => {
    expect(() => textOf({ name: 'a', license: 'MIT' }, [], standard)).toThrow(/a .*author.*AUTHORS/);
    expect(() => textOf({ name: 'a', license: 'ISC', author: 'Ann' }, [], standard)).toThrow(/scripts\/licences\/ISC\.txt/);
    expect(() => textOf({ name: 'a' }, ['Free.'], standard)).toThrow(/a .*licence/);
  });
});

describe('the native libraries', () => {
  const list = `library {
  maven_library {
    groupId: "com.squareup.okio"
    artifactId: "okio"
    version: "3.16.0"
  }
}
library {
  maven_library {
    groupId: "androidx.core"
    artifactId: "core"
  }
}`;
  const okio = { name: 'Okio', licence: 'Apache-2.0', in: ['com.squareup.okio'], text: 'Apache-2.0.txt' };
  const androidx = { name: 'AndroidX', licence: 'Apache-2.0', in: ['androidx.*'], text: 'Apache-2.0.txt' };
  const other = { name: 'Other', licence: 'MIT', in: ['org.other', 'some-package'], text: 'MIT.txt' };

  it('reads who they are from', () => {
    expect(groupsIn(list)).toEqual(['androidx.core', 'com.squareup.okio']);
    expect(() => groupsIn('')).toThrow(/no libraries/);
  });

  it('lists those that are in the app', () => {
    expect(nativesIn([okio, androidx, other], groupsIn(list), ['node_modules/expo'])).toEqual([okio, androidx]);
  });

  it('lists what is inside a package too', () => {
    expect(nativesIn([okio, androidx, other], groupsIn(list), ['node_modules/some-package'])).toContain(other);
  });

  it('stops at an unknown one, and says what to do', () => {
    expect(() => nativesIn([androidx], groupsIn(list), [])).toThrow(/com\.squareup\.okio.*scripts\/nativeLicences\.ts/);
    // "androidx.*" is not "androidxyz".
    expect(() => nativesIn([androidx], ['androidxyz.core'], [])).toThrow(/androidxyz\.core/);
  });
});

describe('the list for the app', () => {
  it('has equal texts once, and is in order of name', () => {
    expect(listOf([entry('b', 'Free.'), entry('C', 'Other.'), entry('a', 'Free.')])).toEqual({
      texts: ['Free.', 'Other.'],
      libraries: [
        { name: 'a', licence: 'MIT', text: 0 },
        { name: 'b', licence: 'MIT', text: 0 },
        { name: 'C', licence: 'MIT', text: 1 },
      ],
    });
  });

  it('has one row for two copies of a package, unless their texts differ', () => {
    expect(listOf([entry('a', 'Free.'), entry('a', 'Free.')]).libraries).toHaveLength(1);
    expect(listOf([entry('a', 'Free.'), entry('a', 'Other.')]).libraries).toHaveLength(2);
  });

  it('keeps a notice apart, so that the standard text is there once', () => {
    const { texts, libraries } = listOf([entry('a', 'Apache', { notice: 'Made by A.' }), entry('b', 'Apache')]);
    expect(texts).toEqual(['Apache']);
    expect(libraries[0]).toEqual({ name: 'a', licence: 'MIT', notice: 'Made by A.', text: 0 });
  });

  it('is the same whatever the order it comes in', () => {
    const entries = [entry('b', 'Free.'), entry('a', 'Other.'), entry('a', 'Free.')];
    expect(listOf(entries)).toEqual(listOf(entries.toReversed()));
  });
});

describe('the files', () => {
  it('has every text that the list by hand names', () => {
    for (const { text, notice } of NATIVE) {
      for (const file of [text, ...(notice ? [notice] : [])]) expect(existsSync(join(import.meta.dirname, 'licences', file)), file).toBe(true);
    }
  });

  it('knows who made what React Native is split into', () => {
    expect(AUTHORS['@react-native/']).toBe(/Copyright \(c\) (.+)/.exec(readFileSync('node_modules/react-native/LICENSE', 'utf8'))?.[1]);
  });

  it('gives the app a text for every library, and no text that none has', () => {
    const used = new Set(shipped.libraries.map(({ text }) => text));
    expect([...used].sort((a, b) => a - b)).toEqual(shipped.texts.map((_, i) => i));
    expect(shipped.texts.every((text) => text.length > 50)).toBe(true);
  });
});
