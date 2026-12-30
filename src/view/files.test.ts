import { describe, expect, it } from 'vitest';
import { exportName, importedText, isDatabase, previewLines, removedText } from './files';

const bytes = (text: string) => new TextEncoder().encode(text);

it('tells a database from a text file by how it starts', () => {
  expect(isDatabase(bytes('SQLite format 3\0and more'))).toBe(true);
  expect(isDatabase(bytes('{"app":"replog"}'))).toBe(false);
  expect(isDatabase(bytes('SQLite'))).toBe(false);
  expect(isDatabase(bytes(''))).toBe(false);
});

it('names an export after its day', () => {
  expect(exportName('json', '2026-03-05')).toBe('replog-export-2026-03-05.json');
});

describe('texts', () => {
  it('says what a file adds, and what it changes', () => {
    expect(previewLines({ added: { workouts: 1, sets: 1200, body_weights: 2, settings: 3, exercise_gyms: 9 }, updated: 1, isNews: true }))
      .toEqual(['1 workout', '1,200 sets', '2 body weights', 'Settings and lists', 'Changes to 1 thing already here']);
    expect(previewLines({ added: { gyms: 1 }, updated: 0, isNews: true })).toEqual(['1 gym']);
    // Only something that was deleted there.
    expect(previewLines({ added: {}, updated: 0, isNews: true })).toEqual(['What was deleted there']);
    expect(previewLines({ added: {}, updated: 0, isNews: false })).toEqual([]);
  });

  it('says what was imported', () => {
    expect(importedText({ workouts: 1, sets: 6000, bodyWeights: 0 })).toBe('1 workout, 6,000 sets');
    expect(importedText({ workouts: 0, sets: 0, bodyWeights: 2 })).toBe('2 body weights');
    expect(importedText({ workouts: 0, sets: 0, bodyWeights: 0 })).toBe('Nothing new');
  });

  it('says what a removal left', () => {
    expect(removedText({ sets: 5, bodyWeights: 0, changed: 0 })).toBe('FitNotes import removed');
    expect(removedText({ sets: 5, bodyWeights: 0, changed: 1 })).toBe('Removed, except 1 set you changed since');
  });
});
