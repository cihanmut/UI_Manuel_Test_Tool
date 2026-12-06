// `RunResult`'un (src/types.ts) zod aynası: sonuc.json'un tipe uyduğunu testlerde doğrular.
// `.strict()` fazladan alanı da yakalar; tip değişirse bu şema da güncellenir.
import { z } from 'zod';

const severity = z.enum(['kritik', 'orta', 'bilgi']);
const env = z.enum(['test', 'canli']);

const finding = z
  .object({
    checkId: z.string().min(1),
    severity,
    message: z.string().min(1),
    selector: z.string().optional(),
    box: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).strict().optional(),
    details: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    screenshot: z.string().optional(),
  })
  .strict();

const unit = z
  .object({
    target: z
      .object({
        product: z.string(),
        env,
        url: z.string(),
        entry: z
          .object({
            raw: z.string(),
            line: z.number().int(),
            ready: z.string().optional(),
            screens: z.enum(['varsayilan', 'tumu']),
            steps: z
              .array(
                z
                  .object({
                    text: z.string(),
                    kind: z.enum(['buton', 'sekme', 'baglanti', 'yazi', 'secici']),
                    value: z.string(),
                    wait: z.string().optional(),
                  })
                  .strict(),
              )
              .optional(),
          })
          .strict(),
      })
      .strict(),
    viewport: z.object({ label: z.string(), width: z.number(), height: z.number(), scale: z.number() }).strict(),
    browser: z.enum(['chrome', 'msedge']),
    stage: z.object({ index: z.number().int().min(1), label: z.string() }).strict().optional(),
  })
  .strict();

export const runResultSchema = z
  .object({
    startedAt: z.iso.datetime(),
    finishedAt: z.iso.datetime(),
    env,
    os: z.enum(['windows', 'macos']),
    units: z.array(
      z
        .object({
          unit,
          findings: z.array(finding),
          screenshot: z.string(),
          durationMs: z.number().nonnegative(),
          error: z.string().optional(),
        })
        .strict(),
    ),
  })
  .strict();
