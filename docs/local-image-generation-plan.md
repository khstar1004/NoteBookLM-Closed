# Local Image Generation Plan

## Current State

- Image generation is disabled by default with `IMAGE_PROVIDER=none`.
- PPT generation should use self-contained HTML/CSS slides and avoid external image APIs.
- Gemini text generation is only used when `GEMINI_TEXT_API_KEY` is explicitly set.

## Target

Run image generation entirely inside the offline network and expose it through the existing `ImageProvider` interface.

## Candidate Provider Shape

- Add `IMAGE_PROVIDER=local_image`.
- Add `LOCAL_IMAGE_BASE_URL`, `LOCAL_IMAGE_MODEL`, and optional `LOCAL_IMAGE_API_KEY`.
- Implement `LocalImageClient` in `backend/local_image.go` with the same `GenerateImage(ctx, model, prompt, userID, imageType)` method.
- Save generated files through the existing asset path convention so note export and preview code can stay unchanged.

## Model Options To Evaluate

- Stable Diffusion XL or SD 3.x served through ComfyUI or AUTOMATIC1111-compatible API.
- FLUX-compatible local runtime if hardware is available.
- Lightweight diagram/icon-oriented renderer for HTML/PPT support if GPU capacity is limited.

## Rollout Steps

1. Keep `IMAGE_PROVIDER=none` as the offline-safe default.
2. Add `local_image` provider behind explicit configuration only.
3. Add a health check endpoint for local image runtime availability.
4. Add a short timeout and clear Korean error messages for unavailable local GPU/runtime.
5. Re-enable infographic image generation only when the local provider is configured.
6. Keep PPT HTML-first generation as the primary path, using images only as optional assets.
