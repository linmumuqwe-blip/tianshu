/**
 * This fork is a private, single-user build: it must never contact the services the upstream
 * project hosts — telemetry, crash reporting, the update feed, the model registry, region
 * lookup, diagnostic upload, and the account/cloud APIs.
 *
 * Every outbound path checks this instead of hard-coding its own early return. Keeping the
 * decision in one place is what stops the next feature from leaking: a new call site that
 * forgets the gate is one grep away, and flipping the constant is the single switch that would
 * restore upstream behaviour.
 *
 * Deliberately a build-time constant rather than a preference: a runtime toggle would let a
 * mistaken preference write re-enable upstream traffic.
 */
export const PRIVATE_BUILD = true

/** True when this build must not contact upstream-hosted services. */
export function isUpstreamNetworkDisabled(): boolean {
  return PRIVATE_BUILD
}
