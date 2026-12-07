---
id: modern-cores
title: Modern cores, threads and SMT
levels: [L20]
sources:
  - 'J. L. Hennessy and D. A. Patterson, Computer Architecture: A Quantitative Approach, 6th edition. Morgan Kaufmann, 2019. Chapter 3, "Instruction-Level Parallelism and Its Exploitation" (dynamic scheduling, register renaming, the reorder buffer, multithreading).'
  - 'D. M. Tullsen, S. J. Eggers and H. M. Levy, "Simultaneous Multithreading: Maximizing On-Chip Parallelism", Proceedings of the 22nd International Symposium on Computer Architecture (ISCA), 1995.'
  - 'R. M. Tomasulo, "An Efficient Algorithm for Exploiting Multiple Arithmetic Units", IBM Journal of Research and Development, vol. 11, no. 1, 1967.'
  - 'J. E. Thornton, "Parallel Operation in the Control Data 6600", AFIPS Fall Joint Computer Conference, 1964.'
  - 'R. E. Bryant and D. R. O''Hallaron, Computer Systems: A Programmer''s Perspective, 3rd edition. Pearson, 2016. Chapter 8, "Exceptional Control Flow" (processes and context switches).'
---

## More than one instruction per cycle

A [[superscalar]] core starts several instructions in one cycle; its [[issue width]] is how many.
Two instructions can share a cycle only if the second does not need the result of the first
({{L20-dual}}). The amount of such independent work in a program is its [[ILP]].

## Out of order

[[Out-of-order execution]] runs each instruction when its inputs are ready, not in program order.
The CDC 6600 (1964) already issued instructions out of order with a scoreboard; Robert Tomasulo's
algorithm for the IBM System/360 Model 91 (1967) added register renaming, the idea that modern
cores still use. Only RAW dependencies are
true data flow. WAR and WAW come from reusing a register name, and [[register renaming]] removes
them by giving each new value its own hidden register ({{L20-rename}}). A [[reorder buffer]]
keeps the results in program order, so the program sees them as if they ran one by one. With
[[speculative execution]], the core even runs instructions after a predicted branch and drops them
if the guess was wrong.

## Threads and SMT

A [[process]] is a running program; a [[thread]] is one path of execution in it. The operating
system shares a core between threads with a [[context switch]]: save one thread's registers, load
another's.

[[SMT]] (simultaneous multithreading) runs two or more [[hardware thread]]s on one core at the same
time. Each has its own PC and registers; they share the [[execution unit]]s and the caches. When
one thread waits for a cache miss, the other fills the empty [[issue slot]]s. Tullsen,
Eggers and Levy named and measured SMT in 1995; Intel ships it as [[Hyper-Threading]].

SMT is not more cores. Each hardware thread is a [[logical processor]], but two threads on one
[[physical core]] compete for its units and caches ([[resource contention]]). A [[multicore]] chip
has several full cores; some mix big [[P-core]]s with small, power-saving [[E-core]]s
({{L20-threads}}). In {{L20-boss}} you count the issue slots that SMT fills, and read a spec
sheet.

## Data parallelism

[[SIMD]] instructions work on a [[vector register]] of several values at once. A [[GPU]] takes the
idea further, with thousands of simple cores: the subject of Chapter 9.

## Loads and stores out of order

Register dependencies are easy to see: the names are in the instruction. Memory dependencies are
not, because an address is known only when it is computed. [[Memory disambiguation]] decides when a
load may pass an older store. Stores wait in a [[store queue]]; a load to the same address gets the
value from there ([[store-to-load forwarding]]). If the core guessed that two addresses differ and
was wrong, it runs the load again ({{L20-loads}}).

## Precise exceptions

Instructions finish out of order, but they [[retire]] in order from the reorder buffer: a result
becomes final only after every older instruction. So when an instruction faults, every older one is
done and no younger one has changed anything. That is a [[precise exception]]: the operating system
can fix the fault and restart the program at that instruction ({{L20-rob}}). The same rule lets
the core drop the work after a wrong branch guess.
