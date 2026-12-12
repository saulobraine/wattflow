package app.wattflow.android.core.time

/**
 * Relogio injetavel (plano SS8.2): logica de cooldown/frescor testavel sem
 * `System.currentTimeMillis()` espalhado. Testes usam um fake com tempo manual.
 */
interface WattFlowClock {
    fun nowMs(): Long
}

class SystemWattFlowClock : WattFlowClock {
    override fun nowMs(): Long = System.currentTimeMillis()
}
