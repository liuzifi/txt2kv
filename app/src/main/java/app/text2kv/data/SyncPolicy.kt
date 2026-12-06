package app.text2kv.data

/** Pure scheduling rules shared by workers and regression tests. Zero means manual only. */
object SyncPolicy {
    val intervals = listOf(15, 30, 60, 120, 360, 0)
    fun interval(value: Int) = value.takeIf { it in intervals } ?: 30
    fun next(minutes: Int, lastAttempt: Long, blockedUntil: Long, now: Long): Long {
        if (interval(minutes) == 0) return 0
        return maxOf(if (lastAttempt == 0L) now + minutes * 60_000L else lastAttempt + minutes * 60_000L, blockedUntil)
    }
    fun allowed(manual: Boolean, minutes: Int, lastAttempt: Long, blockedUntil: Long, authRequired: Boolean, now: Long): Boolean =
        !authRequired && (manual || (interval(minutes) != 0 && now >= maxOf(lastAttempt + minutes * 60_000L, blockedUntil)))
    fun retryDelay(failures: Int): Long = (60_000L * (1L shl failures.coerceIn(0, 8))).coerceAtMost(6 * 60 * 60_000L)
    fun shouldPersist(previous: String, next: String): Boolean = previous != next
    fun canAcknowledge(uploadedRevision: Long, currentRevision: Long): Boolean = uploadedRevision == currentRevision
    fun staleRead(acknowledgedAt: Long, baseTimestamp: Long, remoteTimestamp: Long, now: Long): Boolean =
        acknowledgedAt > 0 && remoteTimestamp < baseTimestamp && now - acknowledgedAt < 120_000
}
