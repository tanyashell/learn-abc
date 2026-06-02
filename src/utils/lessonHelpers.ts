import * as Speech from 'expo-speech';
import { gptComplete } from '../config/azureAI';

/**
 * Speak text in Russian. When onDone is provided, it ALWAYS fires —
 * either from the Speech.onDone callback or a timeout fallback,
 * whichever comes first. This is needed because browser SpeechSynthesis
 * sometimes drops the onend event.
 */
export function speakRussian(text: string, onDone?: () => void) {
  Speech.stop();

  if (!onDone) {
    Speech.speak(text, { language: 'ru-RU', pitch: 1.1, rate: 0.75 });
    return;
  }

  // ~130ms per character at rate 0.75, minimum 1.2s
  const fallbackMs = Math.max(1200, text.length * 130);
  let fired = false;
  const fire = () => { if (!fired) { fired = true; onDone(); } };
  const timer = setTimeout(fire, fallbackMs);

  Speech.speak(text, {
    language: 'ru-RU',
    pitch: 1.1,
    rate: 0.75,
    onDone:  () => { clearTimeout(timer); fire(); },
    onError: () => { clearTimeout(timer); fire(); },
  });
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
