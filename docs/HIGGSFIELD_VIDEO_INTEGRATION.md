# Higgsfield Video Integration Status

## Scope and evidence

`src/lib/generation/providers/higgsfield-video-schemas.ts` contains request-schema metadata and pure payload validators for six endpoint IDs supplied in the Higgsfield multi-model integration task. The schema values are marked `owner_supplied_unverified`; they were not independently confirmed against accessible official model-specific documentation. They must not be represented as provider-verified capabilities.

All six models are registered as unavailable and non-selectable. The shared Generation Provider Registry has no Higgsfield video adapter, and the production API does not call these request builders. The code cannot submit a real request through normal application flows.

## Included schema validation

- Kling 2.5 Turbo Standard and Pro share prompt, signed-media URL, duration, CFG scale, and negative-prompt validation; endpoint IDs are tier-specific.
- Seedance 2.5 I2V validates its prompt, duration, resolution, bitrate mode, optional end image, and audio flag.
- Seedance 2.5 Reference-to-Video validates ordered image/video/audio references and count/duration limits. App-side duration sidecars are stripped from the provider payload.
- Kling Omni Image Reference validates the prompt limit and only serializes element IDs present in the supplied account-owned ID set.
- Kling 2.6 Motion Control validates image/video metadata limits and does not serialize a duration field. Oversized motion video is rejected because a trusted compression pipeline is not implemented.
- All media URLs must be HTTPS and their host must be explicitly allowlisted by the trusted server caller. User-provided remote URLs are not accepted by a route because no route is wired to this builder.

## Not integrated

- No Higgsfield provider adapter, live UI model form, or video API route is enabled.
- No owned video/audio input asset system exists. Existing generation persistence and Asset Library support images only.
- The current lifecycle RPC completion metadata, Storage bucket MIME allowlist, and result-view code are image-specific. No video migration was added or applied.
- There is no durable worker for provider submission, polling, retry, and recovery. The installed SDK's `subscribe` operation can poll in process, but that does not make an interrupted Next.js request recoverable.
- Provider output hosts are not established by the supplied schema, so no output URL downloader or host allowlist was added. This avoids server-side fetching of an untrusted URL.
- Per-model estimates and billing behavior were not verified. No estimate or generation call was made.

## Activation requirements

Keep all six models disabled until model-specific schemas have official evidence, the application can resolve owned inputs to short-lived provider-readable URLs, video output hosts can be safely validated, and durable video persistence/lifecycle support has been implemented and verified on disposable local infrastructure. Real generation requires a separate explicit approval after a model-specific cost and test plan is presented.
