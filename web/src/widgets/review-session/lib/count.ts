/** Number with its noun, such as "1 word" or "3 words". */
export const count = (value: number, noun: string): string =>
  `${String(value)} ${noun}${value === 1 ? '' : 's'}`;
