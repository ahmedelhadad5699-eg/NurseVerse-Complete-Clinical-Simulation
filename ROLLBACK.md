# Safe integration and rollback plan

Build 56. A plan, not a record: nothing has been integrated.

## Principles

1. **The existing platform is not the experiment.** V3 keeps working exactly as it does today,
   with or without this simulation.
2. **Every step is reversible on its own.** No step depends on a later step to be undoable.
3. **Nothing touches data.** No schema change, no migration, no Supabase policy change as part
   of shipping the simulation. If a later phase needs storage, it is a separate approval.
4. **The switch is a flag, not a deploy.** Turning the simulation off must not require a
   release.

## Phased integration

**Phase 0 - preparation, no user impact.** Copy the built simulation into V3's static assets
under a versioned path (`/simulation/v1/`). Add the route behind a feature flag that is off.
Nothing is reachable by a user.

**Phase 1 - internal only.** The flag is enabled for one account. The screen is opened, the
launch and completed messages are exercised, and the WebView is measured on the slowest device
that matters. Acceptance: a case can be played and scored from inside V3, and the host
receives a completion message.

**Phase 2 - small release.** The flag enabled for a named group. Watch: crash rate, session
length, completion rate, and whether the score reported by the host matches the score on the
screen.

**Phase 3 - general.** Flag on for everyone. The old path stays in the build for one release.

## Rollback

At any phase:

1. Turn the feature flag off. The route disappears; nothing else changes. This takes effect on
   the next app load and requires no release.
2. If the flag mechanism itself is the problem, ship the previous release. Because the
   simulation is static files under its own path and touches no data, the previous release is
   a complete rollback.
3. Delete `/simulation/v1/` if the assets themselves are the problem.

There is no data to restore, because the integration writes none. That is the main reason to
keep it that way.

## What would make a rollback necessary

- The WebView failing on a device class (crash, blank screen, unusable frame rate).
- A score reported to the host that disagrees with the score on the screen.
- Any behaviour that looks like the existing platform changed.

## What must never be part of an integration

- A database migration in the same release as the simulation.
- A change to auth or Supabase policies.
- A silent content update: the simulation's version must be visible in the path and in the
  host's build, so a support conversation can start from a version number.

## Verification before any release

- The simulation's own suite passes (94 tests) and its walks are clean.
- The bundle in V3 is byte-identical to the tagged build in its own repository.
- The completion message is exercised end to end on a device, not in a browser.
- The flag off state is tested, not assumed.
