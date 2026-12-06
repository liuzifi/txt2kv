package app.text2kv

import app.text2kv.data.SyncPolicy
import org.junit.Assert.*
import org.junit.Test

class SyncPolicyTest {
    @Test fun invalidIntervalUsesThirtyMinutes() { assertEquals(30, SyncPolicy.interval(1)) }
    @Test fun allSupportedIntervalsSurvive() { listOf(0,15,30,60,120,360).forEach { assertEquals(it,SyncPolicy.interval(it)) } }
    @Test fun manualModeNeverSchedules() { assertEquals(0L,SyncPolicy.next(0,100,200,300)) }
    @Test fun firstRunWaitsOneInterval() { assertEquals(1_801_000L,SyncPolicy.next(30,0,0,1000)) }
    @Test fun automaticWaitsSinceAttemptNotSuccess() { assertFalse(SyncPolicy.allowed(false,30,1000,0,false,1_800_999)) }
    @Test fun automaticAllowedAtBoundary() { assertTrue(SyncPolicy.allowed(false,30,1000,0,false,1_801_000)) }
    @Test fun automaticDisabledInManualMode() { assertFalse(SyncPolicy.allowed(false,0,0,0,false,Long.MAX_VALUE)) }
    @Test fun manualCanRunInManualMode() { assertTrue(SyncPolicy.allowed(true,0,100,0,false,200)) }
    @Test fun authBlocksManualAndAutomatic() { for(manual in listOf(false,true)) assertFalse(SyncPolicy.allowed(manual,15,0,0,true,Long.MAX_VALUE)) }
    @Test fun cooldownPreventsBackgroundStorm() { assertFalse(SyncPolicy.allowed(false,15,0,10_000_000,false,1_000_000)) }
    @Test fun nextHonorsCooldown() { assertEquals(10_000_000L,SyncPolicy.next(15,100,10_000_000,100)) }
    @Test fun backoffIsBoundedAndMonotonic() { val values=(0..30).map(SyncPolicy::retryDelay); assertTrue(values.zipWithNext().all {it.first<=it.second});assertTrue(values.last()<=21_600_000) }
    @Test fun ownOlderReadDeferredDuringConvergence() { assertTrue(SyncPolicy.staleRead(1000,400,300,2000)) }
    @Test fun genuinelyNewRemoteNeverHidden() { assertFalse(SyncPolicy.staleRead(1000,400,500,2000)) }
    @Test fun convergenceWindowExpires() { assertFalse(SyncPolicy.staleRead(1000,400,300,121000)) }
    @Test fun noAcknowledgementDoesNotHideConflict() { assertFalse(SyncPolicy.staleRead(0,400,300,1000)) }
    @Test fun sameTextDoesNotPersistSelectionChanges() { assertFalse(SyncPolicy.shouldPersist("正文","正文"));assertTrue(SyncPolicy.shouldPersist("正文","正文新")) }
    @Test fun laterRevisionCannotBeAcknowledged() { assertFalse(SyncPolicy.canAcknowledge(4,5));assertTrue(SyncPolicy.canAcknowledge(4,4)) }
}
