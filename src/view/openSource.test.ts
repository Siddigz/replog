import { describe, expect, it } from 'vitest';
import licences from '../library/licences.json';
import { libraryAt, paragraphs } from './openSource';

describe('a licence text on a phone', () => {
  it('joins the lines of a paragraph', () => {
    expect(paragraphs('Permission is hereby granted, free of charge, to any person obtaining a copy\nof this software.\n\n\nTHE SOFTWARE IS PROVIDED "AS IS".\n'))
      .toEqual(['Permission is hereby granted, free of charge, to any person obtaining a copy of this software.', 'THE SOFTWARE IS PROVIDED "AS IS".']);
  });

  it('keeps short lines, copyright lines and the parts of a list apart', () => {
    expect(paragraphs('                                 Apache License\n                           Version 2.0, January 2004'))
      .toEqual(['Apache License\nVersion 2.0, January 2004']);
    expect(paragraphs('Copyright (c) 2003-2008, Some Person With a Long Name and contributors\nAll Rights Reserved'))
      .toEqual(['Copyright (c) 2003-2008, Some Person With a Long Name and contributors\nAll Rights Reserved']);
    expect(paragraphs('    * Redistributions of source code must retain the above copyright\nnotice.\n    * Redistributions in binary form'))
      .toEqual(['* Redistributions of source code must retain the above copyright notice.\n* Redistributions in binary form']);
  });

  it('goes on when a sentence happens to go on with such a word', () => {
    expect(paragraphs('made available under the License, as indicated by a\ncopyright notice that is included')).toHaveLength(1);
    expect(paragraphs('made available under the License, as indicated by a\ncopyright notice that is included')[0]).not.toContain('\n');
    expect(paragraphs('in advertising or publicity relating to products derived from\nit.  This software may be used')[0]).not.toContain('\n');
  });

  it('keeps a line that ends early with a full stop', () => {
    expect(paragraphs('May you find forgiveness for yourself and forgive others.\nMay you share freely.')[0]).toContain('others.\nMay');
  });

  it('leaves out lines that are only drawn', () => {
    expect(paragraphs('========================================\nBSD License\n----------------\n\n-----\n\nFree.')).toEqual(['BSD License', 'Free.']);
  });

  it('keeps every word of every text', () => {
    const words = (text: string) => text.split(/\s+/).filter((word) => /[^=\-_*#]/.test(word)).join(' ');
    for (const text of licences.texts) expect(words(paragraphs(text).join('\n'))).toBe(words(text));
  });
});

describe('one library', () => {
  it('has its notice before the text', () => {
    const at = licences.libraries.findIndex(({ name }) => name === 'Commons IO');
    const library = libraryAt(String(at));
    expect(library?.name).toBe('Commons IO');
    expect(library?.parts[0]).toMatch(/^Apache Commons IO/);
    expect(library?.parts.join(' ')).toContain('TERMS AND CONDITIONS FOR USE');
  });

  it('is nothing for an address that is wrong', () => {
    for (const row of ['-1', '9999', 'x', '']) expect(libraryAt(row)).toBeNull();
  });
});
