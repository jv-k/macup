/**
 * The body of a bundle: its envelope, its package block and its pins, built
 * for a key list the caller passes in (ADR 0041).
 *
 * Kept apart from `bundles/schema.ts` because the applist needs it too: an
 * inline definition under `bundle-definitions:` is this body without `name`.
 * `config/schema.ts` cannot import the registry (see `config/package-block.ts`),
 * so it builds its inline body here from its literal key set, and
 * `bundles/schema.ts` builds the file body from the set it derives from the
 * plugin manifests. The conformance test holds the two sets together.
 *
 * @module
 */

import { z } from 'zod';
import { PinEntry, packageBlockShape } from '../config/package-block';

/**
 * The bundle format version this build reads. A bundle that declares a higher
 * one was written for a newer macup and is refused, as the applist is.
 */
export const BUNDLE_FORMAT_VERSION = 1;

/**
 * The targets whose packages are opaque ids, so a bundle names each one with
 * an `id` to `name` map. Kept here rather than as a manifest field, so the
 * plugin contract stays as ADR 0039 closed it (ADR 0041).
 */
export const LABELED_TARGETS = ['appstore'] as const;

/** The error for a `skip:` key in a bundle, which is the one unknown key worth explaining. */
export const BUNDLE_SKIP_MESSAGE =
  'skip is per-machine intent and belongs in applist.yaml, not in a bundle';

/** A target's packages in a bundle: a name list, brew's subtype map of name lists, or a labelled `id` to `name` map. */
export type BundlePackages = string[] | Record<string, string[]> | Record<string, string>;

/** A parsed bundle body. The envelope is typed; the target keys are whatever the key list made them. */
export interface BundleBody {
  /** When present, it must agree with the file name or the inline map key, which a resolver checks. */
  readonly name?: string;
  /** One line about what the bundle is for. */
  readonly description?: string;
  /** The format version, 1 when absent. */
  readonly version: number;
  /** Parent bundles, merged under this one (ADR 0046). */
  readonly extends: string[];
  /** Version ceilings by plugin, the applist's own pin shape. */
  readonly pins: Record<string, z.infer<typeof PinEntry>>;
  /** Each target key's packages. */
  readonly [target: string]: BundlePackages | string | number | undefined | object;
}

/** Whether the body carries the optional `name:` field: a file does, an inline definition does not. */
export interface BundleBodyOptions {
  /** True for a bundle file, false for an inline definition. */
  readonly named: boolean;
}

/**
 * The strict schema of a bundle body for one key list. An unknown top-level
 * key fails with zod's own issue, so `zap:` and a target such as `xcode` both
 * fail as unknown. `skip:` fails with {@link BUNDLE_SKIP_MESSAGE}.
 */
export function bundleBodySchema(
  keys: readonly string[],
  options: BundleBodyOptions,
): z.ZodType<BundleBody> {
  const schema = z.strictObject({
    ...(options.named ? { name: z.string().min(1).optional() } : {}),
    description: z.string().optional(),
    version: z
      .number()
      .int()
      .positive()
      .max(BUNDLE_FORMAT_VERSION, {
        error: (issue) =>
          `bundle format version ${String(issue.input)} is newer than this macup supports (${BUNDLE_FORMAT_VERSION}); upgrade macup`,
      })
      .default(BUNDLE_FORMAT_VERSION),
    extends: z.array(z.string()).default([]),
    ...packageBlockShape(keys, LABELED_TARGETS),
    pins: z.record(z.string(), PinEntry).default({}),
    skip: z.never({ error: BUNDLE_SKIP_MESSAGE }).optional(),
  });
  // The derived keys are only known at run time, so the inferred type is an
  // index signature that hides the envelope. BundleBody states both.
  return schema as unknown as z.ZodType<BundleBody>;
}
