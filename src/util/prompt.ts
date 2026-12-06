import { createInterface } from 'node:readline/promises';
import { input, password } from '@inquirer/prompts';

/** 'unavailable': etkileşimli terminal yok (ör. zamanlanmış çalışma), soru sorulamadı. */
export type ConfirmResult = 'yes' | 'no' | 'unavailable';

/** Sadece "e" ya da "evet" onay sayılır; başka her cevap hayırdır. */
export function isYes(answer: string): boolean {
  const normalized = answer.trim().toLocaleLowerCase('tr-TR');
  return normalized === 'e' || normalized === 'evet';
}

export async function askYesNo(question: string): Promise<ConfirmResult> {
  if (!process.stdin.isTTY) return 'unavailable';
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // Cevap gelmeden giriş kapanırsa (Ctrl+D, pencere kapanması) soru hiç sonuçlanmaz; bunu "hayır" say.
    const answer = await new Promise<string | undefined>((resolve) => {
      readline.once('close', () => resolve(undefined));
      readline.question(`${question} (e/h) `).then(resolve, () => resolve(undefined));
    });
    return answer !== undefined && isYes(answer) ? 'yes' : 'no';
  } finally {
    readline.close();
  }
}

const notEmpty = (value: string): true | string => (value.trim() === '' ? 'Boş bırakılamaz.' : true);

/** Görünür metin sorar. Etkileşimli terminal yoksa ya da Ctrl+C ile iptal edilirse `undefined`. */
export async function askText(question: string): Promise<string | undefined> {
  if (!process.stdin.isTTY) return undefined;
  try {
    return (await input({ message: question, validate: notEmpty })).trim();
  } catch {
    return undefined;
  }
}

/** Gizli metin (şifre) sorar: yazılanlar ekranda görünmez. Terminal yoksa ya da iptal edilirse `undefined`. */
export async function askSecret(question: string): Promise<string | undefined> {
  if (!process.stdin.isTTY) return undefined;
  try {
    return await password({ message: question, validate: notEmpty });
  } catch {
    return undefined;
  }
}
