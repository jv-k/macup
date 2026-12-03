/**
 * The bundle file schema: what a bundle such as `bundles/frontend-dev.yaml`
 * may contain (ADR 0041).
 *
 * A bundle's target keys are derived, not listed. A key is valid when a
 * built-in plugin of that id declares `track`, read from the unfiltered
 * `BUILTIN_PLUGINS` set so one file validates the same on every machine,
 * whatever is on its PATH. A new track-capable plugin is a bundle target with
 * no edit here.
 *
 * @module
 */

import { BUILTIN_PLUGINS } from '../plugins/registry';
import type { Plugin } from '../plugins/types';
import { type BundleBody, bundleBodySchema } from './body';

export {
  BUNDLE_FORMAT_VERSION,
  BUNDLE_SKIP_MESSAGE,
  type BundleBody,
  type BundlePackages,
  LABELED_TARGETS,
} from './body';

/**
 * The grammar of a bare bundle identity, the name a bundle file or an inline
 * definition answers to. `bundle create` checks its argument against it
 * (ADR 0061).
 */
export const BARE_IDENTITY = /^[a-z0-9][a-z0-9-_]*$/;

/**
 * The bundle target keys a plugin set declares: the `configKeys` of every
 * plugin with the `track` capability, in registry order. OS and PATH play no
 * part.
 */
export function bundleTargetKeys(plugins: readonly Plugin[]): string[] {
  return plugins.filter((p) => p.manifest.capabilities.track).flatMap((p) => p.manifest.configKeys);
}

/**
 * The bundle file schema for a plugin set. {@link BundleSchema} is this over
 * the built-ins; a test passes its own set to prove the keys are derived.
 */
export function bundleSchemaFor(plugins: readonly Plugin[]) {
  return bundleBodySchema(bundleTargetKeys(plugins), { named: true });
}

/** The bundle target keys of the built-in plugins. */
export const BUNDLE_TARGET_KEYS: readonly string[] = bundleTargetKeys(BUILTIN_PLUGINS);

/** The schema of a bundle file, over the built-in plugins' target keys. */
export const BundleSchema = bundleSchemaFor(BUILTIN_PLUGINS);

/** A parsed bundle file. */
export type Bundle = BundleBody;

// The targets whose pins nothing reads: the App Store installs no chosen
// version, so `update` has no ceiling to honour (ADR 0041).
const INERT_PIN_TARGETS: readonly string[] = ['appstore'];

/**
 * One warning for each pin block in the bundle that has no effect. The schema
 * accepts `pins.appstore`, as the applist does, and the caller says so.
 */
export function inertPinWarnings(bundle: Pick<BundleBody, 'pins'>): string[] {
  return Object.keys(bundle.pins)
    .filter((target) => INERT_PIN_TARGETS.includes(target))
    .map((target) => `pins.${target} has no effect: ${target} packages cannot be pinned`);
}
