export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_PRICES_PER_MILLION = { input: 0.30, output: 2.50 };

export function geminiCost(input: number, output: number) {
  return (input * GEMINI_PRICES_PER_MILLION.input + output * GEMINI_PRICES_PER_MILLION.output) / 1_000_000;
}
