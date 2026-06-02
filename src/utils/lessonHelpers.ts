import { ttsSpeak, gptComplete, AZURE_ENDPOINTS } from '../config/azureAI';

/**
 * Speak text in Russian via Azure OpenAI TTS (gpt-4o-mini-tts).
 * onDone always fires — either on audio end, error, or a silent fallback
 * when no TTS endpoint is configured.
 */
export async function speakRussian(text: string, onDone?: () => void): Promise<void> {
  if (!AZURE_ENDPOINTS.tts) {
    setTimeout(() => onDone?.(), 500);
    return;
  }

  try {
    const arrayBuffer = await ttsSpeak(text);
    const blob = new Blob([arrayBuffer], { type: 'audio/mpeg' });
    const url  = URL.createObjectURL(blob);

    const audio = new Audio(url);
    const finish = () => { URL.revokeObjectURL(url); onDone?.(); };
    audio.onended = finish;
    audio.onerror = finish;
    audio.play().catch(finish);
  } catch (e) {
    console.warn('[speakRussian] TTS error:', e);
    onDone?.();
  }
}

/** Fast local check — first pass before GPT. */
export function checkAnswer(userAnswer: string, acceptedAnswers: string[]): boolean {
  const n = userAnswer.trim().toLowerCase().replace(/[.,!?«»\s]/g, '');
  return acceptedAnswers.some((ans) => {
    const a = ans.trim().toLowerCase().replace(/[.,!?«»\s]/g, '');
    return n === a || n.includes(a) || a.includes(n);
  });
}

/**
 * AI-powered answer check via GPT-4.1-nano.
 * Local check runs first; GPT is called only for ambiguous cases.
 */
export async function checkAnswerWithAI(
  transcript: string,
  letter: string,
  letterName: string,
  acceptedAnswers: string[]
): Promise<boolean> {
  if (checkAnswer(transcript, acceptedAnswers)) return true;

  try {
    const reply = await gptComplete(
      [
        {
          role: 'system',
          content:
            'Ты помогаешь проверить, правильно ли ребёнок назвал букву русского алфавита. ' +
            'Отвечай ТОЛЬКО словом YES или NO. ' +
            'Засчитывай как верный ответ: правильное название буквы, её звук, ' +
            'или слово начинающееся с этой буквы. Будь мягким — ребёнок учится.',
        },
        {
          role: 'user',
          content:
            `Буква: "${letter}" (название: "${letterName}"). ` +
            `Ребёнок сказал: "${transcript}". ` +
            `Можно ли считать ответ верным?`,
        },
      ],
      { maxTokens: 5, temperature: 0 }
    );
    return reply.toUpperCase().startsWith('YES');
  } catch (e) {
    console.warn('[checkAnswerWithAI] GPT error, local fallback:', e);
    return checkAnswer(transcript, acceptedAnswers);
  }
}
