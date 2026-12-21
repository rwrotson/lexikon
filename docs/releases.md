# Releases

## Versions

The product version is CalVer `YYYY.MM.N` (`N` starts at 1 each month), tagged `vYYYY.MM.N` at the repository root. Web and backend share it; the macOS app is not released through this flow (see `macos/README.md`; its GitHub release is tagged `macos`, outside `v*`).

## Every push to main deploys

There is no staging. Every push to `main` runs the checks and the `Deploy` workflow (`.github/workflows/deploy.yml`), which builds, signs and publishes both images and then promotes the signed images to `latest` for production. Images are tagged with the commit sha and `latest`.

`deploy.yml` is the only workflow that builds, signs or promotes images, and it must stay one self-contained workflow (no reusable workflow, no signing from a tag run). The production deploy executor (`uye-deploy` in infra-ansible) runs `cosign verify` with the exact Fulcio identity `https://github.com/rwrotson/lexikon/.github/workflows/deploy.yml@refs/heads/main`. A reusable workflow would change the identity to the callee file, and a run on a tag to `@refs/tags/...`; the server would reject those images.

The version reported by the images (`/live`, web footer) comes from the tags visible in the deploy checkout (`fetch-depth: 0`): `YYYY.MM.N` when `HEAD` carries a CalVer tag, `YYYY.MM.N-<commits>-g<sha>` (from `git describe --long`) when it is ahead of the last tag, and `main-<short sha>` while no tag exists.

## Tagged release

`scripts/release.sh` computes the next tag for the current UTC month from the existing tags and creates an annotated tag on `HEAD` (`--dry-run` only prints it). Push it together with `main`: `git push --atomic origin main vYYYY.MM.N`. Then the deploy run sees the tag and the images report exactly `YYYY.MM.N`. If `main` was already pushed, the release still works, but the running images keep the describe version.

The `Release` workflow (`.github/workflows/release.yml`) on a pushed tag never builds or signs. It:

1. validates the tag against `^v[0-9]{4}\.(0[1-9]|1[0-2])\.[1-9][0-9]*$` and checks that the tagged commit is an ancestor of `origin/main`;
2. waits (up to 30 minutes) for the successful `deploy.yml` run of that commit;
3. verifies both images of that commit with cosign against the `deploy.yml@refs/heads/main` identity and adds the tag `YYYY.MM.N` to the same digests (signatures belong to the digest, so no new signature is needed; `latest` is not touched);
4. creates a GitHub Release with notes from `git-cliff` (`cliff.toml`): `feat` and `fix` commits since the previous tag, grouped by scope (web, backend, macos, others under Other).

Rollback: deploy an earlier image tag (sha or version) as described in `backend/docs/deployment.md`.

Commit messages should follow Conventional Commits with a scope (`feat(web): ...`) so the notes are grouped.
