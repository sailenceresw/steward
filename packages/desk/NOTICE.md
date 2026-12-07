# Desk math

The exit ladder, tranche planner, and sale guards in this package follow
Steward's exit rules (https://github.com/sailenceresw/steward, MIT). It is the
stand-in for `@steward/core` while this draft is outside that monorepo.

When the native app moves into the Steward repo, `apps/mobile` and `apps/api`
should import `@steward/core` and `@steward/adapters` and this package can go.
Until then the phone and the proxy share this copy so the draft builds on its own.
