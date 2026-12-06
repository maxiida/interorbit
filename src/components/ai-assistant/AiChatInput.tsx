'use client';

import { ArrowUp } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import styles from './OrbitAssistant.module.css';

type AiChatInputProps = {
  disabled?: boolean;
  onSend: (content: string) => void;
};

const MAX_TEXTAREA_HEIGHT = 51;

export default function AiChatInput({ disabled = false, onSend }: AiChatInputProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    textarea.style.height = 'auto';
    const overflowing = textarea.scrollHeight > MAX_TEXTAREA_HEIGHT;
    textarea.style.height = `${Math.min(textarea.scrollHeight, MAX_TEXTAREA_HEIGHT)}px`;
    textarea.style.overflowY = overflowing ? 'auto' : 'hidden';
  }, [value]);

  const submit = () => {
    const content = value.trim();

    if (!content || disabled) {
      return;
    }

    onSend(content);
    setValue('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }

    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <div className={styles.inputArea}>
      <div className={styles.inputCapsule}>
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          rows={1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask Orbit…"
          disabled={disabled}
          enterKeyHint="send"
          aria-label="Message to Orbit"
        />
        <button
          type="button"
          className={`${styles.sendBtn} ${value.trim() ? styles.sendBtnVisible : ''}`}
          onClick={submit}
          disabled={!value.trim() || disabled}
          aria-label="Send"
        >
          <ArrowUp size={18} weight="bold" />
        </button>
      </div>
      <div className={styles.disclaimer}>AI answers can be wrong</div>
    </div>
  );
}
