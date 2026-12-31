package com.siddigz.trace

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TraceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Trace")
    Function("note") { line: String -> Trace.note(line) }
    Function("alive") { sheets: Int -> Trace.alive(sheets) }
    Function("at") { x: Double, y: Double -> Trace.at(x.toFloat(), y.toFloat()) }
    Function("windows") { Trace.windows() }
    AsyncFunction("read") { promise: Promise -> Trace.read { promise.resolve(it) } }
  }
}
