// 検証用バンドルを作る純粋関数（DESIGN.md §3）。
import type { Bundle } from '../../../src/loader/codec';
import { makeBoundaryText, makeText, padCodeSource } from './text';

/** 大きさ（KB。1KB は 1,024 字）。 */
export const VERIFY_SIZES = {
  expected: { Code: 500, admin: 1000, index: 100 },
  large: { Code: 1500, admin: 1500, index: 100 },
} as const;
export type VerifySize = keyof typeof VERIFY_SIZES;

/** codeSource は dist/bundle/ouca-bundle.json の Code。 */
export function makeVerifyBundle(size: VerifySize, codeSource: string): Bundle {
  const kb = VERIFY_SIZES[size];
  return {
    app: 'ouca',
    version: '0.0.0-t40',
    schemaVersion: 1,
    notes: 'T4-0 検証',
    files: [
      {
        name: 'Code',
        type: 'SERVER_JS',
        source: padCodeSource(codeSource, kb.Code * 1024, `code-${size}`),
      },
      { name: 'admin', type: 'HTML', source: makeBoundaryText(`admin-${size}`, kb.admin * 1024) },
      { name: 'index', type: 'HTML', source: makeText(`index-${size}`, kb.index * 1024) },
    ],
  };
}
