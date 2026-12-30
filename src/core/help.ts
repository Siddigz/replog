// Pull-ups, chin-ups and dips are done with a belt on some days and on the assisted machine on others. Both are one
// history: help is saved as a weight below 0, so that less help or more added weight is always the higher number.
const WITH_HELP: ReadonlySet<string> = new Set(['Pullups', 'Chin-Up', 'V-Bar_Pullup', 'Dips_-_Triceps_Version']);

/** Whether the owner chooses between added weight and help. Any other exercise has no weight below 0. */
export const canHaveHelp = (exerciseId: string): boolean => WITH_HELP.has(exerciseId);
