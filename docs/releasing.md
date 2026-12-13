# Releasing to npm

The `Publish` workflow (`.github/workflows/publish.yml`) publishes `packages/core`, `packages/chat`, `packages/react` and `packages/mcp`, in
that order, with [npm trusted publishing](https://docs.npmjs.com/trusted-publishers) (OIDC). There is no
`NPM_TOKEN` secret. The workflow builds, tests, typechecks and runs `verify-pack` first, and skips any
version that is already on npm, so a re-run after a partial failure is safe. Package names come from each
`package.json`, so changing the npm scope needs no workflow change.

It runs only when asked:

- **Tag:** push `vX.Y.Z` on the default branch. The tag must equal the version of at least one package
  (the packages are linked, so every package bumped in a release shares that version).
- **Manual:** Actions → Publish → Run workflow. `dry_run` is on by default (pack and check only); turn it
  off to publish. A manual run never publishes to the MCP Registry; only tag runs do.

## Target trusted publisher values

Every package (core, chat, react, mcp) should have a trusted publisher with these values:

| Field | Value |
|---|---|
| Provider | GitHub Actions |
| Organization or user | `AIKitLLC` |
| Repository | `Adaptive-Generative-UI-Library-AGUL` |
| Workflow filename | `publish.yml` |
| Environment name | `npm` |
| Allowed actions | allow `npm publish` (newer configurations default to `npm stage publish` only) |

Each field is case-sensitive. Per npm docs, npm does not check these values when the configuration is
saved; a mismatch only shows up when a publish fails.

## Checking the current settings

The trusted publisher settings of a package are only visible to its maintainers. They are not in this
repository and not in the public registry metadata. A maintainer who is logged in to npm can list them:

```bash
npm trust list @aikitstudio/agul-core    # repeat for agul-chat, agul-react, agul-mcp
```

`npm trust list` prints the ID of each configuration, which `npm trust revoke` needs. Compare the output
with the target values above. The registry metadata does show how a version was published: a version
published through trusted publishing carries `dist.attestations` (provenance), and a version published
by hand does not.

## One-time setup

### 1. The package must exist on npm first

Per npm docs ([npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust), "Package must exist"), a
trusted publisher can only be configured for a package that is already on the registry. A package that
has never been published therefore needs one publish by hand before its trusted publisher can be set up.
There are two ways to do that:

- **Placeholder (recommended for a new package):** publish a throwaway `0.0.0` so the package exists,
  configure the trusted publisher, and let CI publish the real first version (`0.1.0`) with provenance.
  For example, for `@aikitstudio/agul-chat`:

  ```bash
  mkdir /tmp/agul-chat-placeholder && cd /tmp/agul-chat-placeholder
  cat > package.json <<'EOF'
  {"name":"@aikitstudio/agul-chat","version":"0.0.0","description":"Placeholder to enable npm trusted publishing; the real release comes from CI.","license":"MIT","repository":{"type":"git","url":"git+https://github.com/AIKitLLC/Adaptive-Generative-UI-Library-AGUL.git","directory":"packages/chat"},"publishConfig":{"access":"public"}}
  EOF
  npm publish --access public
  ```

  The publish script skips a version only when that exact version is already on npm, so a `0.0.0`
  placeholder does not stop CI from publishing `0.1.0`.

- **Real version by hand:** publish the first real version from a clean checkout of the default branch,
  on a machine logged in to npm as a member of the org that owns the scope:

  ```bash
  npm ci && npm run build
  node scripts/publish-packages.mjs --dry-run
  node scripts/publish-packages.mjs
  ```

  A version published this way has no provenance.

### 2. Trusted publisher, once per package (core, chat, react, mcp)

With the npm CLI (npm 11.15.0 or later, per npm docs; the account needs write access to the package and
2FA enabled):

```bash
npm trust list @aikitstudio/agul-core
# If a configuration exists that does not match the target values, remove it first
# (the ID comes from the list output):
npm trust revoke @aikitstudio/agul-core --id <id>
npm trust github @aikitstudio/agul-core --repo AIKitLLC/Adaptive-Generative-UI-Library-AGUL --file publish.yml --env npm --allow-publish -y
```

Repeat for `agul-chat`, `agul-react` and `agul-mcp`. The first `npm trust` command asks for 2FA; per npm
docs, the verification page offers to skip 2FA for the next 5 minutes, which helps when configuring
several packages. Leave about 2 seconds between calls to avoid rate limiting.

Or on npmjs.com: open the package → Settings → Trusted Publisher → GitHub Actions, and enter the target
values from the table above.

Rules from [npm's trusted publishers docs](https://docs.npmjs.com/trusted-publishers):

- **Configurations cannot be edited.** The provider and required fields of a connection are fixed once
  it is created. To change them, delete the connection (`npm trust revoke`, or delete it on npmjs.com)
  and create a new one.
- **Expiry:** a newly created trusted publisher configuration must complete its first successful publish
  within 2 days. If it is not validated within 2 days, it expires; delete it, create a new one, and
  complete the first publish within 2 days.
- **Number of configurations:** npm's trusted publishers page says each package can have up to 10
  trusted publishers, while the [npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust) page says
  the registry currently supports one configuration per package. Run `npm trust list` before creating
  one, and revoke a conflicting configuration first.

### 3. Lock it down (optional)

Package Settings → Publishing access → "Require two-factor authentication and disallow tokens". Trusted
publishing keeps working. Revoke any npm tokens you no longer need.

### 4. GitHub environment (optional)

The workflow runs in the `npm` environment, which GitHub creates on the first run. Add yourself as a
required reviewer under Settings → Environments → npm to approve each publish.

### Adding a package

A new package needs the same two steps before CI can publish it: create it on npm (step 1, a placeholder
or the real version by hand), then add its trusted publisher (step 2). `@aikitstudio/agul-chat` is the
latest new package. Until it is on npm, do not release an `agul-react` that depends on it.

`@aikitstudio/agul-chat` is in the shared `linked` group in `.changeset/config.json`, and
`.changeset/chat-sdk.md` is a minor bump, so `npm run version-packages` aligns core, chat and react
onto `0.2.0` and CI publishes all of them together.

If you publish the real first version by hand instead of a placeholder, do it from the default branch
**before** `npm run version-packages`. Why: run `version-packages` first and the hand publish becomes
0.2.0, the same version CI would then try to publish. Two people following this page could then publish
different first versions. With a placeholder this does not apply, because CI publishes the real version.

## Known blockers before the next release

- **`@aikitstudio/agul-chat` is not on npm yet.** It needs step 1 (placeholder or hand publish) and
  step 2 before CI can publish it.
- **Trusted publisher settings are not confirmed.** The repository moved from
  `tuannx/Adaptive-Generative-UI-Library` to `AIKitLLC/Adaptive-Generative-UI-Library-AGUL`. A trusted
  publisher set up for the old name would no longer match and the OIDC publish would fail. Whether core,
  react and mcp currently point at the old name cannot be checked from this repository. A maintainer
  can check with `npm trust list` (see "Checking the current settings") and, if needed, revoke and
  recreate the configuration with the target values. Every run of the `Publish` workflow so far has been
  a dry run, so publishing through OIDC has not been exercised yet.

## Each release

```bash
npm run version-packages   # applies .changeset/*.md: bumps versions, writes CHANGELOGs
git add -A && git commit -m "chore: release vX.Y.Z"   # -A also picks up new CHANGELOG.md files
```

Merge that through a PR, then push the tag on the merge commit (`git tag vX.Y.Z && git push origin vX.Y.Z`)
or start the workflow by hand.

Before the first real release, run the workflow by hand with `dry_run` on and check the run.

## Notes

- **Provenance:** per npm docs, npm adds provenance automatically when a package is published with
  trusted publishing from GitHub Actions, but not from a private repository. This repository is public,
  so packages published by the `Publish` workflow through trusted publishing get provenance.
- **`[skip ci]`:** GitHub skips push-triggered workflows when the pushed commit's message contains
  `[skip ci]`. Tag a commit without it (a PR merge commit), or use the manual run.
- **`repository.url`** in each `package.json` must point at this repository, or the OIDC publish fails.
