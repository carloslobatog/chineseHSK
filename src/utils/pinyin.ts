/**
 * Utilidades de presentación de Pinyin, colores por tono y pronunciación offline
 * mediante Web Speech API (usa las voces locales del sistema operativo si existen).
 */

export function getToneColorClass(tone: number): string {
  switch (tone) {
    case 1:
      return 'tone-1';
    case 2:
      return 'tone-2';
    case 3:
      return 'tone-3';
    case 4:
      return 'tone-4';
    default:
      return 'tone-5';
  }
}

export function getToneLabelEs(tone: number): string {
  switch (tone) {
    case 1:
      return '1.º tono (alto y plano)';
    case 2:
      return '2.º tono (ascendente)';
    case 3:
      return '3.º tono (descendente-ascendente)';
    case 4:
      return '4.º tono (descendente)';
    default:
      return 'Tono neutro';
  }
}

export function isSpeechAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function speakChinese(text: string): boolean {
  if (!isSpeechAvailable()) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 0.85;
    const voices = window.speechSynthesis.getVoices();
    const zhVoice = voices.find((v) => v.lang.toLowerCase().startsWith('zh'));
    if (zhVoice) {
      utterance.voice = zhVoice;
    }
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}
