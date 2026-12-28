import React, { useState } from 'react';
import { FURIGANA_PAIR_RE } from '../lib/jpSearch';

interface Props {
  text: string;
  className?: string;
}

export const FuriganaText: React.FC<Props> = ({ text, className = '' }) => {
  const [peekedIdx, setPeekedIdx] = useState<Record<number, boolean>>({});
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  const re = new RegExp(FURIGANA_PAIR_RE.source, 'g');
  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(<span key={key++}>{text.slice(lastIndex, match.index)}</span>);
    }
    const curKey = key++;
    const base = match[1];
    const rt = match[2];
    parts.push(
      <ruby
        key={curKey}
        className={peekedIdx[curKey] ? 'peeked' : ''}
        onClick={(e) => {
          e.stopPropagation();
          setPeekedIdx((prev) => ({ ...prev, [curKey]: !prev[curKey] }));
        }}
      >
        {base}
        <rt>{rt}</rt>
      </ruby>
    );
    lastIndex = re.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(<span key={key++}>{text.slice(lastIndex)}</span>);
  }
  return <span className={`notranslate ${className}`}>{parts}</span>;
};
