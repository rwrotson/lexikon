# Releases

## Versions

The product version is CalVer `YYYY.MM.N` (`N` starts at 1 each month), tagged `vYYYY.MM.N` at the repository root. Web and backend share it; the macOS app is not released through this flow.

## Every push to main deploys

There is no staging. Every push to `main` runs the checks and the `Deploy` workflow (`.github/workflows/deploy.yml`), which builds, signs and publishes both images through the reusable `build-deploy.yml` and then promotes the signed images to `latest` for production. Such images report the version `main-<short sha>` (`/live`, web footer) and are tagged with the commit sha and `latest`.

## Tagged release

`scripts/release.sh` computes the next tag for the current UTC month from the existing tags and creates an annotated tag on `HEAD` (`--dry-run` only prints it). Push it with `git push origin vYYYY.MM.N`.

The `Release` workflow (`.github/workflows/release.yml`) then:

1. validates the tag against `^v[0-9]{4}\.(0[1-9]|1[0-2])\.[1-9][0-9]*$` and fails otherwise;
2. runs the checks and calls `build-deploy.yml` with the version `YYYY.MM.N`, which tags the signed images with the sha, the version and `latest`;
3. creates a GitHub Release with notes from `git-cliff` (`cliff.toml`): `feat` and `fix` commits since the previous tag, grouped by scope (web, backend, macos, others under Other).

Tag the commit that is already on `main` so the release matches what runs in production. If the tag and the main push hit the same commit, both runs build the same sha and the promote jobs share the `deploy-production` concurrency group, so they run one after another (GitHub keeps only the newest waiting run per group). The release run's images carry the plain version, the main run's carry `main-<short sha>`; whichever promotes last wins `latest`, and both point to the same code.

Signatures are verified before promotion against the `build-deploy.yml` workflow identity at `refs/heads/main` or a CalVer tag ref. Rollback: deploy an earlier image tag (sha or version) as described in `backend/docs/deployment.md`.

Commit messages should follow Conventional Commits with a scope (`feat(web): ...`) so the notes are grouped.
