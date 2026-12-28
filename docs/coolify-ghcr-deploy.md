# Coolify deployment with prebuilt GHCR images

The Docker image is built by GitHub Actions and published to:

`ghcr.io/momkencom/quranic-knowledge-engine`

On each push to `main`, the workflow publishes both:

- `latest` — convenient moving tag for Coolify.
- `sha-<commit>` — immutable tag for repeatable deployments and rollback.

Pull requests build the Docker image for validation but do not publish it. BuildKit's GitHub Actions cache is enabled to reduce subsequent build times.

## Configure Coolify

1. Ensure the GitHub Actions workflow **Build and publish Docker image** has completed successfully for the commit you want to deploy.
2. In the Coolify Docker Compose resource, use `docker-compose.coolify.yml` from this repository.
3. Set `QKE_IMAGE_TAG=latest` in the resource environment. For a pinned deployment, use the exact `sha-<commit>` tag instead.
4. The Compose file now references one prebuilt image for the `web`, `api`, and `mcp` services. PostgreSQL and Redis remain separate upstream images with their existing persistent volumes.
5. Make the GHCR package public if the Coolify host should pull without credentials. Otherwise configure the GHCR registry credentials in Coolify using a GitHub username and a token with `read:packages` access.

## Deployment order

Wait for the GitHub image workflow to finish before triggering a Coolify redeploy. This prevents Coolify from pulling an older `latest` image while GitHub is still building the new one. Prefer the immutable `sha-<commit>` tag when coordinating a production rollout.

The workflow only builds and publishes the container. It does not trigger Coolify, run database migrations outside the existing container entrypoint, or modify production data.
