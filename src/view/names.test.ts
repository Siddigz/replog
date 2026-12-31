import { describe, expect, it } from 'vitest';
import type { MachineName } from '../data/store';
import { agoText, cleanName, machineNamer, musclesText } from './names';

describe('muscles', () => {
  it.each([
    [['chest'], [], 'Chest'],
    [['chest'], ['triceps'], 'Chest, also triceps'],
    [['lats'], ['biceps', 'middle back', 'shoulders'], 'Lats, also biceps, middle back and shoulders'],
    [['glutes', 'hamstrings'], ['calves'], 'Glutes and hamstrings, also calves'],
    [['chest'], ['chest', 'triceps'], 'Chest, also triceps'],
    [[], [], ''],
  ] as const)('%s and %s read "%s"', (primary, secondary, text) => {
    expect(musclesText({ primary: [...primary], secondary: [...secondary] })).toBe(text);
  });
});

it.each([[null, 'Not done yet'], [0, 'Today'], [1, 'Yesterday'], [9, '9 days ago']])('%s days reads "%s"', (days, text) => {
  expect(agoText(days, 'Not done yet')).toBe(text);
});

describe('the name of a machine', () => {
  const machine = (id: string, name: string | null, gyms: string[], deleted = false): MachineName => ({ id, name, gyms, deleted });
  const namer = (...machines: MachineName[]) => machineNamer(new Map(machines.map((one) => [one.id, one])));

  it('comes first, with the kind of machine under it', () => {
    const name = namer(machine('a', 'Iso Press', ['Gym A']), machine('b', null, ['Gym A']));
    expect(name('Chest Press', 'a')).toEqual({ title: 'Iso Press', type: 'Chest Press' });
    expect(name('Chest Press', 'b')).toEqual({ title: 'Chest Press', type: null });
    expect(name('Bench Press', null)).toEqual({ title: 'Bench Press', type: null });
  });

  it('is not repeated when it is the same as the exercise', () => {
    const name = namer(machine('a', 'chest press', ['Gym A']));
    expect(name('Chest Press', 'a')).toEqual({ title: 'chest press', type: null });
  });

  it('has its gyms when another machine has the same name', () => {
    const name = namer(machine('a', 'Iso Press', ['Gym A', 'Gym C']), machine('b', ' iso press', ['Gym B']), machine('c', 'Iso Press', []));
    expect(name('Chest Press', 'a')).toEqual({ title: 'Iso Press', type: 'Chest Press, at Gym A and Gym C' });
    expect(name('Iso Press', 'b')).toEqual({ title: ' iso press', type: 'At Gym B' });
    expect(name('Chest Press', 'c')).toEqual({ title: 'Iso Press', type: 'Chest Press' });
  });

  it('does not count a deleted or merged machine as another one', () => {
    const merged = machine('a', 'Iso Press', ['Gym A']);
    const name = machineNamer(new Map([['a', merged], ['old', merged], ['b', machine('b', 'Iso Press', ['Gym B'], true)]]));
    expect(name('Chest Press', 'old')).toEqual({ title: 'Iso Press', type: 'Chest Press' });
  });
});

it.each([
  ['  Leg \t  Press\n', 'Leg Press'], ['Leg\u00a0Press', 'Leg Press'], ['Le\u00adg\u200b\u200d Press\ufeff', 'Leg Press'], ['\u200b \u200d\ufe0f', ''],
  ['Élan 45° 🏋🏽‍♂️ ❤️', 'Élan 45° 🏋🏽‍♂️ ❤️'],
])('saves the name %j as %j', (name, saved) => {
  expect(cleanName(name)).toBe(saved);
});
