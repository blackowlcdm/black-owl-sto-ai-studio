/** At most this many Higgsfield videos may be in progress per person. */
export const MAX_ACTIVE_VIDEO_JOBS = 4;
/** Jobs older than this no longer count as in progress for the limit. */
export const ACTIVE_VIDEO_JOB_WINDOW_MS = 2 * 60 * 60 * 1000;
