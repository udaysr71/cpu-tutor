/**
 * The "decode" motion: a label resolves from a fixed glyph order,
 * one letter at a time, in 34 ms frames. No randomness: the glyph for a letter and frame comes
 * from their positions. Screen readers get the final text through aria-label on the element.
 */
import { useEffect, useState } from 'react';
import { reducedMotion } from './theme.ts';

const GLYPHS = '01<>/#%&*+=?';
const FRAME_MS = 34;
const FRAMES_PER_LETTER = 2;

/** The text after `frame` frames of decoding. */
export function decodeFrame(text: string, frame: number): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const done = frame >= (i + 1) * FRAMES_PER_LETTER;
    if (done || ch === ' ') out += ch;
    else if (frame < i * FRAMES_PER_LETTER - 6) out += ' ';
    else out += GLYPHS[(i * 7 + frame * 5) % GLYPHS.length];
  }
  return out;
}

export function useDecode(text: string): string {
  const [state, setState] = useState({ text, frame: 0 });
  useEffect(() => {
    if (reducedMotion()) return;
    const last = text.length * FRAMES_PER_LETTER;
    let f = 0;
    const id = setInterval(() => {
      f++;
      setState({ text, frame: f });
      if (f >= last) clearInterval(id);
    }, FRAME_MS);
    return () => clearInterval(id);
  }, [text]);
  if (reducedMotion()) return text;
  return decodeFrame(text, state.text === text ? state.frame : 0);
}

/** A heading or label that decodes. Its accessible name is the final text. */
export function Decode({ text }: { text: string }) {
  const shown = useDecode(text);
  return (
    <>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{text}</span>
    </>
  );
}
