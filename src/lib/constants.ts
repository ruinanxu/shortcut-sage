// Maximum active targets a user can maintain in the Library "pool".
// Today's schedule (`MAX_SLOTS` in src-tauri/src/db/schedule.rs) only
// materializes a subset per day — the scheduler picks from this pool.
// Backend mirror lives in src-tauri/src/lib.rs (MAX_TARGETS); keep both
// in sync.
export const MAX_ACTIVE_TARGETS = 20;
