'use client';

import { useEffect, useMemo, useState } from 'react';
// @ts-ignore -- JS component without type declarations
import Strands from './Strands';
import styles from './OrbitAssistant.module.css';

// Short on purpose: one line each, so the panel stays light.
const HEADLINES = [
  'What do you need?',
  'Ask me anything',
  'Who are you looking for?',
  'What can I find for you?',
];

const HINT_LINES = [
  'Try: our contacts in Austin',
  'Try: who knows the Governor’s office?',
  'Try: coverage in California',
];

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 5) return 'Up late';
  if (hour < 8) return 'Good morning';
  if (hour < 11) return 'Good morning';
  if (hour < 13) return 'Good afternoon';
  if (hour < 18) return 'Good afternoon';
  if (hour < 19) return 'Good evening';
  if (hour < 23) return 'Good evening';
  return 'Up late';
}

type AiWelcomeHeroProps = {
  displayName?: string;
};

export default function AiWelcomeHero({ displayName }: AiWelcomeHeroProps) {
  const [typed, setTyped] = useState('');
  const headline = useMemo(() => HEADLINES[Math.floor(Math.random() * HEADLINES.length)], []);
  const greeting = useMemo(() => getTimeGreeting(), []);

  useEffect(() => {
    let index = 0;
    const timer = window.setInterval(() => {
      index += 1;
      setTyped(headline.slice(0, index));
      if (index >= headline.length) {
        window.clearInterval(timer);
      }
    }, 55);

    return () => window.clearInterval(timer);
  }, [headline]);

  const isTyping = typed.length < headline.length;

  const commaIndex = headline.search(/[,?.]/);
  const line1 = commaIndex >= 0 ? headline.slice(0, commaIndex + 1) : headline;
  const line2 = commaIndex >= 0 ? headline.slice(commaIndex + 1) : '';
  const typedLine1 = typed.slice(0, line1.length);
  const typedLine2 = typed.slice(line1.length);

  return (
    <div className={styles.welcomeHero}>
      <div className={styles.welcomeOrb} aria-hidden="true">
        <Strands
          colors={['#5B8CFF', '#22D3EE', '#7C3AED']}
          count={3}
          speed={0.5}
          amplitude={1}
          waviness={1}
          thickness={0.7}
          glow={2.6}
          taper={3}
          spread={1}
          intensity={0.7}
          saturation={1.4}
          opacity={1}
          scale={1.1}
        />
      </div>
      <p className={styles.welcomeGreeting}>{greeting}, {displayName || 'welcome'}</p>
      <h2 className={styles.welcomeHeadline}>
        {typedLine1}
        {line2 && <br />}
        {typedLine2}
        {isTyping && <span className={styles.welcomeCaret} aria-hidden="true" />}
      </h2>
      <div className={styles.welcomeHints} aria-hidden="true">
        {HINT_LINES.map((line, i) => (
          <p key={i} className={styles.welcomeHintLine} style={{ animationDelay: `${i * 2.2}s` }}>
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}
