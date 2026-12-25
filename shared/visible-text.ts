/**
 * What a member writes, without the characters nobody can see.
 *
 * Control, direction and zero-width characters and half an emoji: they make
 * two texts that look the same differ, let a number read differently from
 * what is stored, and some of them the database does not take at all. The
 * joiners inside an emoji stay.
 */
export function visibleText(text: string): string {
  return text
    // What Word and PDF files put between lines.
    .replace(/[\v\f\u0085]/g, '\n')
    .replace(/(?![\t\n\r\u200D\uFE0E\uFE0F])[\p{Cc}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu, '')
    .replace(/(?<!\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]?)\u200D|\u200D(?!\p{Extended_Pictographic})/gu, '')
    .replace(/(?<!\p{Extended_Pictographic})[\uFE0E\uFE0F](?!\u20E3)/gu, '');
}

/** Whether there is something to read in it. */
export const hasVisible = (text: string): boolean => /[^\s\u2800]/.test(visibleText(text));
